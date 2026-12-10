import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { checkDatabaseConnectivity, db } from './src/db/index.ts';
import {
  agentActivity,
  claims,
  evidenceNotes,
  foundItems,
  lostItems,
  matches,
  notifications,
  profiles,
  recoveryRecords,
  verificationQuestions,
} from './src/db/schema.ts';
import {
  awardXpOnce,
  createNotification,
  ensureDemoSeedData,
  formatProfileDTO,
  getAcademyOverview,
  getAllCases,
  getAllMatches,
  getClaimsForViewer,
  getOrCreateProfile,
  getUploadedAssetById,
  markNotificationRead,
  nextCaseCode,
  saveUploadedAsset,
  unlockAchievementOnce,
} from './src/db/repository.ts';
import {
  formatAiError,
  runNexusMatching,
  runOrionOrchestrator,
  runPulseConfirmRecovery,
  runSentinelEvaluateClaim,
  runSentinelGenerateQuestions,
  runSpectraAnalysis,
} from './src/server/orionAgents.ts';
import { attachOrionLiveWebSocket } from './src/server/orionLiveBridge.ts';
import { registerSafeRelayRoutes } from './src/server/safeRelayRoutes.ts';
import {
  applySecurityHeaders,
  canAccessClaimDetails,
  getClientRateKey,
  isValidCaseCode,
} from './src/server/security.ts';
import {
  createRateLimiterFromEnv,
  getActiveStoreBackend,
} from './src/server/distributedStore.ts';
import {
  logStartupEnvironmentSummary,
  validateServerEnvironment,
} from './src/server/envConfig.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  resolveCampusCoordinates,
  validateSafeImageDataUrl,
} from './src/utils/investigation.ts';

dotenv.config();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(applySecurityHeaders);
app.use(express.json({ limit: '12mb' }));

// Pluggable sliding-window rate limiters (in-memory default, shared Redis/Memorystore when REDIS_URL is set)
const orionChatLimiter = createRateLimiterFromEnv({ maxRequests: 20, windowMs: 60_000 });
const uploadLimiter = createRateLimiterFromEnv({ maxRequests: 20, windowMs: 60_000 });
const reportSubmitLimiter = createRateLimiterFromEnv({ maxRequests: 12, windowMs: 60_000 });
const claimLimiter = createRateLimiterFromEnv({ maxRequests: 15, windowMs: 60_000 });

// ---------- Validation Schemas ----------

const uploadSchema = z.object({
  dataUrl: z.string().min(30),
});

const lostReportSchema = z.object({
  itemName: z.string().trim().min(2, 'Item name must be at least 2 characters').max(120),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10, 'Provide a clearer description (10+ characters)').max(1500),
  color: z.string().trim().min(2).max(60),
  lastSeenDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  approximateTime: z.string().trim().min(2).max(30),
  generalLocation: z.string().trim().min(2).max(120),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  photoUrl: z.string().max(300).nullable().optional(),
  privateCharacteristics: z
    .string()
    .trim()
    .min(6, 'Provide private identifying details for ownership verification')
    .max(1000),
  estimatedValue: z.enum(['STANDARD', 'HIGH_VALUE']).default('STANDARD'),
});

const foundReportSchema = z.object({
  itemName: z.string().trim().min(2, 'Item name must be at least 2 characters').max(120),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10, 'Provide a clearer description (10+ characters)').max(1500),
  color: z.string().trim().min(2).max(60),
  foundDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  foundLocation: z.string().trim().min(2).max(120),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  photoUrl: z.string().max(300).nullable().optional(),
  custodyInfo: z.string().trim().min(4, 'Provide custody location or desk details').max(400),
});

const noteSchema = z.object({
  noteText: z.string().trim().min(3).max(500),
});

const positionSchema = z.object({
  boardX: z.number().int().min(0).max(3000),
  boardY: z.number().int().min(0).max(3000),
});

const orionChatSchema = z.object({
  message: z.string().trim().min(2, 'Enter an investigation prompt').max(1200),
  imageDataUrl: z.string().nullable().optional(),
});

const initiateClaimSchema = z.object({
  matchId: z.number().int().positive(),
});

const submitAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.number().int().positive(),
        answer: z.string().trim().min(2, 'Answer each verification question thoroughly').max(800),
      }),
    )
    .min(1),
});

const adminDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT', 'ESCALATE', 'CONFIRM_RECOVERY']),
  adminNotes: z.string().trim().max(600).optional(),
  handoverMethod: z.string().trim().max(160).optional(),
  thankYouMessage: z.string().trim().max(400).optional(),
});

const adminRoleSchema = z.object({
  role: z.enum(['admin', 'investigator']),
});

function sanitizePhotoUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('/api/assets/') || url.startsWith('/src/assets/images/')) {
    return url;
  }
  return null;
}

async function resolveViewerProfile(req: AuthRequest) {
  if (!req.user) return null;
  return getOrCreateProfile(
    req.user.uid,
    req.user.email ?? `${req.user.uid}@casezero.local`,
    req.user.name,
    req.user.picture ?? null,
  );
}

// ---------- API Routes ----------

app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = await resolveViewerProfile(req);
    if (!profile) {
      res.status(401).json({ error: 'Unable to load investigator profile.' });
      return;
    }
    res.json({ profile: formatProfileDTO(profile) });
  } catch (error) {
    console.error('/api/me failed:', error);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

app.get('/api/bootstrap', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDemoSeedData();
    const viewer = await resolveViewerProfile(req);

    const [cases, allMatches, activityRows, recoveryRows, notifRows] = await Promise.all([
      getAllCases(viewer),
      getAllMatches(),
      db.select().from(agentActivity).orderBy(desc(agentActivity.createdAt)).limit(30),
      db.select().from(recoveryRecords).orderBy(desc(recoveryRecords.recoveredAt)).limit(10),
      viewer
        ? db
            .select()
            .from(notifications)
            .where(eq(notifications.userId, viewer.id))
            .orderBy(desc(notifications.createdAt))
            .limit(30)
        : Promise.resolve([]),
    ]);

    const caseNameByCode = new Map(cases.map((c) => [c.caseCode, c.itemName]));

    const activeCount = cases.filter((c) => c.status !== 'RESOLVED').length;
    const resolvedCount = cases.filter((c) => c.status === 'RESOLVED').length;
    const matchCount = allMatches.filter((m) => m.status !== 'DISMISSED').length;

    res.json({
      profile: viewer ? formatProfileDTO(viewer) : null,
      cases,
      matches: allMatches,
      agentActivity: activityRows.map((a) => ({
        id: a.id,
        division: a.division,
        action: a.action,
        caseCode: a.caseCode,
        status: a.status,
        durationMs: a.durationMs,
        details: a.details,
        createdAt: a.createdAt.toISOString(),
      })),
      recoveries: recoveryRows.map((r) => ({
        id: r.id,
        claimId: r.claimId,
        lostCaseCode: r.lostCaseCode,
        foundCaseCode: r.foundCaseCode,
        itemName: caseNameByCode.get(r.lostCaseCode) ?? 'Recovered Belonging',
        handoverMethod: r.handoverMethod,
        thankYouMessage: r.thankYouMessage,
        timeline: r.timeline ?? [],
        recoveredAt: r.recoveredAt.toISOString(),
      })),
      notifications: notifRows.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        relatedCaseCode: n.relatedCaseCode,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      })),
      stats: {
        totalCases: cases.length,
        activeCases: activeCount,
        resolvedCases: recoveryRows.length,
        activeMatches: matchCount,
        geminiConfigured: Boolean(
          process.env['GEMINI_API_KEY'] && process.env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY',
        ),
      },
    });
  } catch (error) {
    console.error('/api/bootstrap failed:', error);
    res.status(500).json({ error: 'Unable to load CASE ZERO intelligence workspace.' });
  }
});

app.get('/api/assets/:id', async (req, res) => {
  try {
    const cleanId = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) {
      res.status(400).json({ error: 'Invalid asset ID' });
      return;
    }
    const asset = await getUploadedAssetById(cleanId);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }
    const buffer = Buffer.from(asset.dataBase64, 'base64');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buffer);
  } catch (error) {
    console.error('/api/assets failed:', error);
    res.status(500).json({ error: 'Failed to serve asset' });
  }
});

app.post('/api/uploads', requireAuth, async (req: AuthRequest, res) => {
  try {
    const limit = await uploadLimiter.consume(getClientRateKey(req, 'uploads'));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Upload rate limit reached. Please wait a moment.' });
      return;
    }
    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid image payload.' });
      return;
    }
    const check = validateSafeImageDataUrl(parsed.data.dataUrl);
    if (!check.valid || !check.mimeType || !check.base64Data || !check.sizeBytes) {
      res.status(400).json({ error: check.error ?? 'Invalid image upload.' });
      return;
    }
    const assetId = crypto.randomUUID().replace(/-/g, '');
    const photoUrl = await saveUploadedAsset({
      id: assetId,
      mimeType: check.mimeType,
      dataBase64: check.base64Data,
      sizeBytes: check.sizeBytes,
      uploaderUid: req.user!.uid,
    });
    res.status(201).json({ photoUrl, assetId });
  } catch (error) {
    console.error('/api/uploads failed:', error);
    res.status(500).json({ error: 'Photograph upload failed. Please retry.' });
  }
});

app.post('/api/reports/lost', requireAuth, async (req: AuthRequest, res) => {
  try {
    const limit = await reportSubmitLimiter.consume(getClientRateKey(req, 'reports'));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many report submissions. Please wait a minute.' });
      return;
    }
    const parsed = lostReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Please check all required fields.',
      });
      return;
    }

    const profile = await resolveViewerProfile(req);
    if (!profile) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const d = parsed.data;
    const coords =
      typeof d.latitude === 'number' && typeof d.longitude === 'number'
        ? { lat: d.latitude, lng: d.longitude }
        : resolveCampusCoordinates(d.generalLocation);

    const caseCode = await nextCaseCode();
    const safePhoto = sanitizePhotoUrl(d.photoUrl);

    const [inserted] = await db
      .insert(lostItems)
      .values({
        caseCode,
        reporterId: profile.id,
        itemName: d.itemName,
        category: d.category,
        description: d.description,
        color: d.color,
        lastSeenDate: d.lastSeenDate,
        approximateTime: d.approximateTime,
        generalLocation: d.generalLocation,
        latitude: coords.lat,
        longitude: coords.lng,
        photoUrl: safePhoto,
        privateCharacteristics: d.privateCharacteristics,
        estimatedValue: d.estimatedValue,
        status: 'UNDER_INVESTIGATION',
        boardX: 100 + Math.floor(Math.random() * 140),
        boardY: 120 + Math.floor(Math.random() * 240),
        isDemo: false,
      })
      .returning();

    await awardXpOnce(profile.id, `lost:${caseCode}`, `Filed Lost Dossier ${caseCode}`, 80);
    await unlockAchievementOnce(profile.id, 'FIRST_CASE');
    if (safePhoto) {
      await unlockAchievementOnce(profile.id, 'EVIDENCE_SPECIALIST');
    }

    // Automated Investigation Pipeline: SPECTRA -> NEXUS -> PULSE
    const spectraResult = await runSpectraAnalysis({
      reportType: 'lost',
      reportId: inserted.id,
      caseCode,
      itemName: inserted.itemName,
      category: inserted.category,
      description: inserted.description,
      color: inserted.color,
      photoUrl: safePhoto,
    });

    const nexusResult = await runNexusMatching({
      triggerType: 'lost',
      reportId: inserted.id,
      caseCode,
    });

    res.status(201).json({
      caseCode,
      reportId: inserted.id,
      spectraStatus: spectraResult.ok ? 'COMPLETED' : 'FAILED',
      spectraError: spectraResult.ok ? null : spectraResult.error,
      matchesFound: nexusResult.matchesCreated.length,
    });
  } catch (error) {
    console.error('/api/reports/lost failed:', error);
    res.status(500).json({ error: 'Could not save lost-item report. Please try again.' });
  }
});

app.post('/api/reports/found', requireAuth, async (req: AuthRequest, res) => {
  try {
    const limit = await reportSubmitLimiter.consume(getClientRateKey(req, 'reports'));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many report submissions. Please wait a minute.' });
      return;
    }
    const parsed = foundReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Please check all required fields.',
      });
      return;
    }

    const profile = await resolveViewerProfile(req);
    if (!profile) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const d = parsed.data;
    const coords =
      typeof d.latitude === 'number' && typeof d.longitude === 'number'
        ? { lat: d.latitude, lng: d.longitude }
        : resolveCampusCoordinates(d.foundLocation);

    const caseCode = await nextCaseCode();
    const safePhoto = sanitizePhotoUrl(d.photoUrl);

    const [inserted] = await db
      .insert(foundItems)
      .values({
        caseCode,
        reporterId: profile.id,
        itemName: d.itemName,
        category: d.category,
        description: d.description,
        color: d.color,
        foundDate: d.foundDate,
        foundLocation: d.foundLocation,
        latitude: coords.lat,
        longitude: coords.lng,
        photoUrl: safePhoto,
        custodyInfo: d.custodyInfo,
        status: 'UNDER_INVESTIGATION',
        boardX: 460 + Math.floor(Math.random() * 140),
        boardY: 120 + Math.floor(Math.random() * 240),
        isDemo: false,
      })
      .returning();

    await awardXpOnce(profile.id, `found:${caseCode}`, `Logged Found Evidence ${caseCode}`, 120);
    await unlockAchievementOnce(profile.id, 'FIRST_CASE');
    if (safePhoto) {
      await unlockAchievementOnce(profile.id, 'EVIDENCE_SPECIALIST');
    }

    const userFoundRows = await db
      .select({ id: foundItems.id })
      .from(foundItems)
      .where(eq(foundItems.reporterId, profile.id));
    if (userFoundRows.length >= 2) {
      await unlockAchievementOnce(profile.id, 'CAMPUS_GUARDIAN');
    }

    // Automated Investigation Pipeline: SPECTRA -> NEXUS -> PULSE
    const spectraResult = await runSpectraAnalysis({
      reportType: 'found',
      reportId: inserted.id,
      caseCode,
      itemName: inserted.itemName,
      category: inserted.category,
      description: inserted.description,
      color: inserted.color,
      photoUrl: safePhoto,
    });

    const nexusResult = await runNexusMatching({
      triggerType: 'found',
      reportId: inserted.id,
      caseCode,
    });

    res.status(201).json({
      caseCode,
      reportId: inserted.id,
      spectraStatus: spectraResult.ok ? 'COMPLETED' : 'FAILED',
      spectraError: spectraResult.ok ? null : spectraResult.error,
      matchesFound: nexusResult.matchesCreated.length,
    });
  } catch (error) {
    console.error('/api/reports/found failed:', error);
    res.status(500).json({ error: 'Could not save found-item report. Please try again.' });
  }
});

app.post('/api/cases/:caseCode/notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Investigation note must be between 3 and 500 characters.' });
      return;
    }
    const profile = await resolveViewerProfile(req);
    if (!profile) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const caseCode = String(req.params.caseCode || '').trim();
    if (!isValidCaseCode(caseCode)) {
      res.status(400).json({ error: 'Invalid case code format.' });
      return;
    }
    const [[lostExists], [foundExists]] = await Promise.all([
      db.select({ id: lostItems.id }).from(lostItems).where(eq(lostItems.caseCode, caseCode)).limit(1),
      db.select({ id: foundItems.id }).from(foundItems).where(eq(foundItems.caseCode, caseCode)).limit(1),
    ]);
    if (!lostExists && !foundExists) {
      res.status(404).json({ error: 'Case dossier not found.' });
      return;
    }

    const [note] = await db
      .insert(evidenceNotes)
      .values({
        caseCode,
        authorId: profile.id,
        noteText: parsed.data.noteText,
      })
      .returning();

    await awardXpOnce(
      profile.id,
      `note:${caseCode}`,
      `Added Investigation Note to ${caseCode}`,
      35,
    );

    res.status(201).json({
      note: {
        id: note.id,
        caseCode: note.caseCode,
        authorName: profile.displayName,
        noteText: note.noteText,
        createdAt: note.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Add note failed:', error);
    res.status(500).json({ error: 'Failed to save investigation note.' });
  }
});

app.patch('/api/cases/:caseCode/position', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = positionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid coordinates' });
      return;
    }
    const caseCode = String(req.params.caseCode || '').trim();
    if (!isValidCaseCode(caseCode)) {
      res.status(400).json({ error: 'Invalid case code format.' });
      return;
    }
    const viewer = await resolveViewerProfile(req);
    if (!viewer) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const [[lostRow], [foundRow]] = await Promise.all([
      db.select().from(lostItems).where(eq(lostItems.caseCode, caseCode)).limit(1),
      db.select().from(foundItems).where(eq(foundItems.caseCode, caseCode)).limit(1),
    ]);
    const target = lostRow ?? foundRow;
    if (!target) {
      res.status(404).json({ error: 'Case dossier not found.' });
      return;
    }
    if (viewer.role !== 'admin' && target.reporterId !== viewer.id) {
      res.status(403).json({ error: 'Only the case owner or an administrator may move this dossier.' });
      return;
    }

    if (lostRow) {
      await db
        .update(lostItems)
        .set({ boardX: parsed.data.boardX, boardY: parsed.data.boardY })
        .where(eq(lostItems.id, lostRow.id));
    } else if (foundRow) {
      await db
        .update(foundItems)
        .set({ boardX: parsed.data.boardX, boardY: parsed.data.boardY })
        .where(eq(foundItems.id, foundRow.id));
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Update board position failed:', error);
    res.status(500).json({ error: 'Failed to save position.' });
  }
});

app.post('/api/orion/chat', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const limit = await orionChatLimiter.consume(getClientRateKey(req, 'orion'));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'ORION AI rate limit reached. Please wait a moment before asking again.' });
      return;
    }
    const parsed = orionChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid ORION message.' });
      return;
    }

    if (parsed.data.imageDataUrl) {
      const check = validateSafeImageDataUrl(parsed.data.imageDataUrl);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
    }

    const cases = await getAllCases(null);
    const catalog = cases.map((c) => ({
      caseCode: c.caseCode,
      reportType: c.reportType,
      itemName: c.itemName,
      category: c.category,
      color: c.color,
      generalLocation: c.generalLocation,
      eventDate: c.eventDate,
      description: c.description,
      status: c.status,
    }));

    const result = await runOrionOrchestrator({
      message: parsed.data.message,
      imageDataUrl: parsed.data.imageDataUrl ?? null,
      publicCasesCatalog: catalog,
    });

    res.json(result);
  } catch (error) {
    console.error('/api/orion/chat failed:', error);
    res.status(502).json({ error: formatAiError(error) });
  }
});

app.get('/api/claims', requireAuth, async (req: AuthRequest, res) => {
  try {
    const viewer = await resolveViewerProfile(req);
    if (!viewer) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const list = await getClaimsForViewer(viewer);
    res.json({ claims: list });
  } catch (error) {
    console.error('/api/claims failed:', error);
    res.status(500).json({ error: 'Unable to load verification claims.' });
  }
});

app.get('/api/claims/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const claimId = Number(req.params.id);
    if (!Number.isInteger(claimId) || claimId <= 0) {
      res.status(400).json({ error: 'Invalid claim ID.' });
      return;
    }
    const viewer = await resolveViewerProfile(req);
    if (!viewer) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const [claimRow] = await db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
    if (!claimRow) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }
    if (!canAccessClaimDetails(viewer, claimRow.claimantId)) {
      res.status(403).json({ error: 'Forbidden: Only the claimant or an administrator may access this claim.' });
      return;
    }
    const list = await getClaimsForViewer(viewer);
    const dto = list.find((c) => c.id === claimRow.id);
    if (!dto) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }
    res.json({ claim: dto });
  } catch (error) {
    console.error('GET /api/claims/:id failed:', error);
    res.status(500).json({ error: 'Unable to load claim details.' });
  }
});

app.post('/api/claims', requireAuth, async (req: AuthRequest, res) => {
  try {
    const limit = await claimLimiter.consume(getClientRateKey(req, 'claims'));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many verification requests. Please wait a moment.' });
      return;
    }
    const parsed = initiateClaimSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select a valid match to open a verification claim.' });
      return;
    }
    const viewer = await resolveViewerProfile(req);
    if (!viewer) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const [matchRow] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, parsed.data.matchId))
      .limit(1);
    if (!matchRow) {
      res.status(404).json({ error: 'Match record not found.' });
      return;
    }

    const [lost] = await db
      .select()
      .from(lostItems)
      .where(eq(lostItems.id, matchRow.lostItemId))
      .limit(1);
    const [found] = await db
      .select()
      .from(foundItems)
      .where(eq(foundItems.id, matchRow.foundItemId))
      .limit(1);
    if (!lost || !found) {
      res.status(404).json({ error: 'Linked dossiers not found.' });
      return;
    }

    // Check if claimant already opened a claim for this match
    const existingClaims = await db
      .select()
      .from(claims)
      .where(eq(claims.matchId, matchRow.id));
    const mine = existingClaims.find((c) => c.claimantId === viewer.id);
    if (mine) {
      const myClaims = await getClaimsForViewer(viewer);
      const dto = myClaims.find((c) => c.id === mine.id);
      res.json({ claim: dto, alreadyOpen: true });
      return;
    }

    const [createdClaim] = await db
      .insert(claims)
      .values({
        matchId: matchRow.id,
        lostItemId: lost.id,
        foundItemId: found.id,
        claimantId: viewer.id,
        status: 'OPEN',
        requiresAdminApproval: true,
      })
      .returning();

    await runSentinelGenerateQuestions({
      claimId: createdClaim.id,
      lostItem: lost,
      foundItem: found,
    });

    await db
      .update(matches)
      .set({ status: 'UNDER_VERIFICATION' })
      .where(eq(matches.id, matchRow.id));
    await db.update(lostItems).set({ status: 'VERIFICATION' }).where(eq(lostItems.id, lost.id));
    await db.update(foundItems).set({ status: 'VERIFICATION' }).where(eq(foundItems.id, found.id));

    const updatedList = await getClaimsForViewer(viewer);
    const dto = updatedList.find((c) => c.id === createdClaim.id);
    res.status(201).json({ claim: dto });
  } catch (error) {
    console.error('POST /api/claims failed:', error);
    res.status(502).json({ error: formatAiError(error) });
  }
});

app.post('/api/claims/:id/verify', requireAuth, async (req: AuthRequest, res) => {
  try {
    const limit = await claimLimiter.consume(getClientRateKey(req, 'claims-verify'));
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many verification attempts. Please wait a moment.' });
      return;
    }
    const claimId = Number(req.params.id);
    if (!Number.isInteger(claimId) || claimId <= 0) {
      res.status(400).json({ error: 'Invalid claim ID.' });
      return;
    }

    const parsed = submitAnswersSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Provide all answers.' });
      return;
    }

    const viewer = await resolveViewerProfile(req);
    if (!viewer) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const [claim] = await db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
    if (!claim) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }
    if (claim.claimantId !== viewer.id && viewer.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: Only the claimant may submit answers.' });
      return;
    }

    const [lost] = await db
      .select()
      .from(lostItems)
      .where(eq(lostItems.id, claim.lostItemId))
      .limit(1);
    if (!lost) {
      res.status(404).json({ error: 'Lost dossier not found.' });
      return;
    }

    const qRows = await db
      .select()
      .from(verificationQuestions)
      .where(eq(verificationQuestions.claimId, claim.id));

    const answerMap = new Map(parsed.data.answers.map((a) => [a.questionId, a.answer]));
    const evalPayload: Array<{
      id: number;
      questionText: string;
      expectedCriterion: string;
      claimantAnswer: string;
    }> = [];

    for (const q of qRows) {
      const ans = answerMap.get(q.id);
      if (ans) {
        await db
          .update(verificationQuestions)
          .set({ claimantAnswer: ans })
          .where(eq(verificationQuestions.id, q.id));
        evalPayload.push({
          id: q.id,
          questionText: q.questionText,
          expectedCriterion: q.expectedCriterion,
          claimantAnswer: ans,
        });
      }
    }

    await runSentinelEvaluateClaim({
      claim,
      lostItem: lost,
      questionsWithAnswers: evalPayload,
    });

    await awardXpOnce(
      viewer.id,
      `verify:${claim.id}`,
      `Completed SENTINEL Verification for ${lost.caseCode}`,
      60,
    );

    const updatedList = await getClaimsForViewer(viewer);
    const dto = updatedList.find((c) => c.id === claim.id);
    res.json({ claim: dto });
  } catch (error) {
    console.error('POST /api/claims/:id/verify failed:', error);
    res.status(502).json({ error: formatAiError(error) });
  }
});

app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const viewer = await resolveViewerProfile(req);
    if (!viewer) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, viewer.id))
      .orderBy(desc(notifications.createdAt))
      .limit(40);

    res.json({
      notifications: rows.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        relatedCaseCode: n.relatedCaseCode,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('/api/notifications failed:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

app.post('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const viewer = await resolveViewerProfile(req);
    if (!viewer) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid notification ID' });
      return;
    }
    await markNotificationRead(viewer.id, id);
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark notification read failed:', error);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

app.get('/api/academy', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const viewer = await resolveViewerProfile(req);
    const overview = await getAcademyOverview(viewer);
    res.json(overview);
  } catch (error) {
    console.error('/api/academy failed:', error);
    res.status(500).json({ error: 'Failed to load Detective Academy.' });
  }
});

// ---------- Administrator Intelligence Centre (Strict RBAC) ----------

app.get('/api/admin/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const viewer = await resolveViewerProfile(req);
    if (!viewer || viewer.role !== 'admin') {
      res.status(403).json({ error: 'Administrator clearance required.' });
      return;
    }

    const [cases, allMatches, allClaims, allUsers, logs, recoveries] = await Promise.all([
      getAllCases(viewer),
      getAllMatches(),
      getClaimsForViewer(viewer),
      db.select().from(profiles).orderBy(desc(profiles.xp)),
      db.select().from(agentActivity).orderBy(desc(agentActivity.createdAt)).limit(50),
      db.select().from(recoveryRecords).orderBy(desc(recoveryRecords.recoveredAt)),
    ]);

    res.json({
      metrics: {
        activeCases: cases.filter((c) => c.status !== 'RESOLVED').length,
        unresolvedCases: cases.filter((c) => c.status === 'UNDER_INVESTIGATION' || c.status === 'ACTIVE').length,
        potentialMatches: allMatches.filter((m) => m.status === 'POTENTIAL').length,
        pendingVerification: allClaims.filter(
          (c) => c.status === 'OPEN' || c.status === 'ANSWERS_SUBMITTED' || c.status === 'ESCALATED',
        ).length,
        approvedClaims: allClaims.filter((c) => c.status === 'APPROVED').length,
        successfulRecoveries: recoveries.length,
        suspiciousSubmissions: allClaims.filter((c) => c.isSuspicious).length,
      },
      claims: allClaims,
      users: allUsers.map((u) => formatProfileDTO(u)),
      agentLogs: logs.map((a) => ({
        id: a.id,
        division: a.division,
        action: a.action,
        caseCode: a.caseCode,
        status: a.status,
        durationMs: a.durationMs,
        details: a.details,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('/api/admin/overview failed:', error);
    res.status(500).json({ error: 'Failed to load Administrator Intelligence Centre.' });
  }
});

app.post('/api/admin/claims/:id/decision', requireAuth, async (req: AuthRequest, res) => {
  try {
    const viewer = await resolveViewerProfile(req);
    if (!viewer || viewer.role !== 'admin') {
      res.status(403).json({ error: 'Administrator clearance required.' });
      return;
    }

    const claimId = Number(req.params.id);
    if (!Number.isInteger(claimId) || claimId <= 0) {
      res.status(400).json({ error: 'Invalid claim ID.' });
      return;
    }

    const parsed = adminDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid decision payload.' });
      return;
    }

    const [claim] = await db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
    if (!claim) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }

    if (parsed.data.decision === 'CONFIRM_RECOVERY') {
      const result = await runPulseConfirmRecovery({
        claimId: claim.id,
        adminId: viewer.id,
        handoverMethod: parsed.data.handoverMethod || 'Campus Security Desk',
        thankYouMessage: parsed.data.thankYouMessage,
      });
      res.json({
        status: 'RECOVERED',
        recovery: {
          ...result.record,
          itemName: result.itemName,
          recoveredAt: result.record.recoveredAt.toISOString(),
        },
      });
      return;
    }

    const statusMap = {
      APPROVE: 'APPROVED',
      REJECT: 'REJECTED',
      ESCALATE: 'ESCALATED',
    } as const;
    const nextStatus = statusMap[parsed.data.decision];

    await db
      .update(claims)
      .set({
        status: nextStatus,
        reviewedById: viewer.id,
        adminNotes: parsed.data.adminNotes ?? null,
        updatedAt: new Date(),
      })
      .where(eq(claims.id, claim.id));

    await createNotification({
      userId: claim.claimantId,
      type: 'CLAIM_UPDATE',
      title: `Claim #${claim.id} ${nextStatus}`,
      message:
        nextStatus === 'APPROVED'
          ? 'Administrator approved your ownership claim. Proceed to the designated campus desk to complete handover.'
          : nextStatus === 'REJECTED'
            ? `Your ownership claim was not approved.${parsed.data.adminNotes ? ` Note: ${parsed.data.adminNotes}` : ''}`
            : 'Your claim has been escalated for additional in-person review.',
      relatedCaseCode: null,
    });

    res.json({ status: nextStatus });
  } catch (error) {
    console.error('Admin claim decision failed:', error);
    res.status(500).json({ error: 'Failed to update claim decision.' });
  }
});

app.patch('/api/admin/users/:id/role', requireAuth, async (req: AuthRequest, res) => {
  try {
    const viewer = await resolveViewerProfile(req);
    if (!viewer || viewer.role !== 'admin') {
      res.status(403).json({ error: 'Administrator clearance required.' });
      return;
    }
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const parsedRole = adminRoleSchema.safeParse(req.body);
    if (!parsedRole.success) {
      res.status(400).json({ error: 'Role must be either admin or investigator.' });
      return;
    }
    if (targetId === viewer.id && parsedRole.data.role !== 'admin') {
      res.status(400).json({ error: 'Administrators cannot revoke their own admin access.' });
      return;
    }
    const [updated] = await db
      .update(profiles)
      .set({ role: parsedRole.data.role, updatedAt: new Date() })
      .where(eq(profiles.id, targetId))
      .returning({ id: profiles.id, role: profiles.role });
    if (!updated) {
      res.status(404).json({ error: 'Target investigator account not found.' });
      return;
    }
    res.json({ ok: true, role: updated.role });
  } catch (error) {
    console.error('Admin user role update failed:', error);
    res.status(500).json({ error: 'Failed to update user role.' });
  }
});

registerSafeRelayRoutes(app);

// Secret-safe readiness & health endpoint for Cloud Run / load balancers / ops checks
app.get('/api/health', async (_req, res) => {
  const dbHealth = await checkDatabaseConnectivity();
  const envReport = validateServerEnvironment(process.env);
  const backend = getActiveStoreBackend();
  const overallOk = dbHealth.ok && envReport.ok;

  res.status(overallOk ? 200 : 503).json({
    status: overallOk ? 'ok' : 'degraded',
    database: dbHealth.ok ? 'connected' : 'unreachable',
    databaseLatencyMs: dbHealth.latencyMs,
    cacheBackend: backend,
    rateLimiterBackend: backend,
    geminiConfigured: envReport.geminiConfigured,
    environment: envReport.mode,
    warningsCount: envReport.warnings.length,
    uptimeSec: Math.round(process.uptime()),
  });
});

// ---------- Server Bootstrap (Vite Dev Middleware / Static Dist) ----------

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  const isProd = process.env['NODE_ENV'] === 'production';
  logStartupEnvironmentSummary(process.env);

  app.use(
    '/src/assets/images',
    express.static(path.resolve(process.cwd(), 'src/assets/images'), {
      maxAge: '7d',
      immutable: true,
    }),
  );

  const server = http.createServer(app);
  attachOrionLiveWebSocket(server);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
          path: '/__vite_hmr',
        },
        watch: process.env['DISABLE_HMR'] === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '1d',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`CASE ZERO server active on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CASE ZERO server:', err);
  process.exit(1);
});
