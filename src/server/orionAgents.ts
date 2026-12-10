import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  claims,
  foundItems,
  itemAnalyses,
  lostItems,
  matches,
  profiles,
  recoveryRecords,
  verificationQuestions,
} from '../db/schema.ts';
import {
  awardXpOnce,
  createNotification,
  getUploadedAssetById,
  logAgentActivity,
  unlockAchievementOnce,
} from '../db/repository.ts';
import {
  computeCosineSimilarity,
  computeLocationProximityScore,
  computeTemporalScore,
  computeTokenOverlapScore,
  computeWeightedNexusScore,
} from '../utils/investigation.ts';
import type { DivisionName, OrionChatResponse } from '../types/caseZero.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to activate live ORION intelligence.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function formatAiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'AI service unavailable.');
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { message?: string; status?: string; code?: number } };
      if (parsed.error?.code === 503 || parsed.error?.status === 'UNAVAILABLE') {
        return 'ORION intelligence servers are briefly experiencing high demand. Please retry in a moment.';
      }
      if (parsed.error?.message) {
        return parsed.error.message;
      }
    } catch {
      // fall through to raw message
    }
  }
  if (/503|UNAVAILABLE|high demand/i.test(trimmed)) {
    return 'ORION intelligence servers are briefly experiencing high demand. Please retry in a moment.';
  }
  return trimmed;
}

function isTransientOverload(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? '');
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(text);
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 200 * attempt));
      }
    }
  }
  throw lastError;
}

async function generateJsonResilient(
  ai: GoogleGenAI,
  params: {
    contents: unknown;
    responseSchema: Record<string, unknown>;
  },
) {
  try {
    return await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: params.contents as never,
        config: {
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema as never,
        },
      }),
    );
  } catch (primaryErr) {
    if (!isTransientOverload(primaryErr)) {
      throw primaryErr;
    }
    return await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: params.contents as never,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema as never,
        },
      }),
    );
  }
}

async function loadImageInlineData(
  photoUrl: string | null | undefined,
): Promise<{ mimeType: string; data: string } | null> {
  if (!photoUrl) return null;

  if (photoUrl.startsWith('/api/assets/')) {
    const assetId = photoUrl.slice('/api/assets/'.length).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!assetId) return null;
    const asset = await getUploadedAssetById(assetId);
    if (!asset) return null;
    return { mimeType: asset.mimeType, data: asset.dataBase64 };
  }

  if (photoUrl.startsWith('/src/assets/images/')) {
    const baseDir = path.resolve(process.cwd(), 'src/assets/images');
    const filename = path.basename(photoUrl);
    const resolved = path.resolve(baseDir, filename);
    if (!resolved.startsWith(baseDir + path.sep)) return null;
    try {
      const buf = await fs.readFile(resolved);
      const mimeType = filename.endsWith('.png')
        ? 'image/png'
        : filename.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      return { mimeType, data: buf.toString('base64') };
    } catch {
      return null;
    }
  }

  return null;
}

// ---------- DIVISION 01: SPECTRA (Visual & Characteristic Intelligence) ----------

const spectraSchema = z.object({
  detectedObject: z.string(),
  dominantColors: z.array(z.string()),
  shape: z.string(),
  extractedCategory: z.string(),
  distinguishingMarks: z.array(z.string()),
  qualityAssessment: z.enum(['CLEAR', 'MODERATE', 'UNCLEAR']),
  qualityNotes: z.string(),
  summary: z.string(),
});

export async function runSpectraAnalysis(params: {
  reportType: 'lost' | 'found';
  reportId: number;
  caseCode: string;
  itemName: string;
  category: string;
  description: string;
  color: string;
  photoUrl: string | null;
}) {
  const startedAt = Date.now();
  try {
    const ai = getGeminiClient();
    const inlineImage = await loadImageInlineData(params.photoUrl);

    const promptText = `You are SPECTRA, Division 01 Visual Intelligence for CASE ZERO.
Analyze this ${params.reportType.toUpperCase()} campus belonging report and any attached evidence photograph.
Item Name: ${params.itemName}
Reported Category: ${params.category}
Reported Color: ${params.color}
Public Description: ${params.description}
Photograph Attached: ${inlineImage ? 'YES' : 'NO'}

Extract exact visual characteristics, dominant colors, physical shape, visible distinguishing marks, and evaluate photograph quality (CLEAR, MODERATE, or UNCLEAR if blurry/dark/missing). Never invent marks not supported by the photo or description.`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (inlineImage) {
      parts.push({ inlineData: inlineImage });
    }
    parts.push({ text: promptText });

    const embedContents: Array<
      string | { inlineData: { data: string; mimeType: string } }
    > = [
      `${params.itemName}. Category: ${params.category}. Color: ${params.color}. ${params.description}`,
    ];
    if (inlineImage) {
      embedContents.push({
        inlineData: {
          data: inlineImage.data,
          mimeType: inlineImage.mimeType,
        },
      });
    }

    // Run SPECTRA visual extraction and multimodal embedding concurrently
    const [response, embedResult] = await Promise.all([
      generateJsonResilient(ai, {
        contents: { parts },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedObject: { type: Type.STRING },
            dominantColors: { type: Type.ARRAY, items: { type: Type.STRING } },
            shape: { type: Type.STRING },
            extractedCategory: { type: Type.STRING },
            distinguishingMarks: { type: Type.ARRAY, items: { type: Type.STRING } },
            qualityAssessment: { type: Type.STRING },
            qualityNotes: { type: Type.STRING },
            summary: { type: Type.STRING },
          },
          required: [
            'detectedObject',
            'dominantColors',
            'shape',
            'extractedCategory',
            'distinguishingMarks',
            'qualityAssessment',
            'qualityNotes',
            'summary',
          ],
        },
      }),
      ai.models
        .embedContent({
          model: 'gemini-embedding-2',
          contents: embedContents,
        })
        .catch((embedErr) => {
          console.warn('SPECTRA embedding fallback (non-fatal):', embedErr);
          return null;
        }),
    ]);

    const parsedRaw = JSON.parse((response.text ?? '{}').trim());
    const normalizedQuality = ['CLEAR', 'MODERATE', 'UNCLEAR'].includes(
      String(parsedRaw.qualityAssessment || '').toUpperCase(),
    )
      ? String(parsedRaw.qualityAssessment).toUpperCase()
      : inlineImage
        ? 'MODERATE'
        : 'UNCLEAR';

    const validated = spectraSchema.parse({
      ...parsedRaw,
      qualityAssessment: normalizedQuality,
    });

    let embeddingVector: number[] = [];
    let embeddingMethod = 'SPECTRA Structured Attribute Profile';

    const firstVec = embedResult?.embeddings?.[0]?.values;
    if (Array.isArray(firstVec) && firstVec.length > 0) {
      // Store compact normalized prefix (256 dims) for fast exact cosine similarity in PostgreSQL JSONB
      embeddingVector = firstVec.slice(0, 256);
      embeddingMethod = inlineImage
        ? 'gemini-embedding-2 (Multimodal Image + Text Vector)'
        : 'gemini-embedding-2 (Semantic Text Vector)';
    }

    const [saved] = await db
      .insert(itemAnalyses)
      .values({
        reportType: params.reportType,
        reportId: params.reportId,
        caseCode: params.caseCode,
        detectedObject: validated.detectedObject,
        dominantColors: validated.dominantColors,
        shape: validated.shape,
        extractedCategory: validated.extractedCategory,
        distinguishingMarks: validated.distinguishingMarks,
        qualityAssessment: validated.qualityAssessment,
        qualityNotes: validated.qualityNotes,
        embeddingVector,
        embeddingMethod,
        summary: validated.summary,
      })
      .onConflictDoUpdate({
        target: itemAnalyses.caseCode,
        set: {
          detectedObject: validated.detectedObject,
          dominantColors: validated.dominantColors,
          shape: validated.shape,
          extractedCategory: validated.extractedCategory,
          distinguishingMarks: validated.distinguishingMarks,
          qualityAssessment: validated.qualityAssessment,
          qualityNotes: validated.qualityNotes,
          embeddingVector,
          embeddingMethod,
          summary: validated.summary,
        },
      })
      .returning();

    await logAgentActivity({
      division: 'SPECTRA',
      action: inlineImage ? 'Visual & Embedding Extraction' : 'Descriptor Profile Extraction',
      caseCode: params.caseCode,
      status: 'COMPLETED',
      durationMs: Date.now() - startedAt,
      details: `${validated.detectedObject} (${validated.qualityAssessment}). Method: ${embeddingMethod}.`,
    });

    return { ok: true as const, analysis: saved };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SPECTRA analysis failed';
    await logAgentActivity({
      division: 'SPECTRA',
      action: 'Visual Forensic Extraction',
      caseCode: params.caseCode,
      status: 'FAILED',
      durationMs: Date.now() - startedAt,
      details: `Analysis did not complete: ${message}`,
    });
    return { ok: false as const, error: message };
  }
}

// ---------- DIVISION 02: NEXUS (Case Connection Intelligence) ----------

const nexusExplainSchema = z.object({
  explanation: z.string(),
  matchingFactors: z.array(z.string()),
  refinedTextScore: z.number().min(0).max(100),
});

export async function runNexusMatching(params: {
  triggerType: 'lost' | 'found';
  reportId: number;
  caseCode: string;
}) {
  const startedAt = Date.now();
  try {
    const [allAnalyses, allLost, allFound] = await Promise.all([
      db.select().from(itemAnalyses),
      db.select().from(lostItems),
      db.select().from(foundItems),
    ]);

    const analysisByCode = new Map(allAnalyses.map((a) => [a.caseCode, a]));
    const createdMatches: Array<typeof matches.$inferSelect> = [];

    const sourceLost =
      params.triggerType === 'lost' ? allLost.find((l) => l.id === params.reportId) : null;
    const sourceFound =
      params.triggerType === 'found' ? allFound.find((f) => f.id === params.reportId) : null;

    const candidates: Array<{
      lost: typeof lostItems.$inferSelect;
      found: typeof foundItems.$inferSelect;
    }> = [];

    if (sourceLost) {
      for (const f of allFound) {
        if (f.status !== 'RESOLVED') candidates.push({ lost: sourceLost, found: f });
      }
    } else if (sourceFound) {
      for (const l of allLost) {
        if (l.status !== 'RESOLVED') candidates.push({ lost: l, found: sourceFound });
      }
    }

    let ai: GoogleGenAI | null = null;
    try {
      ai = getGeminiClient();
    } catch {
      ai = null;
    }

    await Promise.all(
      candidates.map(async ({ lost, found }) => {
        const lostAnalysis = analysisByCode.get(lost.caseCode);
        const foundAnalysis = analysisByCode.get(found.caseCode);

        const vecA = lostAnalysis?.embeddingVector ?? [];
        const vecB = foundAnalysis?.embeddingVector ?? [];
        const hasEmbeddings = vecA.length > 0 && vecB.length > 0 && vecA.length === vecB.length;
        const embeddingCosine = hasEmbeddings ? computeCosineSimilarity(vecA, vecB) : 0;

        const textA = `${lost.itemName} ${lost.category} ${lost.color} ${lost.description} ${lostAnalysis?.summary ?? ''}`;
        const textB = `${found.itemName} ${found.category} ${found.color} ${found.description} ${foundAnalysis?.summary ?? ''}`;
        let textScore = computeTokenOverlapScore(textA, textB);

        const locationScore = computeLocationProximityScore(
          lost.latitude,
          lost.longitude,
          found.latitude,
          found.longitude,
          lost.generalLocation,
          found.foundLocation,
        );
        const timeScore = computeTemporalScore(lost.lastSeenDate, found.foundDate);

        const sameCategory = lost.category.toLowerCase() === found.category.toLowerCase();
        const colorMatch = lost.color
          .toLowerCase()
          .split(/[\s,/]+/)
          .some((c) => c.length > 2 && found.color.toLowerCase().includes(c));

        let scored = computeWeightedNexusScore({
          hasEmbeddings,
          embeddingCosine,
          textScore,
          locationScore,
          timeScore,
          sameCategory,
          colorMatch,
        });

        if (scored.overallScore < 52) return;

        let explanation = `Matched ${lost.itemName} (${lost.caseCode}) with ${found.itemName} (${found.caseCode}) based on category alignment, color attributes, location proximity (${locationScore}%), and timeframe correlation (${timeScore}%).`;
        let matchingFactors: string[] = [
          sameCategory ? `Shared classification: ${lost.category}` : `Related category pair`,
          colorMatch
            ? `Consistent color profile (${lost.color} / ${found.color})`
            : `Color descriptors reviewed`,
          `Spatial proximity score: ${locationScore}% (${lost.generalLocation} / ${found.foundLocation})`,
        ];

        if (ai) {
          try {
            const explainRes = await generateJsonResilient(ai, {
              contents: `You are NEXUS, Division 02 Case Connection Intelligence for CASE ZERO.
Compare these two public dossiers (never expose private info) and produce a concise factual match explanation.
LOST (${lost.caseCode}): ${lost.itemName} | ${lost.category} | ${lost.color} | ${lost.generalLocation} | ${lost.lastSeenDate} | ${lost.description}
FOUND (${found.caseCode}): ${found.itemName} | ${found.category} | ${found.color} | ${found.foundLocation} | ${found.foundDate} | ${found.description}
Computed visual score: ${scored.visualScore}/100 (${scored.similarityMethod}), location: ${locationScore}/100, time: ${timeScore}/100.`,
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  explanation: { type: Type.STRING },
                  matchingFactors: { type: Type.ARRAY, items: { type: Type.STRING } },
                  refinedTextScore: { type: Type.NUMBER },
                },
                required: ['explanation', 'matchingFactors', 'refinedTextScore'],
              },
            });

            const validated = nexusExplainSchema.parse(JSON.parse((explainRes.text ?? '{}').trim()));
            explanation = validated.explanation;
            matchingFactors = validated.matchingFactors.slice(0, 4);
            textScore = Math.round(validated.refinedTextScore);
            scored = computeWeightedNexusScore({
              hasEmbeddings,
              embeddingCosine,
              textScore,
              locationScore,
              timeScore,
              sameCategory,
              colorMatch,
            });
          } catch (err) {
            console.warn('NEXUS Gemini explanation skipped:', err);
          }
        }

        if (scored.overallScore < 55) return;

        // Insert with duplicate prevention on (lostItemId, foundItemId)
        const inserted = await db
          .insert(matches)
          .values({
            lostItemId: lost.id,
            foundItemId: found.id,
            overallScore: scored.overallScore,
            visualScore: scored.visualScore,
            textScore,
            locationScore,
            timeScore,
            similarityMethod: scored.similarityMethod,
            explanation,
            matchingFactors,
            status: 'POTENTIAL',
          })
          .onConflictDoNothing({ target: [matches.lostItemId, matches.foundItemId] })
          .returning();

        if (inserted.length > 0) {
          createdMatches.push(inserted[0]);

          await Promise.all([
            db.update(lostItems).set({ status: 'MATCH_FOUND' }).where(eq(lostItems.id, lost.id)),
            db.update(foundItems).set({ status: 'MATCH_FOUND' }).where(eq(foundItems.id, found.id)),
            runPulseMatchNotification({
              lostOwnerId: lost.reporterId,
              foundReporterId: found.reporterId,
              lostCaseCode: lost.caseCode,
              foundCaseCode: found.caseCode,
              itemName: lost.itemName,
              score: scored.overallScore,
            }),
          ]);
        }
      }),
    );

    await logAgentActivity({
      division: 'NEXUS',
      action: 'Cross-Case Similarity Sweep',
      caseCode: params.caseCode,
      status: 'COMPLETED',
      durationMs: Date.now() - startedAt,
      details: `Evaluated ${candidates.length} open counterpart dossiers; recorded ${createdMatches.length} new potential match(es).`,
    });

    return { ok: true as const, matchesCreated: createdMatches };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'NEXUS matching failed';
    await logAgentActivity({
      division: 'NEXUS',
      action: 'Cross-Case Similarity Sweep',
      caseCode: params.caseCode,
      status: 'FAILED',
      durationMs: Date.now() - startedAt,
      details: `Matching pipeline error: ${message}`,
    });
    return { ok: false as const, error: message, matchesCreated: [] };
  }
}

// ---------- DIVISION 03: SENTINEL (Identity & Ownership Verification) ----------

const sentinelQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        questionText: z.string(),
        expectedCriterion: z.string(),
      }),
    )
    .min(2)
    .max(3),
});

export async function runSentinelGenerateQuestions(params: {
  claimId: number;
  lostItem: typeof lostItems.$inferSelect;
  foundItem: typeof foundItems.$inferSelect;
}) {
  const startedAt = Date.now();
  try {
    const ai = getGeminiClient();
    const response = await generateJsonResilient(ai, {
      contents: `You are SENTINEL, Division 03 Identity & Ownership Intelligence for CASE ZERO.
Generate 3 sharp, fair private ownership verification questions to verify whether a claimant truly owns this item.
CRITICAL SECURITY RULE: Never reveal or hint at the private identifying characteristics inside questionText! Ask open-ended questions whose answers only the true owner would know.

Item Name: ${params.lostItem.itemName}
Category: ${params.lostItem.category}
Public Description: ${params.lostItem.description}
Private Owner Filing (CONFIDENTIAL — DO NOT REVEAL IN QUESTIONS): ${params.lostItem.privateCharacteristics}
Found Item Notes: ${params.foundItem.description}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                questionText: { type: Type.STRING },
                expectedCriterion: { type: Type.STRING },
              },
              required: ['questionText', 'expectedCriterion'],
            },
          },
        },
        required: ['questions'],
      },
    });

    const validated = sentinelQuestionsSchema.parse(JSON.parse((response.text ?? '{}').trim()));

    const inserted = await db
      .insert(verificationQuestions)
      .values(
        validated.questions.map((q) => ({
          claimId: params.claimId,
          questionText: q.questionText,
          expectedCriterion: q.expectedCriterion,
        })),
      )
      .returning();

    await logAgentActivity({
      division: 'SENTINEL',
      action: 'Generated Private Verification Challenge',
      caseCode: params.lostItem.caseCode,
      status: 'COMPLETED',
      durationMs: Date.now() - startedAt,
      details: `Issued ${inserted.length} private ownership questions for claim #${params.claimId}. Private traits sealed.`,
    });

    return { ok: true as const, questions: inserted };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SENTINEL challenge generation failed';
    await logAgentActivity({
      division: 'SENTINEL',
      action: 'Private Verification Challenge',
      caseCode: params.lostItem.caseCode,
      status: 'FAILED',
      durationMs: Date.now() - startedAt,
      details: message,
    });
    throw new Error(`SENTINEL could not generate verification questions: ${message}`, {
      cause: error,
    });
  }
}

const sentinelEvalSchema = z.object({
  confidenceScore: z.number().min(0).max(100),
  summary: z.string(),
  isSuspicious: z.boolean(),
  suspiciousReasons: z.array(z.string()),
  perQuestionAssessments: z.array(
    z.object({
      questionId: z.number(),
      assessment: z.string(),
    }),
  ),
});

export async function runSentinelEvaluateClaim(params: {
  claim: typeof claims.$inferSelect;
  lostItem: typeof lostItems.$inferSelect;
  questionsWithAnswers: Array<{
    id: number;
    questionText: string;
    expectedCriterion: string;
    claimantAnswer: string;
  }>;
}) {
  const startedAt = Date.now();
  try {
    const ai = getGeminiClient();

    const response = await generateJsonResilient(ai, {
      contents: `You are SENTINEL, Division 03 Ownership Verification Intelligence for CASE ZERO.
Evaluate the claimant's answers against the confidential owner characteristics.
SECURITY RULES:
- Never disclose the confidential characteristics verbatim in summary (keep summary safe for claimant view).
- Flag isSuspicious=true if answers are vague, evasive, contradictory, or appear guessed.
- Note: High-value items and uncertain claims ALWAYS require administrator approval.

Private Owner Characteristics (CONFIDENTIAL): ${params.lostItem.privateCharacteristics}
Item Value Classification: ${params.lostItem.estimatedValue}

Questions & Claimant Answers:
${JSON.stringify(params.questionsWithAnswers, null, 2)}`,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          confidenceScore: { type: Type.NUMBER },
          summary: { type: Type.STRING },
          isSuspicious: { type: Type.BOOLEAN },
          suspiciousReasons: { type: Type.ARRAY, items: { type: Type.STRING } },
          perQuestionAssessments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                questionId: { type: Type.NUMBER },
                assessment: { type: Type.STRING },
              },
              required: ['questionId', 'assessment'],
            },
          },
        },
        required: [
          'confidenceScore',
          'summary',
          'isSuspicious',
          'suspiciousReasons',
          'perQuestionAssessments',
        ],
      },
    });

    const validated = sentinelEvalSchema.parse(JSON.parse((response.text ?? '{}').trim()));

    for (const item of validated.perQuestionAssessments) {
      await db
        .update(verificationQuestions)
        .set({ aiMatchAssessment: item.assessment })
        .where(eq(verificationQuestions.id, item.questionId));
    }

    // Never automatically release valuable belongings based only on an AI score;
    // always route to Administrator Intelligence Centre for final release sign-off.
    const requiresAdminApproval =
      params.lostItem.estimatedValue === 'HIGH_VALUE' ||
      validated.isSuspicious ||
      validated.confidenceScore < 92 ||
      true;

    const nextStatus =
      validated.isSuspicious || validated.confidenceScore < 85
        ? 'ESCALATED'
        : 'ANSWERS_SUBMITTED';

    const [updatedClaim] = await db
      .update(claims)
      .set({
        status: nextStatus,
        sentinelConfidence: Math.round(validated.confidenceScore),
        sentinelSummary: validated.summary,
        isSuspicious: validated.isSuspicious,
        suspiciousReasons: validated.suspiciousReasons,
        requiresAdminApproval,
        updatedAt: new Date(),
      })
      .where(eq(claims.id, params.claim.id))
      .returning();

    // Notify administrators via PULSE
    const admins = await db.select().from(profiles).where(eq(profiles.role, 'admin'));
    for (const admin of admins) {
      await createNotification({
        userId: admin.id,
        type: validated.isSuspicious ? 'SYSTEM_ALERT' : 'VERIFICATION_REQUIRED',
        title: validated.isSuspicious
          ? `Suspicious Claim Escalated (${params.lostItem.caseCode})`
          : `Claim Awaiting Approval (${params.lostItem.caseCode})`,
        message: `SENTINEL evaluated Claim #${params.claim.id} at ${Math.round(validated.confidenceScore)}% confidence. Admin review required before release.`,
        relatedCaseCode: params.lostItem.caseCode,
      });
    }

    await logAgentActivity({
      division: 'SENTINEL',
      action: 'Ownership Answer Evaluation',
      caseCode: params.lostItem.caseCode,
      status: 'COMPLETED',
      durationMs: Date.now() - startedAt,
      details: `Confidence ${Math.round(validated.confidenceScore)}%. Suspicious: ${validated.isSuspicious ? 'FLAGGED' : 'NO'}. Escalated for administrator authorization.`,
    });

    return updatedClaim;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SENTINEL evaluation failed';
    await logAgentActivity({
      division: 'SENTINEL',
      action: 'Ownership Answer Evaluation',
      caseCode: params.lostItem.caseCode,
      status: 'FAILED',
      durationMs: Date.now() - startedAt,
      details: message,
    });
    throw new Error(`SENTINEL verification evaluation failed: ${message}`, { cause: error });
  }
}

// ---------- DIVISION 04: PULSE (Recovery Operations & Notifications) ----------

export async function runPulseMatchNotification(params: {
  lostOwnerId: number;
  foundReporterId: number;
  lostCaseCode: string;
  foundCaseCode: string;
  itemName: string;
  score: number;
}) {
  const startedAt = Date.now();
  await createNotification({
    userId: params.lostOwnerId,
    type: 'MATCH_FOUND',
    title: `Potential Match Found (${params.score}%)`,
    message: `NEXUS linked your missing ${params.itemName} (${params.lostCaseCode}) with found report ${params.foundCaseCode}. Open the Verification Chamber to claim.`,
    relatedCaseCode: params.lostCaseCode,
  });

  if (params.foundReporterId !== params.lostOwnerId) {
    await createNotification({
      userId: params.foundReporterId,
      type: 'MATCH_FOUND',
      title: `Found Evidence Matched (${params.foundCaseCode})`,
      message: `Your found report ${params.foundCaseCode} matched open case ${params.lostCaseCode} (${params.score}% confidence). Keep the item in custody until admin release.`,
      relatedCaseCode: params.foundCaseCode,
    });
  }

  await logAgentActivity({
    division: 'PULSE',
    action: 'Dispatched Match Alerts',
    caseCode: params.lostCaseCode,
    status: 'COMPLETED',
    durationMs: Date.now() - startedAt,
    details: `Notified involved investigators of ${params.score}% match between ${params.lostCaseCode} and ${params.foundCaseCode}.`,
  });
}

export async function runPulseConfirmRecovery(params: {
  claimId: number;
  adminId: number;
  handoverMethod: string;
  thankYouMessage?: string;
}) {
  const startedAt = Date.now();
  const [claim] = await db.select().from(claims).where(eq(claims.id, params.claimId)).limit(1);
  if (!claim) throw new Error('Claim not found.');

  const [lost] = await db.select().from(lostItems).where(eq(lostItems.id, claim.lostItemId)).limit(1);
  const [found] = await db.select().from(foundItems).where(eq(foundItems.id, claim.foundItemId)).limit(1);
  if (!lost || !found) throw new Error('Linked case records not found.');

  await db
    .update(claims)
    .set({ status: 'RECOVERED', reviewedById: params.adminId, updatedAt: new Date() })
    .where(eq(claims.id, claim.id));

  await db.update(matches).set({ status: 'CONFIRMED' }).where(eq(matches.id, claim.matchId));
  await db.update(lostItems).set({ status: 'RESOLVED' }).where(eq(lostItems.id, lost.id));
  await db.update(foundItems).set({ status: 'RESOLVED' }).where(eq(foundItems.id, found.id));

  const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const timeline = [
    { label: `Missing dossier ${lost.caseCode} filed`, timestamp: lost.createdAt.toISOString().replace('T', ' ').slice(0, 16), division: 'ORION' },
    { label: `Found evidence ${found.caseCode} logged`, timestamp: found.createdAt.toISOString().replace('T', ' ').slice(0, 16), division: 'SPECTRA' },
    { label: `NEXUS connected dossiers & opened claim #${claim.id}`, timestamp: claim.createdAt.toISOString().replace('T', ' ').slice(0, 16), division: 'NEXUS' },
    { label: `SENTINEL verified ownership & administrator approved release`, timestamp: nowIso, division: 'SENTINEL' },
    { label: `PULSE confirmed recovery via ${params.handoverMethod}`, timestamp: nowIso, division: 'PULSE' },
  ];

  const [record] = await db
    .insert(recoveryRecords)
    .values({
      claimId: claim.id,
      lostCaseCode: lost.caseCode,
      foundCaseCode: found.caseCode,
      handoverMethod: params.handoverMethod,
      thankYouMessage: params.thankYouMessage?.trim() || null,
      verifiedByAdminId: params.adminId,
      timeline,
    })
    .onConflictDoUpdate({
      target: recoveryRecords.claimId,
      set: {
        handoverMethod: params.handoverMethod,
        thankYouMessage: params.thankYouMessage?.trim() || null,
        timeline,
        recoveredAt: new Date(),
      },
    })
    .returning();

  // Award legitimate recovery XP (idempotent via unique actionKey)
  await awardXpOnce(
    claim.claimantId,
    `recovery:${claim.id}:owner`,
    `Confirmed Recovery ${lost.caseCode}`,
    150,
  );
  await unlockAchievementOnce(claim.claimantId, 'MYSTERY_SOLVER');

  if (found.reporterId !== claim.claimantId) {
    await awardXpOnce(
      found.reporterId,
      `recovery:${claim.id}:finder`,
      `Helped Recover ${lost.caseCode}`,
      250,
    );
    await unlockAchievementOnce(found.reporterId, 'RECOVERY_HERO');
  } else {
    await unlockAchievementOnce(claim.claimantId, 'RECOVERY_HERO');
  }

  await createNotification({
    userId: claim.claimantId,
    type: 'RECOVERY_CONFIRMED',
    title: `Case Solved: ${lost.caseCode}`,
    message: `Recovery confirmed via ${params.handoverMethod}. Your dossier is now marked RESOLVED.`,
    relatedCaseCode: lost.caseCode,
  });

  await logAgentActivity({
    division: 'PULSE',
    action: 'Recovery Confirmed & Archived',
    caseCode: lost.caseCode,
    status: 'COMPLETED',
    durationMs: Date.now() - startedAt,
    details: `Case ${lost.caseCode} / ${found.caseCode} transitioned to RESOLVED. Handover: ${params.handoverMethod}.`,
  });

  return { record, itemName: lost.itemName };
}

// ---------- CENTRAL ORCHESTRATOR: ORION ----------

const orionResponseSchema = z.object({
  reply: z.string(),
  intent: z.string(),
  extractedCharacteristics: z.object({
    objectType: z.string(),
    color: z.string(),
    locationHint: z.string(),
    timeframeHint: z.string(),
  }),
  matchedCases: z.array(
    z.object({
      caseCode: z.string(),
      itemName: z.string(),
      reportType: z.enum(['lost', 'found']),
      matchReason: z.string(),
      confidence: z.number().min(0).max(100),
    }),
  ),
  verificationSuggestions: z.array(z.string()),
  recommendedActions: z.array(z.string()),
  divisionsEngaged: z.array(z.enum(['ORION', 'SPECTRA', 'NEXUS', 'SENTINEL', 'PULSE'])),
});

export async function runOrionOrchestrator(params: {
  message: string;
  imageDataUrl?: string | null;
  publicCasesCatalog: Array<{
    caseCode: string;
    reportType: 'lost' | 'found';
    itemName: string;
    category: string;
    color: string;
    generalLocation: string;
    eventDate: string;
    description: string;
    status: string;
  }>;
}): Promise<OrionChatResponse> {
  const startedAt = Date.now();
  try {
    const ai = getGeminiClient();

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (params.imageDataUrl) {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
        params.imageDataUrl.trim(),
      );
      if (m) {
        parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
      }
    }

    const catalogJson = JSON.stringify(params.publicCasesCatalog.slice(0, 35));

    parts.push({
      text: `You are ORION, the central AI Investigation Partner of CASE ZERO: THE LOST WORLD.
Tone: Calm, razor-sharp, intelligent, collaborative detective partner — concise and genuinely helpful.
You coordinate four divisions: SPECTRA (Visual), NEXUS (Case Connections), SENTINEL (Ownership Verification), and PULSE (Recovery Operations).

User Message: "${params.message}"
Photograph Provided: ${parts.length > 0 ? 'YES' : 'NO'}

Active Public Case Catalog (ONLY reference real cases from this catalog; NEVER invent fake case codes):
${catalogJson}

Tasks:
1. Understand the user's description and any attached photograph.
2. Extract key item characteristics (objectType, color, locationHint, timeframeHint).
3. Search the provided catalog and return matching real cases with clear reasoning and realistic confidence scores (0-100). If none match, return an empty matchedCases array and explain why clearly.
4. Suggest 2-3 safe ownership verification questions (never leak private data).
5. Recommend concrete next actions inside CASE ZERO (e.g., filing a report, inspecting a match on the Evidence Wall, or opening the Verification Chamber).
6. List which divisions were genuinely engaged.`,
    });

    const response = await generateJsonResilient(ai, {
      contents: { parts },
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          intent: { type: Type.STRING },
          extractedCharacteristics: {
            type: Type.OBJECT,
            properties: {
              objectType: { type: Type.STRING },
              color: { type: Type.STRING },
              locationHint: { type: Type.STRING },
              timeframeHint: { type: Type.STRING },
            },
            required: ['objectType', 'color', 'locationHint', 'timeframeHint'],
          },
          matchedCases: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                caseCode: { type: Type.STRING },
                itemName: { type: Type.STRING },
                reportType: { type: Type.STRING },
                matchReason: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
              },
              required: ['caseCode', 'itemName', 'reportType', 'matchReason', 'confidence'],
            },
          },
          verificationSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommendedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
          divisionsEngaged: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'reply',
          'intent',
          'extractedCharacteristics',
          'matchedCases',
          'verificationSuggestions',
          'recommendedActions',
          'divisionsEngaged',
        ],
      },
    });

    const raw = JSON.parse((response.text ?? '{}').trim());
    const allowedCodes = new Set(params.publicCasesCatalog.map((c) => c.caseCode));
    const safeMatched = Array.isArray(raw.matchedCases)
      ? raw.matchedCases
          .filter((mc: { caseCode?: string }) => mc.caseCode && allowedCodes.has(mc.caseCode))
          .map((mc: { caseCode: string; itemName: string; reportType: string; matchReason: string; confidence: number }) => ({
            ...mc,
            reportType: mc.reportType === 'found' ? 'found' : 'lost',
          }))
      : [];

    const allowedDivisions: DivisionName[] = ['ORION', 'SPECTRA', 'NEXUS', 'SENTINEL', 'PULSE'];
    const safeDivisions = Array.isArray(raw.divisionsEngaged)
      ? raw.divisionsEngaged.filter((d: string): d is DivisionName =>
          allowedDivisions.includes(d as DivisionName),
        )
      : (['ORION', 'NEXUS'] as DivisionName[]);

    const validated = orionResponseSchema.parse({
      ...raw,
      matchedCases: safeMatched,
      divisionsEngaged: safeDivisions.length ? safeDivisions : ['ORION'],
    });

    await logAgentActivity({
      division: 'ORION',
      action: 'Natural-Language Investigation Query',
      caseCode: validated.matchedCases[0]?.caseCode ?? null,
      status: 'COMPLETED',
      durationMs: Date.now() - startedAt,
      details: `Intent: ${validated.intent}. Surface matches: ${validated.matchedCases.length}. Divisions: ${validated.divisionsEngaged.join(', ')}.`,
    });

    return validated;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ORION orchestration failed';
    await logAgentActivity({
      division: 'ORION',
      action: 'Natural-Language Investigation Query',
      caseCode: null,
      status: 'FAILED',
      durationMs: Date.now() - startedAt,
      details: message,
    });
    throw new Error(message, { cause: error });
  }
}
