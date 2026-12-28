import type { LiveActorStats, UrlHealthCheck } from '../types.js';
import type { JsonFetcher } from './apifyStoreScanner.js';

const DEFAULT_TIMEOUT_MS = 20_000;

export type UrlHealthFetcher = (url: string) => Promise<{ ok: boolean; status: number }>;

const defaultActorFetcher: JsonFetcher = async (url) => {
    const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
        headers: {
            'User-Agent': 'revenue-engine-lab/1.2 (+https://github.com/giangj/revenue-engine-lab)',
            Accept: 'application/json',
        },
    });
    if (!res.ok) {
        throw new Error(`Apify Actor API HTTP ${res.status} for ${url}`);
    }
    return res.json();
};

const defaultUrlFetcher: UrlHealthFetcher = async (url) => {
    const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
        headers: {
            'User-Agent': 'revenue-engine-lab/1.2 (+https://github.com/giangj/revenue-engine-lab)',
        },
    });
    return { ok: res.ok, status: res.status };
};

interface RawApifyActorResponse {
    data?: {
        isPublic?: boolean;
        notice?: string | null;
        currentPricingInfo?: {
            pricingModel?: string;
        };
        pricingInfos?: Array<{
            pricingModel?: string;
        }>;
        stats?: {
            totalBuilds?: number;
            totalUsers?: number;
            totalUsers7Days?: number;
            totalUsers30Days?: number;
            totalRuns?: number;
            bookmarkCount?: number;
            actorReviewRating?: number;
            lastRunStartedAt?: string | null;
        };
    };
}

function toFiniteNumber(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function extractPricingModel(data: NonNullable<RawApifyActorResponse['data']>): string | null {
    const current = data.currentPricingInfo?.pricingModel;
    if (typeof current === 'string' && current.trim()) {
        return current.trim();
    }
    const infos = Array.isArray(data.pricingInfos) ? data.pricingInfos : [];
    const last = infos[infos.length - 1]?.pricingModel;
    return typeof last === 'string' && last.trim() ? last.trim() : null;
}

function normalizeNotice(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.toUpperCase() === 'NONE') return null;
    return trimmed;
}

/**
 * Fetches public telemetry for an Apify Actor (v2 Acts endpoint).
 * Never throws on network, HTTP, or payload errors.
 */
export async function fetchApifyActorStats(
    actorSlug: string,
    fetcher: JsonFetcher = defaultActorFetcher,
): Promise<LiveActorStats> {
    const cleanSlug = actorSlug.trim();
    const checkedAt = new Date().toISOString();

    if (!cleanSlug) {
        return {
            slug: cleanSlug,
            ok: false,
            isPublic: false,
            pricingModel: null,
            totalBuilds: 0,
            totalUsers: 0,
            totalUsers7Days: 0,
            totalUsers30Days: 0,
            totalRuns: 0,
            bookmarkCount: 0,
            reviewRating: 0,
            notice: null,
            lastRunStartedAt: null,
            checkedAt,
            error: 'Actor slug cannot be empty.',
        };
    }

    const apiSlug = cleanSlug.replace('/', '~');
    const url = `https://api.apify.com/v2/acts/${apiSlug}`;

    try {
        const payload = (await fetcher(url)) as RawApifyActorResponse;
        const data = payload?.data;
        if (!data || typeof data !== 'object') {
            throw new Error('Missing data field in Apify Actor API response.');
        }
        const stats = data.stats ?? {};
        return {
            slug: cleanSlug,
            ok: true,
            isPublic: Boolean(data.isPublic),
            pricingModel: extractPricingModel(data),
            totalBuilds: toFiniteNumber(stats.totalBuilds),
            totalUsers: toFiniteNumber(stats.totalUsers),
            totalUsers7Days: toFiniteNumber(stats.totalUsers7Days),
            totalUsers30Days: toFiniteNumber(stats.totalUsers30Days),
            totalRuns: toFiniteNumber(stats.totalRuns),
            bookmarkCount: toFiniteNumber(stats.bookmarkCount),
            reviewRating: toFiniteNumber(stats.actorReviewRating),
            notice: normalizeNotice(data.notice),
            lastRunStartedAt: typeof stats.lastRunStartedAt === 'string' ? stats.lastRunStartedAt : null,
            checkedAt,
            error: null,
        };
    } catch (err) {
        return {
            slug: cleanSlug,
            ok: false,
            isPublic: false,
            pricingModel: null,
            totalBuilds: 0,
            totalUsers: 0,
            totalUsers7Days: 0,
            totalUsers30Days: 0,
            totalRuns: 0,
            bookmarkCount: 0,
            reviewRating: 0,
            notice: null,
            lastRunStartedAt: null,
            checkedAt,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

/**
 * Checks HTTP(S) availability and latency for a live product URL.
 * Rejects non-HTTP(S) URLs and catches network failures without throwing.
 */
export async function checkUrlHealth(
    url: string,
    fetcher: UrlHealthFetcher = defaultUrlFetcher,
): Promise<UrlHealthCheck> {
    const checkedAt = new Date().toISOString();
    let parsed: URL;

    try {
        parsed = new URL(url.trim());
    } catch {
        return {
            url,
            ok: false,
            status: null,
            latencyMs: 0,
            checkedAt,
            error: `Invalid URL: ${url}`,
        };
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {
            url,
            ok: false,
            status: null,
            latencyMs: 0,
            checkedAt,
            error: `Unsupported URL protocol: ${parsed.protocol}`,
        };
    }

    const startMs = Date.now();
    try {
        const res = await fetcher(parsed.toString());
        const latencyMs = Math.max(0, Date.now() - startMs);
        if (!res.ok) {
            return {
                url,
                ok: false,
                status: res.status,
                latencyMs,
                checkedAt,
                error: `HTTP ${res.status}`,
            };
        }
        return {
            url,
            ok: true,
            status: res.status,
            latencyMs,
            checkedAt,
            error: null,
        };
    } catch (err) {
        const latencyMs = Math.max(0, Date.now() - startMs);
        return {
            url,
            ok: false,
            status: null,
            latencyMs,
            checkedAt,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}
