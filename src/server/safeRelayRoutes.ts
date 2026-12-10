import crypto from 'node:crypto';
import type { Express } from 'express';
import { asc, desc, eq } from 'drizzle-orm';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  claims,
  foundItems,
  handoverPlans,
  lostItems,
  matches,
  recoveryRecords,
  safeRelayMessages,
} from '../db/schema.ts';
import { createNotification, getAllCases, getOrCreateProfile, logAgentActivity } from '../db/repository.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { formatAiError } from './orionAgents.ts';
import { ITEM_CATEGORIES } from '../utils/investigation.ts';
import {
  ALLOWED_SAFE_SPOT_NAMES,
  computeRecoveryJourneyStages,
  rankDetectiveSearchCases,
  sanitizeRelayMessage,
} from '../utils/safeRelay.ts';
import {
  canAccessSafeRelayMutation,
  getClientRateKey,
  type CachedPrefillPayload,
} from './security.ts';
import {
  createCacheStoreFromEnv,
  createRateLimiterFromEnv,
} from './distributedStore.ts';

const messageBodySchema = z.object({
  body: z.string().trim().min(1).max(600),
});

const handoverPlanSchema = z.object({
  safeSpot: z.string().trim().min(3).max(160),
  scheduledWindow: z.string().trim().min(3).max(80),
});

const aiPrefillSchema = z.object({
  imageDataUrl: z.string().min(30).max(8_000_000),
  mode: z.enum(['lost', 'found']).default('lost'),
});

// Pluggable distributed sliding-window rate limiters + SHA-256 metadata cache (in-memory default, Redis/Memorystore when REDIS_URL is set)
const prefillLimiter = createRateLimiterFromEnv({ maxRequests: 15, windowMs: 60_000 });
const relayMessageLimiter = createRateLimiterFromEnv({ maxRequests: 25, windowMs: 60_000 });
const relayHandoverLimiter = createRateLimiterFromEnv({ maxRequests: 10, windowMs: 60_000 });
const relayAiSuggestLimiter = createRateLimiterFromEnv({ maxRequests: 10, windowMs: 60_000 });
const imagePrefillCache = createCacheStoreFromEnv<CachedPrefillPayload>(40, 15 * 60_000);

function parseMatchId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function generateHandoverPin(): string {
  return `CZ-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

async function resolveRelayProfile(req: AuthRequest) {
  if (!req.user) return null;
  return getOrCreateProfile(
    req.user.uid,
    req.user.email ?? `${req.user.uid}@casezero.local`,
    req.user.name,
    req.user.picture ?? null,
  );
}

export function registerSafeRelayRoutes(app: Express) {
  // Smart Image Recognition Pre-fill + Quality Check + Live Duplicate Listing Detector
  app.post('/api/reports/ai-prefill', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const limit = await prefillLimiter.consume(getClientRateKey(req, 'prefill'));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({ error: 'Too many AI image analysis requests. Please wait a minute.' });
        return;
      }

      const parsed = aiPrefillSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid JPEG, PNG, or WebP photograph is required.' });
        return;
      }

      const dataMatch = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
        parsed.data.imageDataUrl.trim(),
      );
      if (!dataMatch) {
        res.status(400).json({ error: 'Unsupported image format. Use JPEG, PNG, or WebP.' });
        return;
      }

      const cacheKey = imagePrefillCache.computeKey(parsed.data.mode, dataMatch[2]);
      let extracted = await imagePrefillCache.get(cacheKey);
      let cached = Boolean(extracted);

      if (!extracted) {
        const apiKey = process.env['GEMINI_API_KEY'];
        if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
          res.status(503).json({
            error: 'GEMINI_API_KEY is not configured on the server.',
          });
          return;
        }

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const response = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: {
            parts: [
              { inlineData: { mimeType: dataMatch[1], data: dataMatch[2] } },
              {
                text: `You are SPECTRA Smart Image Recognition for LOST & FOUND DETECTIVE.
Analyze this ${parsed.data.mode.toUpperCase()} item photograph to pre-fill a report form for the user to review and edit.
Choose category strictly from: ${ITEM_CATEGORIES.join(', ')}.
Never invent brands or markings not visibly present. Evaluate image clarity as CLEAR, MODERATE, or UNCLEAR and give a 1-sentence qualityTip.`,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                itemName: { type: Type.STRING },
                category: { type: Type.STRING },
                color: { type: Type.STRING },
                brandOrModel: { type: Type.STRING },
                description: { type: Type.STRING },
                distinguishingFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
                qualityAssessment: { type: Type.STRING },
                qualityTip: { type: Type.STRING },
              },
              required: [
                'itemName',
                'category',
                'color',
                'brandOrModel',
                'description',
                'distinguishingFeatures',
                'qualityAssessment',
                'qualityTip',
              ],
            },
          },
        });

        const raw = JSON.parse((response.text ?? '{}').trim()) as {
          itemName?: string;
          category?: string;
          color?: string;
          brandOrModel?: string;
          description?: string;
          distinguishingFeatures?: string[];
          qualityAssessment?: string;
          qualityTip?: string;
        };

        const safeCategory = ITEM_CATEGORIES.includes(raw.category as (typeof ITEM_CATEGORIES)[number])
          ? (raw.category as string)
          : ITEM_CATEGORIES[0];
        const safeQuality = ['CLEAR', 'MODERATE', 'UNCLEAR'].includes(
          String(raw.qualityAssessment || '').toUpperCase(),
        )
          ? String(raw.qualityAssessment).toUpperCase()
          : 'MODERATE';

        extracted = {
          itemName: (raw.itemName || '').trim().slice(0, 100),
          category: safeCategory,
          color: (raw.color || '').trim().slice(0, 60),
          brandOrModel: (raw.brandOrModel || 'Unbranded / Not visible').trim().slice(0, 80),
          description: (raw.description || '').trim().slice(0, 500),
          distinguishingFeatures: Array.isArray(raw.distinguishingFeatures)
            ? raw.distinguishingFeatures.slice(0, 5)
            : [],
          qualityAssessment: safeQuality,
          qualityTip: (raw.qualityTip || 'Clear lighting helps NEXUS match faster.').trim(),
        };
        await imagePrefillCache.set(cacheKey, extracted, 15 * 60_000);
        cached = false;
      }

      // Check existing open reports of the same type for potential duplicates (always live from DB)
      const existingCases = await getAllCases(null);
      const sameTypeOpen = existingCases.filter(
        (c) => c.reportType === parsed.data.mode && c.status !== 'RESOLVED',
      );
      const dupCandidates = rankDetectiveSearchCases(
        sameTypeOpen,
        `${extracted.itemName} ${extracted.color} ${extracted.category}`,
      )
        .slice(0, 2)
        .map((c) => ({
          caseCode: c.caseCode,
          itemName: c.itemName,
          generalLocation: c.generalLocation,
          eventDate: c.eventDate,
        }));

      res.json({
        ...extracted,
        cached,
        possibleDuplicates: dupCandidates,
      });
    } catch (error) {
      res.status(502).json({ error: formatAiError(error) });
    }
  });
  app.get('/api/relay/:matchId', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const matchId = parseMatchId(req.params.matchId);
      if (!matchId) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }

      const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
      if (!match) {
        res.status(404).json({ error: 'Match record not found.' });
        return;
      }

      const [[lost], [found], latestClaims, [plan], msgs] = await Promise.all([
        db.select().from(lostItems).where(eq(lostItems.id, match.lostItemId)).limit(1),
        db.select().from(foundItems).where(eq(foundItems.id, match.foundItemId)).limit(1),
        db
          .select()
          .from(claims)
          .where(eq(claims.matchId, match.id))
          .orderBy(desc(claims.createdAt))
          .limit(1),
        db.select().from(handoverPlans).where(eq(handoverPlans.matchId, match.id)).limit(1),
        db
          .select()
          .from(safeRelayMessages)
          .where(eq(safeRelayMessages.matchId, match.id))
          .orderBy(asc(safeRelayMessages.createdAt)),
      ]);

      if (!lost || !found) {
        res.status(404).json({ error: 'Linked case dossiers not found.' });
        return;
      }

      const latestClaim = latestClaims[0] ?? null;
      const [recovery] = latestClaim
        ? await db
            .select()
            .from(recoveryRecords)
            .where(eq(recoveryRecords.claimId, latestClaim.id))
            .limit(1)
        : [undefined];

      const viewer = await resolveRelayProfile(req);
      const canSeePin = Boolean(
        viewer &&
          (viewer.role === 'admin' ||
            viewer.id === lost.reporterId ||
            viewer.id === found.reporterId ||
            (latestClaim && viewer.id === latestClaim.claimantId)),
      );
      const isPublicDemoThread = Boolean(lost.isDemo && found.isDemo);
      const canReadMessages = canSeePin || isPublicDemoThread;

      const isRecovered = Boolean(
        recovery ||
          latestClaim?.status === 'RECOVERED' ||
          (lost.status === 'RESOLVED' && found.status === 'RESOLVED'),
      );

      const stages = computeRecoveryJourneyStages({
        matchStatus: match.status,
        claimStatus: latestClaim?.status ?? null,
        hasHandoverPlan: Boolean(plan),
        handoverStatus: plan?.status ?? null,
        isRecovered,
      });

      res.json({
        matchId: match.id,
        lostCaseCode: lost.caseCode,
        foundCaseCode: found.caseCode,
        itemName: lost.itemName,
        category: lost.category,
        generalLocation: lost.generalLocation,
        foundLocation: found.foundLocation,
        overallScore: match.overallScore,
        matchStatus: match.status,
        claimStatus: latestClaim?.status ?? null,
        isRecovered,
        stages,
        handoverPlan: plan
          ? {
              id: plan.id,
              safeSpot: plan.safeSpot,
              scheduledWindow: plan.scheduledWindow,
              status: plan.status,
              handoverPin: canSeePin ? plan.handoverPin : 'SEALED (SIGN IN AS PARTICIPANT)',
              updatedAt: plan.updatedAt.toISOString(),
            }
          : null,
        messages: canReadMessages
          ? msgs.map((m) => ({
              id: m.id,
              senderRole: m.senderRole,
              callsign: m.callsign,
              body: m.body,
              piiRedacted: m.piiRedacted,
              createdAt: m.createdAt.toISOString(),
            }))
          : [],
      });
    } catch (error) {
      console.error('Failed to load safe relay thread:', error);
      res.status(500).json({ error: 'Unable to load safe relay conversation.' });
    }
  });

  app.post('/api/relay/:matchId/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const limit = await relayMessageLimiter.consume(getClientRateKey(req, 'relay-msg'));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({ error: 'Message rate limit reached. Please wait a moment.' });
        return;
      }

      const matchId = parseMatchId(req.params.matchId);
      if (!matchId) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }

      const parsed = messageBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Message must be between 1 and 600 characters.' });
        return;
      }

      const viewer = await resolveRelayProfile(req);
      if (!viewer) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
      if (!match) {
        res.status(404).json({ error: 'Match record not found.' });
        return;
      }

      const [[lost], [found], matchClaims] = await Promise.all([
        db.select().from(lostItems).where(eq(lostItems.id, match.lostItemId)).limit(1),
        db.select().from(foundItems).where(eq(foundItems.id, match.foundItemId)).limit(1),
        db.select({ claimantId: claims.claimantId }).from(claims).where(eq(claims.matchId, match.id)),
      ]);
      if (!lost || !found) {
        res.status(404).json({ error: 'Linked case dossiers not found.' });
        return;
      }

      const authorized = canAccessSafeRelayMutation({
        viewer,
        lostReporterId: lost.reporterId,
        foundReporterId: found.reporterId,
        claimantIds: matchClaims.map((c) => c.claimantId),
      });
      if (!authorized) {
        res.status(403).json({
          error: 'Only the case owner, finder, verified claimant, or administrator may message in this Safe Relay thread.',
        });
        return;
      }

      const { sanitizedText, piiRedacted, redactedTypes } = sanitizeRelayMessage(parsed.data.body);

      let senderRole: 'OWNER' | 'FINDER' | 'ADMIN' = 'OWNER';
      let callsign = `OWNER · ${lost.caseCode}`;
      if (viewer.role === 'admin') {
        senderRole = 'ADMIN';
        callsign = 'ADMIN · SAFE RELAY DESK';
      } else if (viewer.id === found.reporterId) {
        senderRole = 'FINDER';
        callsign = `FINDER · ${found.caseCode}`;
      } else if (viewer.id === lost.reporterId) {
        senderRole = 'OWNER';
        callsign = `OWNER · ${lost.caseCode}`;
      } else {
        senderRole = 'OWNER';
        callsign = `CLAIMANT · ${lost.caseCode}`;
      }

      const [saved] = await db
        .insert(safeRelayMessages)
        .values({
          matchId: match.id,
          senderProfileId: viewer.id,
          senderRole,
          callsign,
          body: sanitizedText,
          piiRedacted,
        })
        .returning();

      const recipientIds = new Set<number>([lost.reporterId, found.reporterId]);
      recipientIds.delete(viewer.id);
      for (const uid of recipientIds) {
        await createNotification({
          userId: uid,
          type: 'RELAY_MESSAGE',
          title: `New Safe Relay Message (${lost.caseCode})`,
          message: `${callsign} sent a privacy-shielded coordination message regarding ${lost.itemName}.`,
          relatedCaseCode: lost.caseCode,
        });
      }

      res.status(201).json({
        message: {
          id: saved.id,
          senderRole: saved.senderRole,
          callsign: saved.callsign,
          body: saved.body,
          piiRedacted: saved.piiRedacted,
          createdAt: saved.createdAt.toISOString(),
        },
        redactedTypes,
      });
    } catch (error) {
      console.error('Failed to send safe relay message:', error);
      res.status(500).json({ error: 'Unable to send safe relay message.' });
    }
  });

  app.post('/api/relay/:matchId/handover', requireAuth, async (req: AuthRequest, res) => {
    try {
      const limit = await relayHandoverLimiter.consume(getClientRateKey(req, 'relay-handover'));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({ error: 'Too many handover schedule updates. Please wait a moment.' });
        return;
      }

      const matchId = parseMatchId(req.params.matchId);
      if (!matchId) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }

      const parsed = handoverPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select a valid safe handover desk and time window.' });
        return;
      }
      if (!ALLOWED_SAFE_SPOT_NAMES.has(parsed.data.safeSpot)) {
        res.status(400).json({ error: 'Handover location must be a verified public security desk.' });
        return;
      }

      const viewer = await resolveRelayProfile(req);
      if (!viewer) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
      if (!match) {
        res.status(404).json({ error: 'Match record not found.' });
        return;
      }

      const [[lost], [found], [existing], matchClaims] = await Promise.all([
        db.select().from(lostItems).where(eq(lostItems.id, match.lostItemId)).limit(1),
        db.select().from(foundItems).where(eq(foundItems.id, match.foundItemId)).limit(1),
        db.select().from(handoverPlans).where(eq(handoverPlans.matchId, match.id)).limit(1),
        db.select({ claimantId: claims.claimantId }).from(claims).where(eq(claims.matchId, match.id)),
      ]);
      if (!lost || !found) {
        res.status(404).json({ error: 'Linked case dossiers not found.' });
        return;
      }

      const authorized = canAccessSafeRelayMutation({
        viewer,
        lostReporterId: lost.reporterId,
        foundReporterId: found.reporterId,
        claimantIds: matchClaims.map((c) => c.claimantId),
      });
      if (!authorized) {
        res.status(403).json({
          error: 'Only authorized case participants or administrators may schedule a safe handover.',
        });
        return;
      }

      const pin = existing?.handoverPin ?? generateHandoverPin();

      const [plan] = await db
        .insert(handoverPlans)
        .values({
          matchId: match.id,
          safeSpot: parsed.data.safeSpot,
          scheduledWindow: parsed.data.scheduledWindow,
          handoverPin: pin,
          status: 'PROPOSED',
          createdById: viewer.id,
        })
        .onConflictDoUpdate({
          target: handoverPlans.matchId,
          set: {
            safeSpot: parsed.data.safeSpot,
            scheduledWindow: parsed.data.scheduledWindow,
            status: 'PROPOSED',
            updatedAt: new Date(),
          },
        })
        .returning();

      await db.insert(safeRelayMessages).values({
        matchId: match.id,
        senderProfileId: viewer.id,
        senderRole: 'AI_COACH',
        callsign: 'PULSE · HANDOVER DESK',
        body: `Safe public handover proposed at ${plan.safeSpot} (${plan.scheduledWindow}). Present your verified one-time Handover PIN at the security desk.`,
        piiRedacted: false,
      });

      await logAgentActivity({
        division: 'PULSE',
        action: 'Scheduled Safe Public Handover',
        caseCode: lost?.caseCode ?? null,
        status: 'COMPLETED',
        durationMs: 18,
        details: `Handover proposed at ${plan.safeSpot} (${plan.scheduledWindow}). One-time PIN issued.`,
      });

      res.json({
        handoverPlan: {
          id: plan.id,
          safeSpot: plan.safeSpot,
          scheduledWindow: plan.scheduledWindow,
          status: plan.status,
          handoverPin: plan.handoverPin,
          updatedAt: plan.updatedAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Failed to schedule safe handover:', error);
      res.status(500).json({ error: 'Unable to save safe handover schedule.' });
    }
  });

  app.post('/api/relay/:matchId/ai-suggest', requireAuth, async (req: AuthRequest, res) => {
    try {
      const limit = await relayAiSuggestLimiter.consume(getClientRateKey(req, 'relay-ai'));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        res.status(429).json({ error: 'Too many AI draft requests. Please wait a minute.' });
        return;
      }

      const matchId = parseMatchId(req.params.matchId);
      if (!matchId) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }

      const viewer = await resolveRelayProfile(req);
      if (!viewer) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const apiKey = process.env['GEMINI_API_KEY'];
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const [match] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
      if (!match) {
        res.status(404).json({ error: 'Match record not found.' });
        return;
      }

      const [[lost], [found], matchClaims] = await Promise.all([
        db.select().from(lostItems).where(eq(lostItems.id, match.lostItemId)).limit(1),
        db.select().from(foundItems).where(eq(foundItems.id, match.foundItemId)).limit(1),
        db.select({ claimantId: claims.claimantId }).from(claims).where(eq(claims.matchId, match.id)),
      ]);
      if (!lost || !found) {
        res.status(404).json({ error: 'Linked case dossiers not found.' });
        return;
      }

      const authorized = canAccessSafeRelayMutation({
        viewer,
        lostReporterId: lost.reporterId,
        foundReporterId: found.reporterId,
        claimantIds: matchClaims.map((c) => c.claimantId),
      });
      if (!authorized) {
        res.status(403).json({
          error: 'Only authorized case participants or administrators may request AI handover drafts.',
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: `You are ORION Safety Coach for LOST & FOUND DETECTIVE.
Draft a polite, privacy-safe handover coordination message (max 280 chars, NO phone numbers, NO email addresses, NO private identifying details) and 3 concise in-person safety tips for returning this item:
Item: ${lost.itemName} (${lost.category})
Lost Zone: ${lost.generalLocation}
Found Zone: ${found.foundLocation}
Recommended Public Desks: Central Library Front Security Desk, Student Union Lost & Found Counter, HITEC City Metro Security Booth, Main Gate Visitor Information Booth.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              draftMessage: { type: Type.STRING },
              safetyTips: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['draftMessage', 'safetyTips'],
          },
        },
      });

      const raw = JSON.parse((response.text ?? '{}').trim()) as {
        draftMessage?: string;
        safetyTips?: string[];
      };

      const safeDraft = sanitizeRelayMessage(
        raw.draftMessage ||
          `Hello! Could we arrange a quick handover for ${lost.itemName} at the Central Library Front Security Desk? I can confirm our case PIN at the counter.`,
      ).sanitizedText;

      res.json({
        draftMessage: safeDraft,
        safetyTips: Array.isArray(raw.safetyTips) ? raw.safetyTips.slice(0, 3) : [],
      });
    } catch (error) {
      res.status(502).json({ error: formatAiError(error) });
    }
  });
}
