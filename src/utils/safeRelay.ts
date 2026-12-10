export interface SafeHandoverSpot {
  id: string;
  name: string;
  zone: string;
  hours: string;
  securityNote: string;
}

export const SAFE_HANDOVER_SPOTS: readonly SafeHandoverSpot[] = [
  {
    id: 'central-library-desk',
    name: 'Central Library Front Security Desk',
    zone: 'North Campus Quad',
    hours: '08:00 – 22:00',
    securityNote: 'CCTV-monitored reception with staffed lost-and-found ledger.',
  },
  {
    id: 'student-union-counter',
    name: 'Student Union Lost & Found Counter',
    zone: 'Main Atrium Ground Floor',
    hours: '09:00 – 20:00',
    securityNote: 'High-traffic public atrium with campus ID verification desk.',
  },
  {
    id: 'hitec-metro-booth',
    name: 'HITEC City Metro Security Booth',
    zone: 'HITEC City Transit Concourse',
    hours: '06:30 – 23:00',
    securityNote: 'Transit security staff present at concourse ticket barrier.',
  },
  {
    id: 'main-gate-helpdesk',
    name: 'Main Gate Visitor Information Booth',
    zone: 'South Entrance Plaza',
    hours: '24/7 Staffed',
    securityNote: '24-hour guard post suitable for late-evening handovers.',
  },
] as const;

export const ALLOWED_SAFE_SPOT_NAMES = new Set<string>(
  SAFE_HANDOVER_SPOTS.map((spot) => spot.name),
);

export interface SanitizedMessageResult {
  sanitizedText: string;
  piiRedacted: boolean;
  redactedTypes: string[];
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const CASE_CODE_RE = /\bCZ-\d{4}-\d{4}\b/gi;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const URL_RE = /\bhttps?:\/\/[^\s]+/gi;

/**
 * Privacy-Shielded Relay Filter: automatically redacts emails, phone numbers,
 * and external links so owners and finders coordinate safely without leaking PII.
 */
export function sanitizeRelayMessage(raw: string): SanitizedMessageResult {
  const trimmed = raw.trim().slice(0, 600);
  const redactedTypes: string[] = [];

  // Temporarily protect CASE ZERO case codes (e.g. CZ-2026-0001) from phone redaction
  const savedCaseCodes: string[] = [];
  let text = trimmed.replace(CASE_CODE_RE, (code) => {
    const idx = savedCaseCodes.push(code) - 1;
    return `__CASE_CODE_${idx}__`;
  });

  text = text.replace(EMAIL_RE, () => {
    if (!redactedTypes.includes('email')) redactedTypes.push('email');
    return '[EMAIL SHIELDED]';
  });

  text = text.replace(URL_RE, () => {
    if (!redactedTypes.includes('link')) redactedTypes.push('link');
    return '[LINK SHIELDED]';
  });

  text = text.replace(PHONE_RE, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 8) return match;
    if (!redactedTypes.includes('phone')) redactedTypes.push('phone');
    return '[PHONE SHIELDED]';
  });

  text = text.replace(/__CASE_CODE_(\d+)__/g, (_m, idx) => savedCaseCodes[Number(idx)] ?? '');

  return {
    sanitizedText: text,
    piiRedacted: redactedTypes.length > 0,
    redactedTypes,
  };
}

export interface RecoveryStageItem {
  step: number;
  id: 'reported' | 'matched' | 'verified' | 'relay' | 'recovered';
  label: string;
  division: string;
  state: 'completed' | 'active' | 'pending';
  detail: string;
}

export function computeRecoveryJourneyStages(params: {
  matchStatus: string;
  claimStatus: string | null;
  hasHandoverPlan: boolean;
  handoverStatus: string | null;
  isRecovered: boolean;
}): RecoveryStageItem[] {
  const { matchStatus, claimStatus, hasHandoverPlan, handoverStatus, isRecovered } = params;
  const verified =
    isRecovered ||
    claimStatus === 'APPROVED' ||
    claimStatus === 'RECOVERED' ||
    claimStatus === 'ANSWERS_SUBMITTED';
  const relayReady = isRecovered || hasHandoverPlan || handoverStatus === 'CONFIRMED';

  return [
    {
      step: 1,
      id: 'reported',
      label: 'Evidence Logged & Indexed',
      division: 'SPECTRA',
      state: 'completed',
      detail: 'Visual descriptors and multimodal embeddings recorded in archive.',
    },
    {
      step: 2,
      id: 'matched',
      label: 'AI Cross-Case Match Linked',
      division: 'NEXUS',
      state: matchStatus ? 'completed' : 'active',
      detail: 'Lost and found dossiers paired by visual, text, spatial, and time signals.',
    },
    {
      step: 3,
      id: 'verified',
      label: 'Ownership Verification',
      division: 'SENTINEL',
      state: verified ? 'completed' : 'active',
      detail:
        claimStatus === 'APPROVED' || claimStatus === 'RECOVERED'
          ? 'Ownership challenge approved by administrator.'
          : claimStatus === 'ANSWERS_SUBMITTED'
            ? 'Verification answers evaluated; awaiting final release clearance.'
            : 'Complete private ownership challenge in the Verification Chamber.',
    },
    {
      step: 4,
      id: 'relay',
      label: 'Safe Relay & Handover Plan',
      division: 'RELAY',
      state: isRecovered ? 'completed' : relayReady ? 'active' : verified ? 'active' : 'pending',
      detail: hasHandoverPlan
        ? `Public handover spot scheduled (${handoverStatus ?? 'PROPOSED'}).`
        : 'Coordinate anonymously and lock a verified public handover desk.',
    },
    {
      step: 5,
      id: 'recovered',
      label: 'Recovery Confirmed & Archived',
      division: 'PULSE',
      state: isRecovered ? 'completed' : 'pending',
      detail: isRecovered
        ? 'Belonging returned safely and case permanently marked RESOLVED.'
        : 'Confirm handover PIN at the security desk to close the investigation.',
    },
  ];
}

export function rankDetectiveSearchCases<
  T extends {
    caseCode: string;
    itemName: string;
    category: string;
    color: string;
    generalLocation: string;
    description: string;
    reportType: string;
  },
>(cases: readonly T[], query: string): T[] {
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) return [...cases];
  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return [...cases];

  return cases
    .map((item) => {
      const hay = `${item.caseCode} ${item.itemName} ${item.category} ${item.color} ${item.generalLocation} ${item.description} ${item.reportType}`.toLowerCase();
      let score = 0;
      if (hay.includes(cleaned)) score += 6;
      for (const tok of tokens) {
        if (item.itemName.toLowerCase().includes(tok)) score += 4;
        else if (item.category.toLowerCase().includes(tok) || item.color.toLowerCase().includes(tok))
          score += 3;
        else if (item.generalLocation.toLowerCase().includes(tok)) score += 2.5;
        else if (hay.includes(tok)) score += 1.5;
      }
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}
