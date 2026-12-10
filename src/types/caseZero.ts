export type CaseStatus =
  | 'ACTIVE'
  | 'UNDER_INVESTIGATION'
  | 'MATCH_FOUND'
  | 'VERIFICATION'
  | 'RESOLVED';

export type ReportType = 'lost' | 'found';

export type DivisionName = 'ORION' | 'SPECTRA' | 'NEXUS' | 'SENTINEL' | 'PULSE';

export interface ProfileDTO {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: 'investigator' | 'admin';
  xp: number;
  rankLevel: number;
  rankTitle: string;
  nextRankXp: number | null;
  progressPercent: number;
}

export interface ItemAnalysisDTO {
  id: number;
  caseCode: string;
  detectedObject: string;
  dominantColors: string[];
  shape: string;
  extractedCategory: string;
  distinguishingMarks: string[];
  qualityAssessment: 'CLEAR' | 'MODERATE' | 'UNCLEAR';
  qualityNotes: string;
  embeddingMethod: string;
  hasVisualEmbedding: boolean;
  summary: string;
  createdAt: string;
}

export interface CaseRecordDTO {
  id: number;
  caseCode: string;
  reportType: ReportType;
  itemName: string;
  category: string;
  description: string;
  color: string;
  eventDate: string;
  approximateTime?: string;
  generalLocation: string;
  publicLat: number;
  publicLng: number;
  photoUrl: string | null;
  status: CaseStatus;
  estimatedValue?: string;
  custodySummary?: string; // Redacted unless authorized
  isOwner?: boolean;
  isDemo: boolean;
  boardX: number | null;
  boardY: number | null;
  createdAt: string;
  reporterName: string;
  analysis: ItemAnalysisDTO | null;
  notes: EvidenceNoteDTO[];
}

export interface EvidenceNoteDTO {
  id: number;
  caseCode: string;
  authorName: string;
  noteText: string;
  createdAt: string;
}

export interface MatchRecordDTO {
  id: number;
  lostItemId: number;
  foundItemId: number;
  lostCaseCode: string;
  foundCaseCode: string;
  lostItemName: string;
  foundItemName: string;
  lostCategory: string;
  foundCategory: string;
  lostPhotoUrl: string | null;
  foundPhotoUrl: string | null;
  lostLocation: string;
  foundLocation: string;
  overallScore: number;
  visualScore: number;
  textScore: number;
  locationScore: number;
  timeScore: number;
  similarityMethod: string;
  explanation: string;
  matchingFactors: string[];
  status: 'POTENTIAL' | 'UNDER_VERIFICATION' | 'CONFIRMED' | 'DISMISSED';
  createdAt: string;
}

export interface VerificationQuestionDTO {
  id: number;
  claimId: number;
  questionText: string;
  claimantAnswer: string | null;
  aiMatchAssessment?: string | null;
}

export interface ClaimRecordDTO {
  id: number;
  matchId: number;
  lostItemId: number;
  foundItemId: number;
  lostCaseCode: string;
  foundCaseCode: string;
  itemName: string;
  category: string;
  estimatedValue: string;
  claimantName: string;
  claimantEmail?: string;
  status: 'OPEN' | 'ANSWERS_SUBMITTED' | 'ESCALATED' | 'APPROVED' | 'REJECTED' | 'RECOVERED';
  sentinelConfidence: number | null;
  sentinelSummary: string | null;
  isSuspicious: boolean;
  suspiciousReasons: string[];
  requiresAdminApproval: boolean;
  adminNotes: string | null;
  questions: VerificationQuestionDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface RecoveryRecordDTO {
  id: number;
  claimId: number;
  lostCaseCode: string;
  foundCaseCode: string;
  itemName: string;
  handoverMethod: string;
  thankYouMessage: string | null;
  timeline: { label: string; timestamp: string; division: string }[];
  recoveredAt: string;
}

export interface NotificationDTO {
  id: number;
  type: string;
  title: string;
  message: string;
  relatedCaseCode: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AgentActivityDTO {
  id: number;
  division: DivisionName;
  action: string;
  caseCode: string | null;
  status: 'COMPLETED' | 'FAILED' | 'RUNNING';
  durationMs: number;
  details: string;
  createdAt: string;
}

export interface AchievementDTO {
  code: string;
  title: string;
  description: string;
  unlocked: boolean;
  unlockedAt: string | null;
  xpReward: number;
}

export interface AcademyOverviewDTO {
  profile: ProfileDTO | null;
  ranks: { level: number; title: string; minXp: number }[];
  achievements: AchievementDTO[];
  missions: {
    id: string;
    period: 'DAILY' | 'WEEKLY';
    title: string;
    description: string;
    progress: number;
    target: number;
    xpReward: number;
    completed: boolean;
  }[];
  leaderboard: {
    id: number;
    displayName: string;
    rankLevel: number;
    rankTitle: string;
    xp: number;
    casesSolved: number;
  }[];
  recentXp: {
    id: number;
    reason: string;
    points: number;
    createdAt: string;
  }[];
}

export interface OrionChatResponse {
  reply: string;
  intent: string;
  extractedCharacteristics: {
    objectType: string;
    color: string;
    locationHint: string;
    timeframeHint: string;
  };
  matchedCases: {
    caseCode: string;
    itemName: string;
    reportType: ReportType;
    matchReason: string;
    confidence: number;
  }[];
  verificationSuggestions: string[];
  recommendedActions: string[];
  divisionsEngaged: DivisionName[];
}
