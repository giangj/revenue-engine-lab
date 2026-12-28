import type { ApifyGapReport, ApifyStoreActorSummary } from '../types.js';

export type JsonFetcher = (url: string) => Promise<unknown>;

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 500;

export interface ScanKeywordOptions {
    maxRetries?: number;
    retryDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const defaultJsonFetcher: JsonFetcher = async (url) => {
    const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
        headers: {
            'User-Agent': 'revenue-engine-lab/1.2 (+https://github.com/giangj/revenue-engine-lab)',
            Accept: 'application/json',
        },
    });
    if (!res.ok) {
        throw new Error(`Apify Store API HTTP ${res.status} for ${url}`);
    }
    return res.json();
};

function median(values: number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function clamp(v: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, v));
}

function round1(v: number): number {
    return Math.round(v * 10) / 10;
}

/**
 * Computes an opportunity gap score (0-100): high user demand on top Actors +
 * low total competition + strong Pay-Per-Event adoption => high gap score.
 */
export function computeGapScore(totalActors: number, topActorUsers: number, ppeSharePct: number): number {
    const demandSignal = Math.min(1, Math.log10(Math.max(10, topActorUsers)) / 5); // 100k users => 1.0
    const competitionPenalty = Math.min(1, totalActors / 150); // >=150 direct actors => saturated
    const ppeBonus = Math.min(1, ppeSharePct / 100);

    const raw = demandSignal * 45 + (1 - competitionPenalty) * 40 + ppeBonus * 15;
    return round1(clamp(raw, 0, 100));
}

interface RawApifyResponse {
    data?: {
        total?: number;
        items?: Array<{
            id?: string;
            username?: string;
            name?: string;
            title?: string;
            stats?: { totalUsers?: number };
            currentPricingInfo?: { pricingModel?: string };
        }>;
    };
}

/**
 * Read-only scanner querying the public Apify Store v2 endpoint.
 */
export async function scanApifyStoreKeyword(
    keyword: string,
    limit = 20,
    fetcher: JsonFetcher = defaultJsonFetcher,
    options: ScanKeywordOptions = {},
): Promise<ApifyGapReport> {
    const cleanKeyword = keyword.trim();
    if (!cleanKeyword) {
        throw new Error('Keyword cannot be empty.');
    }

    const maxRetries =
        typeof options.maxRetries === 'number' && Number.isFinite(options.maxRetries)
            ? Math.max(0, Math.trunc(options.maxRetries))
            : DEFAULT_MAX_RETRIES;
    const retryDelayMs =
        typeof options.retryDelayMs === 'number' && Number.isFinite(options.retryDelayMs)
            ? Math.max(0, options.retryDelayMs)
            : DEFAULT_RETRY_DELAY_MS;
    const sleep = options.sleep ?? defaultSleep;

    const url = `https://api.apify.com/v2/store?limit=${encodeURIComponent(String(limit))}&search=${encodeURIComponent(cleanKeyword)}`;

    let payload: RawApifyResponse | undefined;
    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
        try {
            payload = (await fetcher(url)) as RawApifyResponse;
            break;
        } catch (err) {
            if (attempt > maxRetries) {
                throw err;
            }
            await sleep(retryDelayMs * attempt);
        }
    }

    const items = payload?.data?.items ?? [];
    const totalActors = payload?.data?.total ?? items.length;

    const summaries: ApifyStoreActorSummary[] = items.map((item) => ({
        id: item.id ?? '',
        username: item.username ?? 'unknown',
        name: item.name ?? 'unknown',
        title: item.title ?? '',
        totalUsers: Number(item.stats?.totalUsers ?? 0),
        pricingModel: item.currentPricingInfo?.pricingModel ?? 'UNKNOWN',
    }));

    const userCounts = summaries.map((s) => s.totalUsers);
    const topActorUsers = userCounts.length > 0 ? Math.max(...userCounts) : 0;
    const medianUsers = Math.round(median(userCounts));
    const ppeCount = summaries.filter((s) => s.pricingModel === 'PAY_PER_EVENT').length;
    const ppeSharePct = summaries.length > 0 ? round1((ppeCount / summaries.length) * 100) : 0;

    return {
        keyword: cleanKeyword,
        scannedAt: new Date().toISOString(),
        totalActors,
        sampledActors: summaries.length,
        topActorUsers,
        medianUsers,
        ppeSharePct,
        opportunityGapScore: computeGapScore(totalActors, topActorUsers, ppeSharePct),
        topActors: summaries.slice(0, 5),
    };
}
