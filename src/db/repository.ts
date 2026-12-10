import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  achievements,
  agentActivity,
  claims,
  evidenceNotes,
  foundItems,
  itemAnalyses,
  lostItems,
  matches,
  notifications,
  profiles,
  recoveryRecords,
  uploadedAssets,
  userXp,
  verificationQuestions,
  type RecoveryTimelineEntry,
} from './schema.ts';
import {
  calculateRankFromXp,
  formatCaseCode,
  obfuscateCoordinates,
} from '../utils/investigation.ts';
import type {
  AcademyOverviewDTO,
  CaseRecordDTO,
  ClaimRecordDTO,
  DivisionName,
  ItemAnalysisDTO,
  MatchRecordDTO,
  ProfileDTO,
} from '../types/caseZero.ts';

const INITIAL_ADMIN_EMAIL = (
  process.env['ADMIN_EMAIL'] || 'tejastejas3700@gmail.com'
).toLowerCase();

export const ACHIEVEMENT_CATALOG: {
  code: string;
  title: string;
  description: string;
  xpReward: number;
}[] = [
  {
    code: 'FIRST_CASE',
    title: 'First Case',
    description: 'File your first verified lost or found case report in CASE ZERO.',
    xpReward: 75,
  },
  {
    code: 'EVIDENCE_SPECIALIST',
    title: 'Evidence Specialist',
    description: 'Attach high-clarity visual evidence and add investigation notes to the Evidence Wall.',
    xpReward: 100,
  },
  {
    code: 'MYSTERY_SOLVER',
    title: 'Mystery Solver',
    description: 'Help verify a cross-case match through the Ownership Verification Chamber.',
    xpReward: 150,
  },
  {
    code: 'RECOVERY_HERO',
    title: 'Recovery Hero',
    description: 'Complete a confirmed recovery uniting a missing belonging with its owner.',
    xpReward: 250,
  },
  {
    code: 'CAMPUS_GUARDIAN',
    title: 'Campus Guardian',
    description: 'Submit at least 2 found-item reports to safeguard campus belongings.',
    xpReward: 200,
  },
  {
    code: 'MASTER_INVESTIGATOR',
    title: 'Master Investigator',
    description: 'Reach 1,400 XP and earn the Level 05 Master Detective rank.',
    xpReward: 300,
  },
];

let seedPromise: Promise<void> | null = null;

export function formatProfileDTO(row: typeof profiles.$inferSelect): ProfileDTO {
  const rank = calculateRankFromXp(row.xp);
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    role: row.role === 'admin' ? 'admin' : 'investigator',
    xp: row.xp,
    rankLevel: rank.level,
    rankTitle: rank.title,
    nextRankXp: rank.nextRankXp,
    progressPercent: rank.progressPercent,
  };
}

export async function getOrCreateProfile(
  uid: string,
  email: string,
  displayName?: string,
  avatarUrl?: string | null,
): Promise<typeof profiles.$inferSelect> {
  try {
    const cleanEmail = email.toLowerCase();
    const shouldBeAdmin = cleanEmail === INITIAL_ADMIN_EMAIL;
    const fallbackName = displayName?.trim() || cleanEmail.split('@')[0] || 'Investigator';

    const existing = await db.select().from(profiles).where(eq(profiles.uid, uid)).limit(1);
    if (existing[0]) {
      const nextRole = shouldBeAdmin ? 'admin' : existing[0].role;
      const updated = await db
        .update(profiles)
        .set({
          email: cleanEmail,
          displayName: displayName?.trim() || existing[0].displayName,
          avatarUrl: avatarUrl ?? existing[0].avatarUrl,
          role: nextRole,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, existing[0].id))
        .returning();
      return updated[0];
    }

    const inserted = await db
      .insert(profiles)
      .values({
        uid,
        email: cleanEmail,
        displayName: fallbackName,
        avatarUrl: avatarUrl ?? null,
        role: shouldBeAdmin ? 'admin' : 'investigator',
        xp: 50,
        rankLevel: 1,
        rankTitle: 'ROOKIE',
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: {
          email: cleanEmail,
          displayName: fallbackName,
          updatedAt: new Date(),
        },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database profile upsert failed:', error);
    throw new Error('Failed to synchronize investigator profile.', { cause: error });
  }
}

export async function awardXpOnce(
  userId: number,
  actionKey: string,
  reason: string,
  points: number,
): Promise<boolean> {
  try {
    const inserted = await db
      .insert(userXp)
      .values({ userId, actionKey, reason, points })
      .onConflictDoNothing({ target: [userXp.userId, userXp.actionKey] })
      .returning();

    if (!inserted.length) {
      return false;
    }

    const [profile] = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
    if (profile) {
      const nextXp = profile.xp + points;
      const rank = calculateRankFromXp(nextXp);
      await db
        .update(profiles)
        .set({
          xp: nextXp,
          rankLevel: rank.level,
          rankTitle: rank.title,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, userId));

      if (nextXp >= 1400) {
        await unlockAchievementOnce(userId, 'MASTER_INVESTIGATOR');
      }
    }
    return true;
  } catch (error) {
    console.error('Failed to award XP:', error);
    throw new Error('Failed to record investigator XP.', { cause: error });
  }
}

export async function unlockAchievementOnce(userId: number, code: string): Promise<boolean> {
  const def = ACHIEVEMENT_CATALOG.find((a) => a.code === code);
  if (!def) return false;
  try {
    const inserted = await db
      .insert(achievements)
      .values({
        userId,
        code: def.code,
        title: def.title,
        description: def.description,
      })
      .onConflictDoNothing({ target: [achievements.userId, achievements.code] })
      .returning();

    if (inserted.length > 0) {
      await db.insert(notifications).values({
        userId,
        type: 'ACHIEVEMENT',
        title: `Achievement Unlocked: ${def.title}`,
        message: `${def.description} (+${def.xpReward} XP)`,
        relatedCaseCode: null,
      });
      await awardXpOnce(userId, `achievement:${def.code}`, `Achievement: ${def.title}`, def.xpReward);
      return true;
    }
    return false;
  } catch (error) {
    console.error('Failed to unlock achievement:', error);
    return false;
  }
}

export async function logAgentActivity(params: {
  division: DivisionName;
  action: string;
  caseCode?: string | null;
  status: 'COMPLETED' | 'FAILED' | 'RUNNING';
  durationMs: number;
  details: string;
}) {
  try {
    const [row] = await db
      .insert(agentActivity)
      .values({
        division: params.division,
        action: params.action,
        caseCode: params.caseCode ?? null,
        status: params.status,
        durationMs: params.durationMs,
        details: params.details,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Failed to log agent activity:', error);
    return null;
  }
}

export async function createNotification(params: {
  userId: number;
  type: string;
  title: string;
  message: string;
  relatedCaseCode?: string | null;
}) {
  try {
    const [row] = await db
      .insert(notifications)
      .values({
        userId: params.userId,
        type: params.type,
        title: params.title,
        message: params.message,
        relatedCaseCode: params.relatedCaseCode ?? null,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Failed to create notification:', error);
    return null;
  }
}

export async function nextCaseCode(): Promise<string> {
  const [lostCount] = await db.select({ count: sql<number>`count(*)::int` }).from(lostItems);
  const [foundCount] = await db.select({ count: sql<number>`count(*)::int` }).from(foundItems);
  const total = (lostCount?.count ?? 0) + (foundCount?.count ?? 0) + 1;
  // Ensure uniqueness even if rows were deleted
  let candidateSeq = total;
  for (let i = 0; i < 20; i++) {
    const code = formatCaseCode(candidateSeq);
    const [inLost] = await db
      .select({ id: lostItems.id })
      .from(lostItems)
      .where(eq(lostItems.caseCode, code))
      .limit(1);
    const [inFound] = await db
      .select({ id: foundItems.id })
      .from(foundItems)
      .where(eq(foundItems.caseCode, code))
      .limit(1);
    if (!inLost && !inFound) return code;
    candidateSeq++;
  }
  return formatCaseCode(Date.now() % 99999);
}

export async function ensureDemoSeedData(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runDemoSeed().catch((err) => {
      seedPromise = null;
      console.error('Demo seed initialization error:', err);
    });
  }
  return seedPromise;
}

async function runDemoSeed(): Promise<void> {
  const existingLost = await db.select({ id: lostItems.id }).from(lostItems).limit(1);
  if (existingLost.length > 0) return;

  // Create explicitly-labelled demo investigator profiles
  const demoUsers = [
    {
      uid: 'demo-investigator-elena',
      email: 'elena.vance@campus-demo.edu',
      displayName: 'Elena Vance (Demo)',
      role: 'investigator',
      xp: 920,
      rankLevel: 4,
      rankTitle: 'SPECIAL DETECTIVE',
    },
    {
      uid: 'demo-investigator-marcus',
      email: 'marcus.chen@campus-demo.edu',
      displayName: 'Marcus Chen (Demo)',
      role: 'investigator',
      xp: 560,
      rankLevel: 3,
      rankTitle: 'INVESTIGATOR',
    },
    {
      uid: 'demo-investigator-priya',
      email: 'priya.nair@campus-demo.edu',
      displayName: 'Priya Nair (Demo)',
      role: 'investigator',
      xp: 1480,
      rankLevel: 5,
      rankTitle: 'MASTER DETECTIVE',
    },
  ];

  const insertedProfiles: (typeof profiles.$inferSelect)[] = [];
  for (const u of demoUsers) {
    const [p] = await db
      .insert(profiles)
      .values(u)
      .onConflictDoUpdate({
        target: profiles.uid,
        set: { displayName: u.displayName },
      })
      .returning();
    insertedProfiles.push(p);
  }

  const [elena, marcus, priya] = insertedProfiles;

  // Seed Lost Items (explicitly labelled isDemo: true)
  const [lostWatch] = await db
    .insert(lostItems)
    .values({
      caseCode: 'CZ-2026-0001',
      reporterId: elena.id,
      itemName: 'Brushed Steel Minimalist Watch',
      category: 'Watches & Jewellery',
      description:
        'Silver stainless steel wristwatch with a deep midnight blue dial and three-link metal bracelet. Last seen near the Main Auditorium east lobby seating after the robotics seminar.',
      color: 'Silver / Midnight Blue',
      lastSeenDate: '2026-12-08',
      approximateTime: '17:30',
      generalLocation: 'Main Auditorium & Plaza',
      latitude: 1.2984,
      longitude: 103.7731,
      photoUrl: '/src/assets/images/evidence_silver_watch_1796892381738.jpg',
      privateCharacteristics:
        'Engraved initials "E.V. 2024" on the rear caseback; faint diagonal scratch near the 7 o-clock bezel lug; clasp is slightly loose on the second micro-adjust hole.',
      estimatedValue: 'HIGH_VALUE',
      status: 'MATCH_FOUND',
      boardX: 60,
      boardY: 50,
      isDemo: true,
    })
    .returning();

  const [lostEarbuds] = await db
    .insert(lostItems)
    .values({
      caseCode: 'CZ-2026-0002',
      reporterId: marcus.id,
      itemName: 'Matte White Wireless Earbuds',
      category: 'Electronics & Audio',
      description:
        'Compact matte white wireless earbuds in a pebble charging case with dark charcoal interior wells. Left at a quiet study desk on Level 3 of the Central Campus Library.',
      color: 'Matte White',
      lastSeenDate: '2026-12-09',
      approximateTime: '14:15',
      generalLocation: 'Central Campus Library',
      latitude: 1.2966,
      longitude: 103.7764,
      photoUrl: '/src/assets/images/evidence_earbuds_case_1796892380436.jpg',
      privateCharacteristics:
        'Bluetooth device broadcasts as "Marcus-Lab-Pods"; tiny scuff on upper right lid lip; left earbud uses medium ear tip while right uses small.',
      estimatedValue: 'STANDARD',
      status: 'VERIFICATION',
      boardX: 60,
      boardY: 310,
      isDemo: true,
    })
    .returning();

  const [lostNotebook] = await db
    .insert(lostItems)
    .values({
      caseCode: 'CZ-2026-0003',
      reporterId: priya.id,
      itemName: 'Charcoal Leather Field Sketchbook & Brass Pen',
      category: 'Notebooks & Academic',
      description:
        'Weathered dark grey pebbled-leather pocket sketchbook bound with a black elastic strap and a weighted matte brass fountain pen clipped to the side.',
      color: 'Charcoal / Brass',
      lastSeenDate: '2026-12-07',
      approximateTime: '19:00',
      generalLocation: 'Design Studio Courtyard',
      latitude: 1.2974,
      longitude: 103.7704,
      photoUrl: '/src/assets/images/evidence_leather_notebook_1796892384341.jpg',
      privateCharacteristics:
        'Inside back pocket holds a faded Kyoto museum ticket stub; first three pages contain isometric turbine sketches signed "P.N." in teal ink.',
      estimatedValue: 'STANDARD',
      status: 'UNDER_INVESTIGATION',
      boardX: 60,
      boardY: 570,
      isDemo: true,
    })
    .returning();

  const [lostLens] = await db
    .insert(lostItems)
    .values({
      caseCode: 'CZ-2026-0004',
      reporterId: elena.id,
      itemName: '35mm Anodized Prime Camera Lens',
      category: 'Photography & Optics',
      description:
        'Compact manual-focus black metal 35mm prime camera lens with engraved white aperture markings, carried inside a dark grey woven drawstring pouch.',
      color: 'Anodized Black',
      lastSeenDate: '2026-12-06',
      approximateTime: '16:40',
      generalLocation: 'Science & Optics Pavilion',
      latitude: 1.2969,
      longitude: 103.7801,
      photoUrl: '/src/assets/images/evidence_camera_lens_1796892385087.jpg',
      privateCharacteristics:
        'Rear mount serial ends in 71458; UV filter ring has a small anodized ding at the 28-degree mark.',
      estimatedValue: 'HIGH_VALUE',
      status: 'RESOLVED',
      boardX: 780,
      boardY: 570,
      isDemo: true,
    })
    .returning();

  // Seed Found Items
  const [foundWatch] = await db
    .insert(foundItems)
    .values({
      caseCode: 'CZ-2026-0005',
      reporterId: priya.id,
      itemName: 'Stainless Steel Wristwatch (Blue Face)',
      category: 'Watches & Jewellery',
      description:
        'Found a silver metal wristwatch with a dark navy blue dial and visible scuff along the lower-left bezel edge, tucked between auditorium foyer bench cushions.',
      color: 'Silver / Blue',
      foundDate: '2026-12-08',
      foundLocation: 'Main Auditorium & Plaza',
      latitude: 1.2986,
      longitude: 103.7734,
      photoUrl: '/src/assets/images/evidence_silver_watch_1796892381738.jpg',
      custodyInfo: 'Logged at Campus Security Locker B-14 (Main Auditorium Desk).',
      status: 'MATCH_FOUND',
      boardX: 430,
      boardY: 50,
      isDemo: true,
    })
    .returning();

  const [foundEarbuds] = await db
    .insert(foundItems)
    .values({
      caseCode: 'CZ-2026-0006',
      reporterId: elena.id,
      itemName: 'White Wireless Earbuds in Charging Case',
      category: 'Electronics & Audio',
      description:
        'Matte off-white wireless earbuds found inside an open charging case on a slate study carrel in the Central Library third floor wing.',
      color: 'White',
      foundDate: '2026-12-09',
      foundLocation: 'Central Campus Library',
      latitude: 1.2967,
      longitude: 103.7762,
      photoUrl: '/src/assets/images/evidence_earbuds_case_1796892380436.jpg',
      custodyInfo: 'Held at Library Circulation Desk Safe #3.',
      status: 'VERIFICATION',
      boardX: 430,
      boardY: 310,
      isDemo: true,
    })
    .returning();

  const [foundBottle] = await db
    .insert(foundItems)
    .values({
      caseCode: 'CZ-2026-0007',
      reporterId: marcus.id,
      itemName: 'Matte Graphite Insulated Steel Flask',
      category: 'Personal Belongings',
      description:
        'Dark charcoal vacuum-insulated water bottle with brushed stainless screw cap and geometric hexagon sticker residue near the base. Found on an engineering lab bench.',
      color: 'Graphite / Silver',
      foundDate: '2026-12-09',
      foundLocation: 'Engineering Innovation Wing',
      latitude: 1.2995,
      longitude: 103.7712,
      photoUrl: '/src/assets/images/evidence_titanium_bottle_1796892383001.jpg',
      custodyInfo: 'Stored at Engineering Wing Reception Cabinet.',
      status: 'UNDER_INVESTIGATION',
      boardX: 780,
      boardY: 50,
      isDemo: true,
    })
    .returning();

  const [foundLens] = await db
    .insert(foundItems)
    .values({
      caseCode: 'CZ-2026-0008',
      reporterId: priya.id,
      itemName: 'Manual 35mm Black Prime Lens & Grey Pouch',
      category: 'Photography & Optics',
      description:
        'Black anodized 35mm prime camera lens paired with a textured grey woven drawstring bag, recovered from the Optics Pavilion terrace bench.',
      color: 'Black / Grey',
      foundDate: '2026-12-06',
      foundLocation: 'Science & Optics Pavilion',
      latitude: 1.2971,
      longitude: 103.7803,
      photoUrl: '/src/assets/images/evidence_camera_lens_1796892385087.jpg',
      custodyInfo: 'Returned to verified owner via Security Desk handover.',
      status: 'RESOLVED',
      boardX: 780,
      boardY: 310,
      isDemo: true,
    })
    .returning();

  // Seed SPECTRA Item Analyses
  await db.insert(itemAnalyses).values([
    {
      reportType: 'lost',
      reportId: lostWatch.id,
      caseCode: lostWatch.caseCode,
      detectedObject: 'Minimalist Stainless Steel Analog Wristwatch',
      dominantColors: ['Brushed Silver', 'Midnight Navy'],
      shape: 'Circular bezel with three-link metallic band',
      extractedCategory: 'Watches & Jewellery',
      distinguishingMarks: ['Diagonal abrasion near 7 o-clock lug', 'Baton hour indices without numerals'],
      qualityAssessment: 'CLEAR',
      qualityNotes: 'High-contrast macro framing with crisp bezel reflection.',
      embeddingMethod: 'SPECTRA Visual Attribute Profile (Demo Seed)',
      summary: 'Brushed stainless wristwatch with sunburst midnight-blue dial and visible bezel scratch.',
    },
    {
      reportType: 'found',
      reportId: foundWatch.id,
      caseCode: foundWatch.caseCode,
      detectedObject: 'Brushed Steel Wristwatch with Dark Blue Dial',
      dominantColors: ['Silver', 'Deep Navy'],
      shape: 'Round stainless case with linked bracelet',
      extractedCategory: 'Watches & Jewellery',
      distinguishingMarks: ['Lower-left bezel scuff mark', 'Unbranded minimalist baton dial'],
      qualityAssessment: 'CLEAR',
      qualityNotes: 'Clear lighting suitable for forensic bezel wear comparison.',
      embeddingMethod: 'SPECTRA Visual Attribute Profile (Demo Seed)',
      summary: 'Recovered steel wristwatch displaying matching dial geometry and lower-left bezel scuff.',
    },
    {
      reportType: 'lost',
      reportId: lostEarbuds.id,
      caseCode: lostEarbuds.caseCode,
      detectedObject: 'In-Ear Wireless Earbuds & Charging Cradle',
      dominantColors: ['Matte White', 'Charcoal Black'],
      shape: 'Rounded pebble flip-lid charging case',
      extractedCategory: 'Electronics & Audio',
      distinguishingMarks: ['Light diagonal scuffs on lower-right exterior shell', 'Dual L/R matte interior wells'],
      qualityAssessment: 'CLEAR',
      qualityNotes: 'Open-lid orientation exposes acoustic grilles and shell marks.',
      embeddingMethod: 'SPECTRA Visual Attribute Profile (Demo Seed)',
      summary: 'Matte white wireless earbuds inside contrasting dark-interior flip charging case.',
    },
    {
      reportType: 'found',
      reportId: foundEarbuds.id,
      caseCode: foundEarbuds.caseCode,
      detectedObject: 'Wireless Earbuds in Open White Case',
      dominantColors: ['Off-White', 'Dark Charcoal'],
      shape: 'Compact oval clamshell charging cradle',
      extractedCategory: 'Electronics & Audio',
      distinguishingMarks: ['Fine exterior scuff near front LED', 'Dual acoustic vent grilles'],
      qualityAssessment: 'CLEAR',
      qualityNotes: 'Clean documentary shot with strong surface detail.',
      embeddingMethod: 'SPECTRA Visual Attribute Profile (Demo Seed)',
      summary: 'Found white clamshell earbuds case with matching dark interior cavity and scuff profile.',
    },
    {
      reportType: 'lost',
      reportId: lostNotebook.id,
      caseCode: lostNotebook.caseCode,
      detectedObject: 'Pebbled Leather Pocket Notebook & Brass Pen',
      dominantColors: ['Charcoal Black', 'Aged Brass'],
      shape: 'Rectangular pocket folio with hexagonal pen barrel',
      extractedCategory: 'Notebooks & Academic',
      distinguishingMarks: ['Frayed knot on elastic closure band', 'Faceted brass pocket fountain pen'],
      qualityAssessment: 'CLEAR',
      qualityNotes: 'Natural window light highlights leather grain and band wear.',
      embeddingMethod: 'SPECTRA Visual Attribute Profile (Demo Seed)',
      summary: 'Well-worn pebbled leather notebook paired with hexagonal brass pocket pen.',
    },
    {
      reportType: 'found',
      reportId: foundBottle.id,
      caseCode: foundBottle.caseCode,
      detectedObject: 'Insulated Cylindrical Stainless Water Flask',
      dominantColors: ['Matte Graphite', 'Brushed Steel'],
      shape: 'Cylindrical bottle with metallic screw cap',
      extractedCategory: 'Personal Belongings',
      distinguishingMarks: ['Hexagonal molecular sticker outline near base', 'Scuffed powder-coat lower rim'],
      qualityAssessment: 'CLEAR',
      qualityNotes: 'Full vertical profile clearly shows sticker residue geometry.',
      embeddingMethod: 'SPECTRA Visual Attribute Profile (Demo Seed)',
      summary: 'Graphite insulated bottle with distinctive hexagonal adhesive mark near base.',
    },
  ]);

  // Seed NEXUS Matches
  const [matchWatch] = await db
    .insert(matches)
    .values({
      lostItemId: lostWatch.id,
      foundItemId: foundWatch.id,
      overallScore: 94,
      visualScore: 95,
      textScore: 92,
      locationScore: 96,
      timeScore: 96,
      similarityMethod: 'Structured Visual Attribute & Spatial-Temporal Cross-Analysis (Demo Seed)',
      explanation:
        'Both dossiers document an unbranded brushed stainless steel wristwatch with a midnight-navy baton dial and matching lower-left bezel wear, reported and recovered within 35 meters at Main Auditorium & Plaza on the same day.',
      matchingFactors: [
        'Identical category & brushed steel / navy dial colorway',
        'Matching bezel scuff signature on lower-left quadrant',
        'Same-day spatial overlap at Main Auditorium & Plaza',
      ],
      status: 'POTENTIAL',
    })
    .returning();

  const [matchEarbuds] = await db
    .insert(matches)
    .values({
      lostItemId: lostEarbuds.id,
      foundItemId: foundEarbuds.id,
      overallScore: 91,
      visualScore: 93,
      textScore: 88,
      locationScore: 95,
      timeScore: 96,
      similarityMethod: 'Structured Visual Attribute & Spatial-Temporal Cross-Analysis (Demo Seed)',
      explanation:
        'Matte white flip-case wireless earbuds with contrasting dark interior cavity and exterior shell wear recovered on Level 3 of Central Campus Library hours after the loss report.',
      matchingFactors: [
        'Matte white clamshell geometry with charcoal interior wells',
        'Reported & recovered on same date inside Central Campus Library',
        'High visual & textual attribute alignment',
      ],
      status: 'UNDER_VERIFICATION',
    })
    .returning();

  const [matchLens] = await db
    .insert(matches)
    .values({
      lostItemId: lostLens.id,
      foundItemId: foundLens.id,
      overallScore: 97,
      visualScore: 98,
      textScore: 95,
      locationScore: 97,
      timeScore: 98,
      similarityMethod: 'Structured Visual Attribute & Spatial-Temporal Cross-Analysis (Demo Seed)',
      explanation:
        'Exact optical match for 35mm anodized prime lens and woven charcoal pouch at Science & Optics Pavilion; ownership verified via serial number match.',
      matchingFactors: [
        '35mm manual prime lens + grey woven drawstring pouch',
        'Exact pavilion spatial-temporal match',
        'Verified private serial ending matched by SENTINEL',
      ],
      status: 'CONFIRMED',
    })
    .returning();

  // Seed one active claim under verification (Earbuds) + one recovered claim (Lens)
  const [earbudsClaim] = await db
    .insert(claims)
    .values({
      matchId: matchEarbuds.id,
      lostItemId: lostEarbuds.id,
      foundItemId: foundEarbuds.id,
      claimantId: marcus.id,
      status: 'ESCALATED',
      sentinelConfidence: 87,
      sentinelSummary:
        'Claimant accurately described Bluetooth pairing name and mismatched ear-tip sizes. Escalated for standard custodian sign-off prior to release.',
      isSuspicious: false,
      suspiciousReasons: [],
      requiresAdminApproval: true,
    })
    .returning();

  await db.insert(verificationQuestions).values([
    {
      claimId: earbudsClaim.id,
      questionText: 'What custom Bluetooth pairing name appears when this charging case opens near a phone?',
      expectedCriterion: 'Must reference Marcus-Lab-Pods or close variant.',
      claimantAnswer: 'It pairs as "Marcus-Lab-Pods".',
      aiMatchAssessment: 'CONSISTENT — Exact pairing broadcast name verified.',
    },
    {
      claimId: earbudsClaim.id,
      questionText: 'Are there any non-standard physical details about the silicone ear tips or lid casing?',
      expectedCriterion: 'Mismatched ear tip sizes (medium left, small right) and scuff on lid lip.',
      claimantAnswer: 'Left bud has a medium silicone tip, right bud has a small tip, plus a lid scuff.',
      aiMatchAssessment: 'CONSISTENT — Private physical detail confirmed.',
    },
  ]);

  const [lensClaim] = await db
    .insert(claims)
    .values({
      matchId: matchLens.id,
      lostItemId: lostLens.id,
      foundItemId: foundLens.id,
      claimantId: elena.id,
      status: 'RECOVERED',
      sentinelConfidence: 96,
      sentinelSummary:
        'Serial number digits and anodized filter-ring dent matched private filing without inconsistency.',
      isSuspicious: false,
      suspiciousReasons: [],
      requiresAdminApproval: true,
      adminNotes: 'Verified campus ID and optical serial ending 71458 at Security Desk.',
    })
    .returning();

  const lensTimeline: RecoveryTimelineEntry[] = [
    { label: 'Lost report CZ-2026-0004 logged by investigator', timestamp: '2026-12-06 16:45', division: 'ORION' },
    { label: 'SPECTRA extracted optical & pouch signature', timestamp: '2026-12-06 16:46', division: 'SPECTRA' },
    { label: 'NEXUS detected 97% confidence match with CZ-2026-0008', timestamp: '2026-12-06 17:12', division: 'NEXUS' },
    { label: 'SENTINEL verified private serial number & escalated for sign-off', timestamp: '2026-12-06 17:38', division: 'SENTINEL' },
    { label: 'PULSE confirmed secure handover at Campus Security Desk', timestamp: '2026-12-06 18:20', division: 'PULSE' },
  ];

  await db.insert(recoveryRecords).values({
    claimId: lensClaim.id,
    lostCaseCode: lostLens.caseCode,
    foundCaseCode: foundLens.caseCode,
    handoverMethod: 'Campus Security Desk — Optics Pavilion',
    thankYouMessage: 'Thank you so much for securing the lens before the evening rain started!',
    timeline: lensTimeline,
  });

  // Seed Evidence Notes
  await db.insert(evidenceNotes).values([
    {
      caseCode: lostWatch.caseCode,
      authorId: elena.id,
      noteText: 'Checked auditorium row G; custodian confirmed security swept east foyer benches at 18:10.',
    },
    {
      caseCode: lostEarbuds.caseCode,
      authorId: marcus.id,
      noteText: 'Desk lamp outlet #14 on Library Level 3 North Wing.',
    },
  ]);

  // Seed Agent Activity
  await db.insert(agentActivity).values([
    {
      division: 'SPECTRA',
      action: 'Visual Forensic Extraction',
      caseCode: 'CZ-2026-0001',
      status: 'COMPLETED',
      durationMs: 1140,
      details: 'Classified brushed stainless wristwatch (midnight navy dial, bezel lug wear). Quality: CLEAR.',
    },
    {
      division: 'NEXUS',
      action: 'Cross-Case Similarity Matrix',
      caseCode: 'CZ-2026-0005',
      status: 'COMPLETED',
      durationMs: 860,
      details: 'Linked CZ-2026-0001 <-> CZ-2026-0005 at 94% confidence across visual, spatial, and temporal factors.',
    },
    {
      division: 'SENTINEL',
      action: 'Private Ownership Evaluation',
      caseCode: 'CZ-2026-0002',
      status: 'COMPLETED',
      durationMs: 1320,
      details: 'Evaluated 2 private ownership responses (87% confidence). Routed to Administrator Intelligence Centre.',
    },
    {
      division: 'PULSE',
      action: 'Recovery Handover Sealed',
      caseCode: 'CZ-2026-0004',
      status: 'COMPLETED',
      durationMs: 420,
      details: 'Transitioned CZ-2026-0004 and CZ-2026-0008 to RESOLVED and credited Recovery Hero progression.',
    },
    {
      division: 'ORION',
      action: 'Multi-Division Case Sweep',
      caseCode: 'CZ-2026-0007',
      status: 'COMPLETED',
      durationMs: 780,
      details: 'Indexed graphite insulated flask in active watch queue; awaiting matching lost report.',
    },
  ]);

  // Seed demo XP & achievements
  await db.insert(userXp).values([
    { userId: priya.id, actionKey: 'demo:found-watch', reason: 'Filed Found Case CZ-2026-0005', points: 120 },
    { userId: elena.id, actionKey: 'demo:recovery-lens', reason: 'Verified Recovery CZ-2026-0004', points: 250 },
    { userId: marcus.id, actionKey: 'demo:found-flask', reason: 'Filed Found Case CZ-2026-0007', points: 120 },
  ]);

  await db.insert(achievements).values([
    { userId: priya.id, code: 'CAMPUS_GUARDIAN', title: 'Campus Guardian', description: 'Submit at least 2 found-item reports to safeguard campus belongings.' },
    { userId: elena.id, code: 'RECOVERY_HERO', title: 'Recovery Hero', description: 'Complete a confirmed recovery uniting a missing belonging with its owner.' },
    { userId: marcus.id, code: 'FIRST_CASE', title: 'First Case', description: 'File your first verified lost or found case report in CASE ZERO.' },
  ]);

  // Suppress unused variable warnings
  void matchWatch;
}

export async function getAllCases(viewerProfile: typeof profiles.$inferSelect | null): Promise<CaseRecordDTO[]> {
  await ensureDemoSeedData();

  const [allLost, allFound, allAnalyses, allProfiles, allNotes] = await Promise.all([
    db.select().from(lostItems).orderBy(desc(lostItems.createdAt)),
    db.select().from(foundItems).orderBy(desc(foundItems.createdAt)),
    db.select().from(itemAnalyses),
    db.select().from(profiles),
    db.select().from(evidenceNotes).orderBy(desc(evidenceNotes.createdAt)),
  ]);

  const profileMap = new Map(allProfiles.map((p) => [p.id, p]));
  const analysisMap = new Map<string, ItemAnalysisDTO>(
    allAnalyses.map((a) => [
      a.caseCode,
      {
        id: a.id,
        caseCode: a.caseCode,
        detectedObject: a.detectedObject,
        dominantColors: a.dominantColors ?? [],
        shape: a.shape,
        extractedCategory: a.extractedCategory,
        distinguishingMarks: a.distinguishingMarks ?? [],
        qualityAssessment: (a.qualityAssessment as 'CLEAR' | 'MODERATE' | 'UNCLEAR') || 'CLEAR',
        qualityNotes: a.qualityNotes,
        embeddingMethod: a.embeddingMethod,
        hasVisualEmbedding: Array.isArray(a.embeddingVector) && a.embeddingVector.length > 0,
        summary: a.summary,
        createdAt: a.createdAt.toISOString(),
      },
    ]),
  );

  const notesByCase = new Map<string, { id: number; caseCode: string; authorName: string; noteText: string; createdAt: string }[]>();
  for (const n of allNotes) {
    const arr = notesByCase.get(n.caseCode) ?? [];
    arr.push({
      id: n.id,
      caseCode: n.caseCode,
      authorName: profileMap.get(n.authorId)?.displayName ?? 'Investigator',
      noteText: n.noteText,
      createdAt: n.createdAt.toISOString(),
    });
    notesByCase.set(n.caseCode, arr);
  }

  const isAdmin = viewerProfile?.role === 'admin';

  const lostDtos: CaseRecordDTO[] = allLost.map((item) => {
    const { publicLat, publicLng } = obfuscateCoordinates(item.latitude, item.longitude, item.caseCode);
    const isOwner = viewerProfile ? viewerProfile.id === item.reporterId : false;
    return {
      id: item.id,
      caseCode: item.caseCode,
      reportType: 'lost',
      itemName: item.itemName,
      category: item.category,
      description: item.description,
      color: item.color,
      eventDate: item.lastSeenDate,
      approximateTime: item.approximateTime,
      generalLocation: item.generalLocation,
      publicLat,
      publicLng,
      photoUrl: item.photoUrl,
      status: item.status as CaseRecordDTO['status'],
      estimatedValue: item.estimatedValue,
      isOwner,
      isDemo: item.isDemo,
      boardX: item.boardX,
      boardY: item.boardY,
      createdAt: item.createdAt.toISOString(),
      reporterName: profileMap.get(item.reporterId)?.displayName ?? 'Investigator',
      analysis: analysisMap.get(item.caseCode) ?? null,
      notes: notesByCase.get(item.caseCode) ?? [],
    };
  });

  const foundDtos: CaseRecordDTO[] = allFound.map((item) => {
    const { publicLat, publicLng } = obfuscateCoordinates(item.latitude, item.longitude, item.caseCode);
    const isOwner = viewerProfile ? viewerProfile.id === item.reporterId : false;
    return {
      id: item.id,
      caseCode: item.caseCode,
      reportType: 'found',
      itemName: item.itemName,
      category: item.category,
      description: item.description,
      color: item.color,
      eventDate: item.foundDate,
      generalLocation: item.foundLocation,
      publicLat,
      publicLng,
      photoUrl: item.photoUrl,
      status: item.status as CaseRecordDTO['status'],
      // Restrict detailed custody information to authorized workflows (finder or admin)
      custodySummary: isAdmin || isOwner ? item.custodyInfo : 'Secured in verified campus custody (released after SENTINEL verification)',
      isOwner,
      isDemo: item.isDemo,
      boardX: item.boardX,
      boardY: item.boardY,
      createdAt: item.createdAt.toISOString(),
      reporterName: profileMap.get(item.reporterId)?.displayName ?? 'Investigator',
      analysis: analysisMap.get(item.caseCode) ?? null,
      notes: notesByCase.get(item.caseCode) ?? [],
    };
  });

  return [...lostDtos, ...foundDtos].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}

export async function getAllMatches(): Promise<MatchRecordDTO[]> {
  await ensureDemoSeedData();
  const [allMatches, allLost, allFound] = await Promise.all([
    db.select().from(matches).orderBy(desc(matches.overallScore)),
    db.select().from(lostItems),
    db.select().from(foundItems),
  ]);

  const lostMap = new Map(allLost.map((l) => [l.id, l]));
  const foundMap = new Map(allFound.map((f) => [f.id, f]));

  return allMatches
    .map((m) => {
      const lost = lostMap.get(m.lostItemId);
      const found = foundMap.get(m.foundItemId);
      if (!lost || !found) return null;
      return {
        id: m.id,
        lostItemId: m.lostItemId,
        foundItemId: m.foundItemId,
        lostCaseCode: lost.caseCode,
        foundCaseCode: found.caseCode,
        lostItemName: lost.itemName,
        foundItemName: found.itemName,
        lostCategory: lost.category,
        foundCategory: found.category,
        lostPhotoUrl: lost.photoUrl,
        foundPhotoUrl: found.photoUrl,
        lostLocation: lost.generalLocation,
        foundLocation: found.foundLocation,
        overallScore: m.overallScore,
        visualScore: m.visualScore,
        textScore: m.textScore,
        locationScore: m.locationScore,
        timeScore: m.timeScore,
        similarityMethod: m.similarityMethod,
        explanation: m.explanation,
        matchingFactors: m.matchingFactors ?? [],
        status: m.status as MatchRecordDTO['status'],
        createdAt: m.createdAt.toISOString(),
      };
    })
    .filter((row): row is MatchRecordDTO => row !== null);
}

export async function getClaimsForViewer(
  viewer: typeof profiles.$inferSelect,
): Promise<ClaimRecordDTO[]> {
  const isAdmin = viewer.role === 'admin';
  const claimRows = isAdmin
    ? await db.select().from(claims).orderBy(desc(claims.createdAt))
    : await db
        .select()
        .from(claims)
        .where(eq(claims.claimantId, viewer.id))
        .orderBy(desc(claims.createdAt));

  if (!claimRows.length) return [];

  const [allLost, allFound, allProfiles, allQuestions] = await Promise.all([
    db.select().from(lostItems),
    db.select().from(foundItems),
    db.select().from(profiles),
    db.select().from(verificationQuestions),
  ]);

  const lostMap = new Map(allLost.map((l) => [l.id, l]));
  const foundMap = new Map(allFound.map((f) => [f.id, f]));
  const profileMap = new Map(allProfiles.map((p) => [p.id, p]));

  return claimRows.map((c) => {
    const lost = lostMap.get(c.lostItemId);
    const found = foundMap.get(c.foundItemId);
    const claimant = profileMap.get(c.claimantId);
    const qs = allQuestions
      .filter((q) => q.claimId === c.id)
      .map((q) => ({
        id: q.id,
        claimId: q.claimId,
        questionText: q.questionText,
        // Never expose private claimant answers to finders; only claimant or admin can see them
        claimantAnswer: isAdmin || c.claimantId === viewer.id ? q.claimantAnswer : null,
        aiMatchAssessment: isAdmin ? q.aiMatchAssessment : null,
      }));

    return {
      id: c.id,
      matchId: c.matchId,
      lostItemId: c.lostItemId,
      foundItemId: c.foundItemId,
      lostCaseCode: lost?.caseCode ?? 'UNKNOWN',
      foundCaseCode: found?.caseCode ?? 'UNKNOWN',
      itemName: lost?.itemName ?? found?.itemName ?? 'Unknown Item',
      category: lost?.category ?? found?.category ?? 'Personal Belongings',
      estimatedValue: lost?.estimatedValue ?? 'STANDARD',
      claimantName: claimant?.displayName ?? 'Investigator',
      claimantEmail: isAdmin ? claimant?.email : undefined,
      status: c.status as ClaimRecordDTO['status'],
      sentinelConfidence: c.sentinelConfidence,
      sentinelSummary: c.sentinelSummary,
      isSuspicious: c.isSuspicious,
      suspiciousReasons: c.suspiciousReasons ?? [],
      requiresAdminApproval: c.requiresAdminApproval,
      adminNotes: c.adminNotes,
      questions: qs,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  });
}

export async function getAcademyOverview(
  viewer: typeof profiles.$inferSelect | null,
): Promise<AcademyOverviewDTO> {
  await ensureDemoSeedData();
  const allProfiles = await db.select().from(profiles).orderBy(desc(profiles.xp)).limit(15);
  const allRecoveries = await db.select().from(recoveryRecords);
  const allClaims = await db.select().from(claims);

  const solvedByUserId = new Map<number, number>();
  for (const r of allRecoveries) {
    const cl = allClaims.find((c) => c.id === r.claimId);
    if (cl) {
      solvedByUserId.set(cl.claimantId, (solvedByUserId.get(cl.claimantId) ?? 0) + 1);
    }
  }

  let unlockedSet = new Map<string, string>();
  let recentXpRows: { id: number; reason: string; points: number; createdAt: string }[] = [];
  let userLostCount = 0;
  let userFoundCount = 0;
  let userNoteCount = 0;
  let userClaimCount = 0;

  if (viewer) {
    const [achRows, xpRows, uLost, uFound, uNotes, uClaims] = await Promise.all([
      db.select().from(achievements).where(eq(achievements.userId, viewer.id)),
      db
        .select()
        .from(userXp)
        .where(eq(userXp.userId, viewer.id))
        .orderBy(desc(userXp.createdAt))
        .limit(12),
      db.select({ id: lostItems.id }).from(lostItems).where(eq(lostItems.reporterId, viewer.id)),
      db.select({ id: foundItems.id }).from(foundItems).where(eq(foundItems.reporterId, viewer.id)),
      db.select({ id: evidenceNotes.id }).from(evidenceNotes).where(eq(evidenceNotes.authorId, viewer.id)),
      db.select({ id: claims.id }).from(claims).where(eq(claims.claimantId, viewer.id)),
    ]);

    unlockedSet = new Map(achRows.map((a) => [a.code, a.unlockedAt.toISOString()]));
    recentXpRows = xpRows.map((x) => ({
      id: x.id,
      reason: x.reason,
      points: x.points,
      createdAt: x.createdAt.toISOString(),
    }));
    userLostCount = uLost.length;
    userFoundCount = uFound.length;
    userNoteCount = uNotes.length;
    userClaimCount = uClaims.length;
  }

  const missions = [
    {
      id: 'daily-evidence-log',
      period: 'DAILY' as const,
      title: 'Log Verified Evidence',
      description: 'Submit a lost or found case report with clear item details.',
      progress: Math.min(1, userLostCount + userFoundCount),
      target: 1,
      xpReward: 80,
      completed: userLostCount + userFoundCount >= 1,
    },
    {
      id: 'daily-wall-note',
      period: 'DAILY' as const,
      title: 'Annotate the Evidence Wall',
      description: 'Add a factual clue note to any open case dossier.',
      progress: Math.min(1, userNoteCount),
      target: 1,
      xpReward: 45,
      completed: userNoteCount >= 1,
    },
    {
      id: 'weekly-guardian',
      period: 'WEEKLY' as const,
      title: 'Campus Guardian Sweep',
      description: 'Report 2 found belongings so ORION can reunite them with owners.',
      progress: Math.min(2, userFoundCount),
      target: 2,
      xpReward: 200,
      completed: userFoundCount >= 2,
    },
    {
      id: 'weekly-verification',
      period: 'WEEKLY' as const,
      title: 'Chamber Clearance',
      description: 'Initiate or complete an ownership verification workflow.',
      progress: Math.min(1, userClaimCount),
      target: 1,
      xpReward: 150,
      completed: userClaimCount >= 1,
    },
  ];

  const { RANK_TIERS } = await import('../utils/investigation.ts');

  return {
    profile: viewer ? formatProfileDTO(viewer) : null,
    ranks: RANK_TIERS,
    achievements: ACHIEVEMENT_CATALOG.map((a) => ({
      code: a.code,
      title: a.title,
      description: a.description,
      xpReward: a.xpReward,
      unlocked: unlockedSet.has(a.code),
      unlockedAt: unlockedSet.get(a.code) ?? null,
    })),
    missions,
    leaderboard: allProfiles.map((p) => {
      const r = calculateRankFromXp(p.xp);
      return {
        id: p.id,
        displayName: p.displayName,
        rankLevel: r.level,
        rankTitle: r.title,
        xp: p.xp,
        casesSolved: solvedByUserId.get(p.id) ?? 0,
      };
    }),
    recentXp: recentXpRows,
  };
}

export async function saveUploadedAsset(params: {
  id: string;
  mimeType: string;
  dataBase64: string;
  sizeBytes: number;
  uploaderUid: string;
}) {
  await db.insert(uploadedAssets).values(params);
  return `/api/assets/${params.id}`;
}

export async function getUploadedAssetById(id: string) {
  const [row] = await db.select().from(uploadedAssets).where(eq(uploadedAssets.id, id)).limit(1);
  return row ?? null;
}

export async function markNotificationRead(userId: number, notificationId: number) {
  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)));
}
