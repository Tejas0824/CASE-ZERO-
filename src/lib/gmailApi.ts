import {
  buildRawMimeEmail,
  extractEmailHeaders,
  extractPlainTextBody,
  type GmailHeader,
  type GmailPayloadPart,
} from '../utils/gmailHelpers.ts';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailAuthError extends Error {
  constructor(message = 'Your Gmail session expired. Please sign in with Google again.') {
    super(message);
    this.name = 'GmailAuthError';
  }
}

export interface GmailProfileDTO {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  snippet: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  messageId: string;
  labelIds: string[];
  isUnread: boolean;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  bodyText: string;
}

interface GmailRawMessageResponse {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  payload?: GmailPayloadPart & { headers?: GmailHeader[] };
}

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!accessToken) {
    throw new GmailAuthError();
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (res.status === 401 || res.status === 403) {
    throw new GmailAuthError(
      'Gmail access requires re-authorization. Click Sign in with Google to reconnect.',
    );
  }

  if (!res.ok) {
    let detail = `Gmail request failed (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: { message?: string } };
      if (payload.error?.message) detail = payload.error.message;
    } catch {
      // keep default message
    }
    throw new Error(detail);
  }

  if (res.status === 204) {
    return {} as T;
  }
  return (await res.json()) as T;
}

function toSummary(raw: GmailRawMessageResponse): GmailMessageSummary {
  const parsed = extractEmailHeaders(raw.payload?.headers);
  const labels = raw.labelIds ?? [];
  return {
    id: raw.id,
    threadId: raw.threadId,
    snippet: raw.snippet ?? '',
    from: parsed.from,
    to: parsed.to,
    subject: parsed.subject,
    date: parsed.date,
    messageId: parsed.messageId,
    labelIds: labels,
    isUnread: labels.includes('UNREAD'),
  };
}

export async function getGmailProfile(accessToken: string): Promise<GmailProfileDTO> {
  return gmailFetch<GmailProfileDTO>(accessToken, '/profile');
}

export async function listGmailMessages(
  accessToken: string,
  options: { query?: string; labelIds?: string[]; maxResults?: number } = {},
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams();
  params.set('maxResults', String(options.maxResults ?? 15));
  if (options.query?.trim()) {
    params.set('q', options.query.trim());
  }
  for (const labelId of options.labelIds ?? []) {
    params.append('labelIds', labelId);
  }

  const list = await gmailFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    accessToken,
    `/messages?${params.toString()}`,
  );

  const ids = (list.messages ?? []).slice(0, options.maxResults ?? 15);
  if (!ids.length) return [];

  const details = await Promise.all(
    ids.map((m) =>
      gmailFetch<GmailRawMessageResponse>(
        accessToken,
        `/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID`,
      ),
    ),
  );

  return details.map(toSummary);
}

export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string,
): Promise<GmailMessageDetail> {
  const raw = await gmailFetch<GmailRawMessageResponse>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}?format=full`,
  );
  const summary = toSummary(raw);
  return {
    ...summary,
    bodyText: extractPlainTextBody(raw.payload) || summary.snippet,
  };
}

export async function sendGmailMessage(
  accessToken: string,
  params: {
    to: string;
    subject: string;
    body: string;
    threadId?: string | null;
    inReplyTo?: string | null;
  },
): Promise<{ id: string; threadId: string }> {
  const raw = buildRawMimeEmail({
    to: params.to,
    subject: params.subject,
    body: params.body,
    inReplyTo: params.inReplyTo,
  });
  const payload: Record<string, string> = { raw };
  if (params.threadId) {
    payload.threadId = params.threadId;
  }
  return gmailFetch<{ id: string; threadId: string }>(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createGmailDraft(
  accessToken: string,
  params: {
    to: string;
    subject: string;
    body: string;
    threadId?: string | null;
  },
): Promise<{ id: string }> {
  const raw = buildRawMimeEmail({
    to: params.to,
    subject: params.subject,
    body: params.body,
  });
  const message: Record<string, string> = { raw };
  if (params.threadId) {
    message.threadId = params.threadId;
  }
  return gmailFetch<{ id: string }>(accessToken, '/drafts', {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}

export async function trashGmailMessage(
  accessToken: string,
  messageId: string,
): Promise<void> {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/trash`, {
    method: 'POST',
  });
}

export async function modifyGmailMessageLabels(
  accessToken: string,
  messageId: string,
  body: { addLabelIds?: string[]; removeLabelIds?: string[] },
): Promise<void> {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function ensureCaseZeroLabel(accessToken: string): Promise<string> {
  const list = await gmailFetch<{ labels?: Array<{ id: string; name: string }> }>(
    accessToken,
    '/labels',
  );
  const existing = (list.labels ?? []).find(
    (l) => l.name.toLowerCase() === 'case zero',
  );
  if (existing) return existing.id;

  const created = await gmailFetch<{ id: string; name: string }>(accessToken, '/labels', {
    method: 'POST',
    body: JSON.stringify({
      name: 'CASE ZERO',
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    }),
  });
  return created.id;
}
