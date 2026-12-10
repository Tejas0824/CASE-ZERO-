import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable('profiles', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  role: text('role').notNull().default('investigator'), // 'investigator' | 'admin'
  xp: integer('xp').notNull().default(0),
  rankLevel: integer('rank_level').notNull().default(1),
  rankTitle: text('rank_title').notNull().default('ROOKIE'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const lostItems = pgTable('lost_items', {
  id: serial('id').primaryKey(),
  caseCode: text('case_code').notNull().unique(),
  reporterId: integer('reporter_id')
    .references(() => profiles.id)
    .notNull(),
  itemName: text('item_name').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  color: text('color').notNull(),
  lastSeenDate: text('last_seen_date').notNull(),
  approximateTime: text('approximate_time').notNull(),
  generalLocation: text('general_location').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  photoUrl: text('photo_url'),
  privateCharacteristics: text('private_characteristics').notNull(),
  estimatedValue: text('estimated_value').notNull().default('STANDARD'), // 'STANDARD' | 'HIGH_VALUE'
  status: text('status').notNull().default('UNDER_INVESTIGATION'),
  boardX: integer('board_x'),
  boardY: integer('board_y'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const foundItems = pgTable('found_items', {
  id: serial('id').primaryKey(),
  caseCode: text('case_code').notNull().unique(),
  reporterId: integer('reporter_id')
    .references(() => profiles.id)
    .notNull(),
  itemName: text('item_name').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  color: text('color').notNull(),
  foundDate: text('found_date').notNull(),
  foundLocation: text('found_location').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  photoUrl: text('photo_url'),
  custodyInfo: text('custody_info').notNull(),
  status: text('status').notNull().default('UNDER_INVESTIGATION'),
  boardX: integer('board_x'),
  boardY: integer('board_y'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const itemAnalyses = pgTable('item_analyses', {
  id: serial('id').primaryKey(),
  reportType: text('report_type').notNull(), // 'lost' | 'found'
  reportId: integer('report_id').notNull(),
  caseCode: text('case_code').notNull().unique(),
  detectedObject: text('detected_object').notNull(),
  dominantColors: jsonb('dominant_colors').$type<string[]>().notNull().default([]),
  shape: text('shape').notNull(),
  extractedCategory: text('extracted_category').notNull(),
  distinguishingMarks: jsonb('distinguishing_marks').$type<string[]>().notNull().default([]),
  qualityAssessment: text('quality_assessment').notNull().default('CLEAR'), // 'CLEAR' | 'MODERATE' | 'UNCLEAR'
  qualityNotes: text('quality_notes').notNull().default(''),
  embeddingVector: jsonb('embedding_vector').$type<number[]>().notNull().default([]),
  embeddingMethod: text('embedding_method').notNull().default('gemini-embedding-2'),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const matches = pgTable(
  'matches',
  {
    id: serial('id').primaryKey(),
    lostItemId: integer('lost_item_id')
      .references(() => lostItems.id)
      .notNull(),
    foundItemId: integer('found_item_id')
      .references(() => foundItems.id)
      .notNull(),
    overallScore: doublePrecision('overall_score').notNull(),
    visualScore: doublePrecision('visual_score').notNull(),
    textScore: doublePrecision('text_score').notNull(),
    locationScore: doublePrecision('location_score').notNull(),
    timeScore: doublePrecision('time_score').notNull(),
    similarityMethod: text('similarity_method').notNull(),
    explanation: text('explanation').notNull(),
    matchingFactors: jsonb('matching_factors').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('POTENTIAL'), // 'POTENTIAL' | 'UNDER_VERIFICATION' | 'CONFIRMED' | 'DISMISSED'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('matches_lost_found_unique_idx').on(table.lostItemId, table.foundItemId),
  ],
);

export const claims = pgTable('claims', {
  id: serial('id').primaryKey(),
  matchId: integer('match_id')
    .references(() => matches.id)
    .notNull(),
  lostItemId: integer('lost_item_id')
    .references(() => lostItems.id)
    .notNull(),
  foundItemId: integer('found_item_id')
    .references(() => foundItems.id)
    .notNull(),
  claimantId: integer('claimant_id')
    .references(() => profiles.id)
    .notNull(),
  status: text('status').notNull().default('OPEN'), // 'OPEN' | 'ANSWERS_SUBMITTED' | 'ESCALATED' | 'APPROVED' | 'REJECTED' | 'RECOVERED'
  sentinelConfidence: doublePrecision('sentinel_confidence'),
  sentinelSummary: text('sentinel_summary'),
  isSuspicious: boolean('is_suspicious').notNull().default(false),
  suspiciousReasons: jsonb('suspicious_reasons').$type<string[]>().notNull().default([]),
  requiresAdminApproval: boolean('requires_admin_approval').notNull().default(true),
  reviewedById: integer('reviewed_by_id').references(() => profiles.id),
  adminNotes: text('admin_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const verificationQuestions = pgTable('verification_questions', {
  id: serial('id').primaryKey(),
  claimId: integer('claim_id')
    .references(() => claims.id)
    .notNull(),
  questionText: text('question_text').notNull(),
  expectedCriterion: text('expected_criterion').notNull(),
  claimantAnswer: text('claimant_answer'),
  aiMatchAssessment: text('ai_match_assessment'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => profiles.id)
    .notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  relatedCaseCode: text('related_case_code'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface RecoveryTimelineEntry {
  label: string;
  timestamp: string;
  division: string;
}

export const recoveryRecords = pgTable('recovery_records', {
  id: serial('id').primaryKey(),
  claimId: integer('claim_id')
    .references(() => claims.id)
    .notNull()
    .unique(),
  lostCaseCode: text('lost_case_code').notNull(),
  foundCaseCode: text('found_case_code').notNull(),
  handoverMethod: text('handover_method').notNull().default('Campus Security Desk'),
  thankYouMessage: text('thank_you_message'),
  verifiedByAdminId: integer('verified_by_admin_id').references(() => profiles.id),
  timeline: jsonb('timeline').$type<RecoveryTimelineEntry[]>().notNull().default([]),
  recoveredAt: timestamp('recovered_at').defaultNow().notNull(),
});

export const userXp = pgTable(
  'user_xp',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => profiles.id)
      .notNull(),
    actionKey: text('action_key').notNull(),
    reason: text('reason').notNull(),
    points: integer('points').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_xp_unique_action_idx').on(table.userId, table.actionKey),
  ],
);

export const achievements = pgTable(
  'achievements',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => profiles.id)
      .notNull(),
    code: text('code').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    unlockedAt: timestamp('unlocked_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('achievements_user_code_idx').on(table.userId, table.code),
  ],
);

export const agentActivity = pgTable('agent_activity', {
  id: serial('id').primaryKey(),
  division: text('division').notNull(), // 'ORION' | 'SPECTRA' | 'NEXUS' | 'SENTINEL' | 'PULSE'
  action: text('action').notNull(),
  caseCode: text('case_code'),
  status: text('status').notNull().default('COMPLETED'), // 'COMPLETED' | 'FAILED' | 'RUNNING'
  durationMs: integer('duration_ms').notNull().default(0),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const uploadedAssets = pgTable('uploaded_assets', {
  id: text('id').primaryKey(),
  mimeType: text('mime_type').notNull(),
  dataBase64: text('data_base64').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  uploaderUid: text('uploader_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const evidenceNotes = pgTable('evidence_notes', {
  id: serial('id').primaryKey(),
  caseCode: text('case_code').notNull(),
  authorId: integer('author_id')
    .references(() => profiles.id)
    .notNull(),
  noteText: text('note_text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const safeRelayMessages = pgTable('safe_relay_messages', {
  id: serial('id').primaryKey(),
  matchId: integer('match_id')
    .references(() => matches.id)
    .notNull(),
  senderProfileId: integer('sender_profile_id').references(() => profiles.id),
  senderRole: text('sender_role').notNull(), // 'OWNER' | 'FINDER' | 'ADMIN' | 'AI_COACH'
  callsign: text('callsign').notNull(),
  body: text('body').notNull(),
  piiRedacted: boolean('pii_redacted').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const handoverPlans = pgTable('handover_plans', {
  id: serial('id').primaryKey(),
  matchId: integer('match_id')
    .references(() => matches.id)
    .notNull()
    .unique(),
  safeSpot: text('safe_spot').notNull(),
  scheduledWindow: text('scheduled_window').notNull(),
  handoverPin: text('handover_pin').notNull(),
  status: text('status').notNull().default('PROPOSED'), // 'PROPOSED' | 'CONFIRMED' | 'COMPLETED'
  createdById: integer('created_by_id')
    .references(() => profiles.id)
    .notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const profilesRelations = relations(profiles, ({ many }) => ({
  lostItems: many(lostItems),
  foundItems: many(foundItems),
  notifications: many(notifications),
  xpEntries: many(userXp),
  achievements: many(achievements),
}));
