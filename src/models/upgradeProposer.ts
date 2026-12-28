import type {
    AlgorithmUpgradeProposal,
    AllocationRecommendation,
    DailyMarketSnapshot,
    KeywordVelocity,
    LiveActorStats,
    UpgradeProposalPriority,
    UrlHealthCheck,
} from '../types.js';

export interface UpgradeProposerInput {
    snapshots: DailyMarketSnapshot[];
    velocities: KeywordVelocity[];
    allocations: AllocationRecommendation[];
    actorStats: LiveActorStats[];
    webHealth: UrlHealthCheck[];
    activeKeywords?: string[];
    pausedExperimentIds?: string[];
}

const PRIORITY_RANK: Record<UpgradeProposalPriority, number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
};

function slugify(value: string): string {
    const cleaned = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return cleaned || 'item';
}

function inferRepoFromUrl(url: string): string {
    if (url.includes('ai-stack-calc-web')) return 'ai-stack-calc-web';
    if (url.includes('apify-mcp-site-intel')) return 'apify-mcp-site-intel';
    return 'revenue-engine-lab';
}

function inferRepoFromSlug(slug: string): string {
    const trimmed = slug.trim();
    if (!trimmed) return 'revenue-engine-lab';
    const repo = trimmed.includes('/') ? trimmed.split('/').pop()!.trim() : trimmed;
    return repo || 'revenue-engine-lab';
}

/**
 * Generates deterministic algorithm, pricing, and infra upgrade proposals
 * sorted by priority (HIGH -> MEDIUM -> LOW) and ascending id.
 */
export function generateUpgradeProposals(input: UpgradeProposerInput): AlgorithmUpgradeProposal[] {
    const proposals: AlgorithmUpgradeProposal[] = [];
    const activeKeywordSet = new Set(
        (input.activeKeywords ?? []).map((kw) => kw.trim().toLowerCase()).filter(Boolean),
    );
    const pausedIdSet = new Set(
        (input.pausedExperimentIds ?? []).map((id) => id.trim()).filter(Boolean),
    );

    // 1. Down web assets -> HIGH / INFRA_HEALTH
    for (const check of input.webHealth) {
        if (!check.ok) {
            proposals.push({
                id: `infra-web-${slugify(check.url)}`,
                priority: 'HIGH',
                category: 'INFRA_HEALTH',
                title: `Web product health check failed: ${check.url}`,
                evidence: `status=${check.status ?? 'null'}, latencyMs=${check.latencyMs}, error=${check.error ?? 'unknown'}`,
                suggestedAction: `Inspect deployment and restore HTTP 200 availability for ${check.url}.`,
                targetRepo: inferRepoFromUrl(check.url),
            });
        }
    }

    // 2. Unreachable, unpublished, unbuilt, or flagged Apify Actors -> HIGH / INFRA_HEALTH
    for (const actor of input.actorStats) {
        const targetRepo = inferRepoFromSlug(actor.slug);
        if (!actor.ok || !actor.isPublic) {
            proposals.push({
                id: `infra-actor-${slugify(actor.slug)}`,
                priority: 'HIGH',
                category: 'INFRA_HEALTH',
                title: !actor.ok
                    ? `Apify Actor telemetry check failed: ${actor.slug}`
                    : `Apify Actor is not public: ${actor.slug}`,
                evidence: `ok=${actor.ok}, isPublic=${actor.isPublic}${actor.error ? `, error=${actor.error}` : ''}`,
                suggestedAction: `Verify Apify Store visibility and Actor API health for ${actor.slug}.`,
                targetRepo,
            });
            continue;
        }

        if (actor.notice && actor.notice.toUpperCase() !== 'NONE') {
            proposals.push({
                id: `infra-actor-notice-${slugify(actor.slug)}`,
                priority: 'HIGH',
                category: 'INFRA_HEALTH',
                title: `Apify Store notice detected: ${actor.slug}`,
                evidence: `notice=${actor.notice}`,
                suggestedAction: `Review and resolve Apify Store notice on ${actor.slug}.`,
                targetRepo,
            });
        }

        if (actor.totalBuilds !== undefined && actor.totalBuilds <= 0) {
            proposals.push({
                id: `infra-actor-builds-${slugify(actor.slug)}`,
                priority: 'HIGH',
                category: 'INFRA_HEALTH',
                title: `Apify Actor has zero builds: ${actor.slug}`,
                evidence: `totalBuilds=${actor.totalBuilds}`,
                suggestedAction: `Trigger and verify a passing Apify build for ${actor.slug}.`,
                targetRepo,
            });
        }

        if (actor.pricingModel && actor.pricingModel !== 'PAY_PER_EVENT') {
            proposals.push({
                id: `pricing-model-${slugify(actor.slug)}`,
                priority: 'MEDIUM',
                category: 'PRICING_TUNE',
                title: `Unexpected pricing model on ${actor.slug}: ${actor.pricingModel}`,
                evidence: `pricingModel=${actor.pricingModel}`,
                suggestedAction: `Verify Pay-Per-Event pricing configuration for ${actor.slug}.`,
                targetRepo,
            });
        }
    }

    // 3. Portfolio stop-loss -> HIGH / STOP_LOSS (skip already-paused arms)
    for (const alloc of input.allocations) {
        if (alloc.action === 'KILL' && !pausedIdSet.has(alloc.id)) {
            proposals.push({
                id: `stop-loss-${slugify(alloc.id)}`,
                priority: 'HIGH',
                category: 'STOP_LOSS',
                title: `Stop-loss triggered (KILL): ${alloc.name}`,
                evidence: `trials=${alloc.trials}, netPerHour=$${alloc.observedNetPerHourUsd}/hr, ucb1=${alloc.ucb1Score}`,
                suggestedAction: `Pause or retire '${alloc.id}' and reallocate owner hours to SCALE/ITERATE arms.`,
                targetRepo: 'revenue-engine-lab',
            });
        }
    }

    // 4. Strong uncovered niche velocity -> HIGH / NEW_NICHE
    for (const vel of input.velocities) {
        const normalizedKw = vel.keyword.trim().toLowerCase();
        if (activeKeywordSet.has(normalizedKw)) {
            continue;
        }
        const isStrongNiche =
            vel.latestGapScore >= 70 &&
            (vel.momentumSignal === 'ACCELERATING' ||
                (vel.latestGapScore >= 72 && vel.latestTopUsers >= 10_000));

        if (isStrongNiche) {
            proposals.push({
                id: `new-niche-${slugify(vel.keyword)}`,
                priority: 'HIGH',
                category: 'NEW_NICHE',
                title: `New high-gap niche detected: ${vel.keyword}`,
                evidence: `gapScore=${vel.latestGapScore}, momentum=${vel.momentumSignal}, topUsers=${vel.latestTopUsers}`,
                suggestedAction: `Evaluate and prototype a dedicated Actor or calculator targeting '${vel.keyword}'.`,
                targetRepo: 'apify-mcp-site-intel',
            });
        }
    }

    // 5. Growing Actor pricing tune -> MEDIUM / PRICING_TUNE
    for (const actor of input.actorStats) {
        if (actor.ok && actor.totalUsers30Days >= 25) {
            proposals.push({
                id: `pricing-tune-${slugify(actor.slug)}`,
                priority: 'MEDIUM',
                category: 'PRICING_TUNE',
                title: `Tune PPE pricing for active Actor: ${actor.slug}`,
                evidence: `totalUsers30Days=${actor.totalUsers30Days}, totalUsers=${actor.totalUsers}, totalRuns=${actor.totalRuns}`,
                suggestedAction: `Re-run optimizeApifyPpePricing with observed 30-day usage for ${actor.slug}.`,
                targetRepo: inferRepoFromSlug(actor.slug),
            });
        }
    }

    // 6. Insufficient historical snapshots -> LOW / DATA_PIPELINE
    if (input.snapshots.length < 3) {
        proposals.push({
            id: 'data-pipeline-min-snapshots',
            priority: 'LOW',
            category: 'DATA_PIPELINE',
            title: 'Collect at least 3 daily snapshots before tuning weights',
            evidence: `snapshotCount=${input.snapshots.length} (< 3)`,
            suggestedAction: 'Keep daily-market-scan running until >= 3 snapshots accumulate before tuning scoring weights.',
            targetRepo: 'revenue-engine-lab',
        });
    }

    return proposals.sort((a, b) => {
        const rankDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (rankDiff !== 0) return rankDiff;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}
