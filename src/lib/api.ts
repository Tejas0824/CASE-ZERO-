import { authFetch, optionalAuthFetch } from './firebase.ts';
import type {
  AcademyOverviewDTO,
  AgentActivityDTO,
  CaseRecordDTO,
  ClaimRecordDTO,
  MatchRecordDTO,
  NotificationDTO,
  OrionChatResponse,
  ProfileDTO,
  RecoveryRecordDTO,
} from '../types/caseZero.ts';

export interface BootstrapResponse {
  profile: ProfileDTO | null;
  cases: CaseRecordDTO[];
  matches: MatchRecordDTO[];
  agentActivity: AgentActivityDTO[];
  recoveries: RecoveryRecordDTO[];
  notifications: NotificationDTO[];
  stats: {
    totalCases: number;
    activeCases: number;
    resolvedCases: number;
    activeMatches: number;
    geminiConfigured: boolean;
  };
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function fetchBootstrap(): Promise<BootstrapResponse> {
  const res = await optionalAuthFetch('/api/bootstrap');
  return parseJson<BootstrapResponse>(res);
}

export async function fetchMyProfile(): Promise<{ profile: ProfileDTO }> {
  const res = await authFetch('/api/me');
  return parseJson<{ profile: ProfileDTO }>(res);
}

export async function uploadEvidencePhoto(dataUrl: string): Promise<{ photoUrl: string }> {
  const res = await authFetch('/api/uploads', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
  return parseJson<{ photoUrl: string }>(res);
}

export async function submitLostReport(payload: {
  itemName: string;
  category: string;
  description: string;
  color: string;
  lastSeenDate: string;
  approximateTime: string;
  generalLocation: string;
  photoUrl: string | null;
  privateCharacteristics: string;
  estimatedValue: 'STANDARD' | 'HIGH_VALUE';
}) {
  const res = await authFetch('/api/reports/lost', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseJson<{
    caseCode: string;
    reportId: number;
    spectraStatus: 'COMPLETED' | 'FAILED';
    spectraError: string | null;
    matchesFound: number;
  }>(res);
}

export async function submitFoundReport(payload: {
  itemName: string;
  category: string;
  description: string;
  color: string;
  foundDate: string;
  foundLocation: string;
  photoUrl: string | null;
  custodyInfo: string;
}) {
  const res = await authFetch('/api/reports/found', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseJson<{
    caseCode: string;
    reportId: number;
    spectraStatus: 'COMPLETED' | 'FAILED';
    spectraError: string | null;
    matchesFound: number;
  }>(res);
}

export async function postCaseNote(caseCode: string, noteText: string) {
  const res = await authFetch(`/api/cases/${encodeURIComponent(caseCode)}/notes`, {
    method: 'POST',
    body: JSON.stringify({ noteText }),
  });
  return parseJson<{
    note: { id: number; caseCode: string; authorName: string; noteText: string; createdAt: string };
  }>(res);
}

export async function persistBoardPosition(caseCode: string, boardX: number, boardY: number) {
  const res = await authFetch(`/api/cases/${encodeURIComponent(caseCode)}/position`, {
    method: 'PATCH',
    body: JSON.stringify({ boardX: Math.round(boardX), boardY: Math.round(boardY) }),
  });
  return parseJson<{ ok: boolean }>(res);
}

export async function askOrion(
  message: string,
  imageDataUrl?: string | null,
): Promise<OrionChatResponse> {
  const res = await optionalAuthFetch('/api/orion/chat', {
    method: 'POST',
    body: JSON.stringify({ message, imageDataUrl: imageDataUrl ?? null }),
  });
  return parseJson<OrionChatResponse>(res);
}

export async function fetchClaims(): Promise<{ claims: ClaimRecordDTO[] }> {
  const res = await authFetch('/api/claims');
  return parseJson<{ claims: ClaimRecordDTO[] }>(res);
}

export async function initiateClaim(matchId: number): Promise<{ claim: ClaimRecordDTO }> {
  const res = await authFetch('/api/claims', {
    method: 'POST',
    body: JSON.stringify({ matchId }),
  });
  return parseJson<{ claim: ClaimRecordDTO }>(res);
}

export async function submitClaimAnswers(
  claimId: number,
  answers: Array<{ questionId: number; answer: string }>,
): Promise<{ claim: ClaimRecordDTO }> {
  const res = await authFetch(`/api/claims/${claimId}/verify`, {
    method: 'POST',
    body: JSON.stringify({ answers }),
  });
  return parseJson<{ claim: ClaimRecordDTO }>(res);
}

export async function markNotificationAsRead(id: number): Promise<void> {
  const res = await authFetch(`/api/notifications/${id}/read`, { method: 'POST' });
  await parseJson<{ ok: boolean }>(res);
}

export async function fetchAcademy(): Promise<AcademyOverviewDTO> {
  const res = await optionalAuthFetch('/api/academy');
  return parseJson<AcademyOverviewDTO>(res);
}

export interface AdminOverviewDTO {
  metrics: {
    activeCases: number;
    unresolvedCases: number;
    potentialMatches: number;
    pendingVerification: number;
    approvedClaims: number;
    successfulRecoveries: number;
    suspiciousSubmissions: number;
  };
  claims: ClaimRecordDTO[];
  users: ProfileDTO[];
  agentLogs: AgentActivityDTO[];
}

export async function fetchAdminOverview(): Promise<AdminOverviewDTO> {
  const res = await authFetch('/api/admin/overview');
  return parseJson<AdminOverviewDTO>(res);
}

export async function submitAdminDecision(
  claimId: number,
  payload: {
    decision: 'APPROVE' | 'REJECT' | 'ESCALATE' | 'CONFIRM_RECOVERY';
    adminNotes?: string;
    handoverMethod?: string;
    thankYouMessage?: string;
  },
): Promise<{ status: string; recovery?: RecoveryRecordDTO }> {
  const res = await authFetch(`/api/admin/claims/${claimId}/decision`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseJson<{ status: string; recovery?: RecoveryRecordDTO }>(res);
}

export async function updateUserRole(userId: number, role: 'investigator' | 'admin') {
  const res = await authFetch(`/api/admin/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
  return parseJson<{ ok: boolean; role: string }>(res);
}

export interface SafeRelayMessageDTO {
  id: number;
  senderRole: string;
  callsign: string;
  body: string;
  piiRedacted: boolean;
  createdAt: string;
}

export interface HandoverPlanDTO {
  id: number;
  safeSpot: string;
  scheduledWindow: string;
  status: string;
  handoverPin: string;
  updatedAt: string;
}

export interface SafeRelayThreadDTO {
  matchId: number;
  lostCaseCode: string;
  foundCaseCode: string;
  itemName: string;
  category: string;
  generalLocation: string;
  foundLocation: string;
  overallScore: number;
  matchStatus: string;
  claimStatus: string | null;
  isRecovered: boolean;
  stages: Array<{
    step: number;
    id: string;
    label: string;
    division: string;
    state: 'completed' | 'active' | 'pending';
    detail: string;
  }>;
  handoverPlan: HandoverPlanDTO | null;
  messages: SafeRelayMessageDTO[];
}

export async function fetchSafeRelayThread(matchId: number): Promise<SafeRelayThreadDTO> {
  const res = await optionalAuthFetch(`/api/relay/${matchId}`);
  return parseJson<SafeRelayThreadDTO>(res);
}

export async function sendSafeRelayMessage(
  matchId: number,
  body: string,
): Promise<{ message: SafeRelayMessageDTO; redactedTypes: string[] }> {
  const res = await authFetch(`/api/relay/${matchId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
  return parseJson<{ message: SafeRelayMessageDTO; redactedTypes: string[] }>(res);
}

export async function scheduleSafeHandover(
  matchId: number,
  payload: { safeSpot: string; scheduledWindow: string },
): Promise<{ handoverPlan: HandoverPlanDTO }> {
  const res = await authFetch(`/api/relay/${matchId}/handover`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseJson<{ handoverPlan: HandoverPlanDTO }>(res);
}

export async function requestAiRelayDraft(
  matchId: number,
): Promise<{ draftMessage: string; safetyTips: string[] }> {
  const res = await authFetch(`/api/relay/${matchId}/ai-suggest`, {
    method: 'POST',
  });
  return parseJson<{ draftMessage: string; safetyTips: string[] }>(res);
}

export interface AiPrefillResponseDTO {
  itemName: string;
  category: string;
  color: string;
  brandOrModel: string;
  description: string;
  distinguishingFeatures: string[];
  qualityAssessment: 'CLEAR' | 'MODERATE' | 'UNCLEAR';
  qualityTip: string;
  possibleDuplicates: Array<{
    caseCode: string;
    itemName: string;
    generalLocation: string;
    eventDate: string;
  }>;
}

export async function requestReportAiPrefill(
  imageDataUrl: string,
  mode: 'lost' | 'found',
): Promise<AiPrefillResponseDTO> {
  const res = await optionalAuthFetch('/api/reports/ai-prefill', {
    method: 'POST',
    body: JSON.stringify({ imageDataUrl, mode }),
  });
  return parseJson<AiPrefillResponseDTO>(res);
}

export function resizeImageFileToDataUrl(file: File, maxDimension = 1000): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please choose a JPEG, PNG, or WebP photograph.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        resolve(canvas.toDataURL(outputType, 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
