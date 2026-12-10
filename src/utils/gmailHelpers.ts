import type { CaseRecordDTO } from '../types/caseZero.ts';

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailPayloadPart[];
  headers?: GmailHeader[];
}

export type CaseDispatchTemplateType = 'match-alert' | 'handover-coordination' | 'inquiry';

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function isValidEmailAddress(value: string): boolean {
  const clean = value.trim();
  if (!clean || clean.length > 254) return false;
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(clean);
}

export function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64Url(base64Url: string): string {
  if (!base64Url) return '';
  const padded = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf-8');
}

export function buildRawMimeEmail(params: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string | null;
  references?: string | null;
}): string {
  const to = sanitizeHeaderValue(params.to);
  if (!isValidEmailAddress(to)) {
    throw new Error('Enter a valid recipient email address.');
  }
  const subject = sanitizeHeaderValue(params.subject);
  if (!subject) {
    throw new Error('Subject is required.');
  }
  const lines = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
  ];

  const inReplyTo = params.inReplyTo ? sanitizeHeaderValue(params.inReplyTo) : '';
  const references = params.references ? sanitizeHeaderValue(params.references) : '';
  if (inReplyTo) {
    lines.push(`In-Reply-To: ${inReplyTo}`);
    lines.push(`References: ${references || inReplyTo}`);
  }

  const normalizedBody = params.body.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const raw = `${lines.join('\r\n')}\r\n\r\n${normalizedBody}`;
  return encodeBase64Url(raw);
}

export function extractEmailHeaders(headers: GmailHeader[] | undefined): {
  from: string;
  to: string;
  subject: string;
  date: string;
  messageId: string;
} {
  const map = new Map<string, string>();
  for (const h of headers ?? []) {
    if (h.name) map.set(h.name.toLowerCase(), h.value ?? '');
  }
  return {
    from: map.get('from') || 'Unknown sender',
    to: map.get('to') || '',
    subject: map.get('subject') || '(No Subject)',
    date: map.get('date') || '',
    messageId: map.get('message-id') || '',
  };
}

export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractPlainTextBody(payload: GmailPayloadPart | undefined): string {
  if (!payload) return '';

  const findPart = (
    node: GmailPayloadPart,
    targetMime: string,
  ): string | null => {
    if (node.mimeType?.toLowerCase() === targetMime && node.body?.data) {
      return decodeBase64Url(node.body.data);
    }
    for (const child of node.parts ?? []) {
      const hit = findPart(child, targetMime);
      if (hit !== null) return hit;
    }
    return null;
  };

  const plain = findPart(payload, 'text/plain');
  if (plain && plain.trim()) return plain.trim();

  const html = findPart(payload, 'text/html');
  if (html && html.trim()) return stripHtmlToPlainText(html);

  if (payload.body?.data) {
    const raw = decodeBase64Url(payload.body.data);
    return payload.mimeType?.toLowerCase().includes('html')
      ? stripHtmlToPlainText(raw)
      : raw.trim();
  }

  return '';
}

export function extractEmailAddressFromHeader(headerValue: string): string {
  const angleMatch = headerValue.match(/<([^<>\s]+@[^<>\s]+)>/);
  if (angleMatch?.[1]) return angleMatch[1].trim();
  const bareMatch = headerValue.match(/([^\s<>]+@[^\s<>]+)/);
  return bareMatch?.[1]?.trim() || '';
}

export function buildCaseDispatchTemplate(
  dossier: CaseRecordDTO,
  templateType: CaseDispatchTemplateType,
): { subject: string; body: string } {
  const roleLabel = dossier.reportType === 'lost' ? 'Missing Item' : 'Recovered Evidence';

  if (templateType === 'match-alert') {
    return {
      subject: `[CASE ZERO ${dossier.caseCode}] Potential Match Update — ${dossier.itemName}`,
      body: [
        `CASE ZERO Investigation Dispatch`,
        `Case File: ${dossier.caseCode} (${roleLabel})`,
        `Item: ${dossier.itemName} (${dossier.category})`,
        `Campus Zone: ${dossier.generalLocation}`,
        '',
        'Our NEXUS investigation engine flagged a potential lead related to this case.',
        'To protect ownership security, confidential identifying characteristics remain sealed inside the CASE ZERO Verification Chamber.',
        '',
        'Next Step: Please reply with any non-confidential pickup window details or complete ownership verification inside CASE ZERO.',
        '',
        '— CASE ZERO Recovery Operations',
      ].join('\n'),
    };
  }

  if (templateType === 'handover-coordination') {
    return {
      subject: `[CASE ZERO ${dossier.caseCode}] Security Desk Handover Coordination`,
      body: [
        `CASE ZERO Handover Notice`,
        `Case File: ${dossier.caseCode}`,
        `Item: ${dossier.itemName}`,
        `Campus Zone: ${dossier.generalLocation}`,
        '',
        'Ownership verification has progressed for this dossier. Please coordinate supervised handover at the designated Campus Security Desk with a valid campus ID.',
        '',
        'Please confirm your preferred pickup window in reply to this dispatch.',
        '',
        '— CASE ZERO Recovery Operations',
      ].join('\n'),
    };
  }

  return {
    subject: `[CASE ZERO ${dossier.caseCode}] Inquiry Regarding ${dossier.itemName}`,
    body: [
      `Hello,`,
      '',
      `I am following up regarding CASE ZERO dossier ${dossier.caseCode} (${dossier.itemName}, reported around ${dossier.generalLocation} on ${dossier.eventDate}).`,
      '',
      'Could you share any public sighting details or confirm whether this item was logged at your campus desk?',
      '',
      'Thank you,',
      'CASE ZERO Investigator',
    ].join('\n'),
  };
}
