import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';

export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  maxBuckets?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Sliding-window in-memory rate limiter with automatic stale-bucket pruning
 * so memory remains bounded under sustained traffic.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const { maxRequests, windowMs, maxBuckets = 2000 } = options;
  const buckets = new Map<string, number[]>();

  function prune(now: number) {
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
    if (buckets.size > maxBuckets) {
      const overflow = buckets.size - maxBuckets;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  return {
    check(key: string, now = Date.now()): RateLimitResult {
      if (buckets.size > maxBuckets * 0.9) {
        prune(now);
      }
      const prev = (buckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
      if (prev.length >= maxRequests) {
        buckets.set(key, prev);
        const oldest = prev[0] ?? now;
        const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
        return { allowed: false, remaining: 0, retryAfterSec };
      }
      prev.push(now);
      buckets.set(key, prev);
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - prev.length),
        retryAfterSec: 0,
      };
    },
    reset() {
      buckets.clear();
    },
    size() {
      return buckets.size;
    },
  };
}

export interface CachedPrefillPayload {
  itemName: string;
  category: string;
  color: string;
  brandOrModel: string;
  description: string;
  distinguishingFeatures: string[];
  qualityAssessment: string;
  qualityTip: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Bounded LRU + TTL cache keyed by SHA-256 digest of uploaded image bytes + mode
 * to eliminate duplicate Gemini Vision API calls on repeated analyses.
 */
export function createImageAnalysisCache<T = CachedPrefillPayload>(
  maxEntries = 40,
  ttlMs = 15 * 60_000,
) {
  const store = new Map<string, CacheEntry<T>>();

  function computeKey(mode: string, base64Payload: string): string {
    return crypto.createHash('sha256').update(`${mode}:${base64Payload}`).digest('hex');
  }

  return {
    computeKey,
    get(key: string, now = Date.now()): T | null {
      const entry = store.get(key);
      if (!entry) return null;
      if (now >= entry.expiresAt) {
        store.delete(key);
        return null;
      }
      // Refresh recency for LRU behavior
      store.delete(key);
      store.set(key, entry);
      return entry.value;
    },
    set(key: string, value: T, now = Date.now()): void {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, { value, expiresAt: now + ttlMs });
    },
    delete(key: string): boolean {
      return store.delete(key);
    },
    size(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
  };
}

const CASE_CODE_PATTERN = /^CZ-\d{4}-\d{4}$/;

export function isValidCaseCode(raw: string): boolean {
  return CASE_CODE_PATTERN.test(raw.trim());
}

export interface RelayActor {
  id: number;
  role: string;
}

/**
 * Verifies whether an authenticated investigator is authorized to send Safe Relay
 * messages, schedule handovers, or generate AI handover drafts for a match thread.
 */
export function canAccessSafeRelayMutation(params: {
  viewer: RelayActor;
  lostReporterId: number;
  foundReporterId: number;
  claimantIds?: number[];
}): boolean {
  const { viewer, lostReporterId, foundReporterId, claimantIds = [] } = params;
  if (viewer.role === 'admin') return true;
  if (viewer.id === lostReporterId || viewer.id === foundReporterId) return true;
  return claimantIds.includes(viewer.id);
}

/**
 * Verifies whether an authenticated investigator is authorized to read or mutate
 * a specific ownership verification claim. Only the claimant or an admin may access it.
 */
export function canAccessClaimDetails(viewer: RelayActor, claimantId: number): boolean {
  return viewer.role === 'admin' || viewer.id === claimantId;
}

export function getClientRateKey(req: Request, scope: string): string {
  const authReq = req as AuthRequest;
  const identity = authReq.user?.uid || req.ip || 'local';
  return `${scope}:${identity}`;
}

/**
 * Baseline HTTP security headers compatible with iframe preview hosting
 * and microphone/geolocation browser permissions used by ORION Live & Hyderabad Map.
 */
export function applySecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(self), microphone=(self)');
  next();
}
