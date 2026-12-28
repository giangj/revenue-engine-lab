import type {
    AffiliateSensitivityResult,
    AlgorithmUpgradeProposal,
    AllocationRecommendation,
    DailyMarketSnapshot,
    KeywordVelocity,
    LiveActorStats,
    PpeSensitivityResult,
    ScoredOpportunity,
    UrlHealthCheck,
} from '../types.js';

export interface DailyReportParams {
    snapshot: DailyMarketSnapshot;
    velocities: KeywordVelocity[];
    opportunities: ScoredOpportunity[];
    ppeSensitivity: PpeSensitivityResult;
    affiliateSensitivity: AffiliateSensitivityResult;
    allocations: AllocationRecommendation[];
    actorStats?: LiveActorStats[];
    webHealth?: UrlHealthCheck[];
    upgradeProposals?: AlgorithmUpgradeProposal[];
}

export function escapeMdCell(value: unknown): string {
    return String(value ?? '')
        .replace(/\r?\n/g, ' ')
        .replace(/\|/g, '\\|')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

export function renderDailyMarkdownReport(params: DailyReportParams): string {
    const {
        snapshot,
        velocities,
        opportunities,
        ppeSensitivity,
        affiliateSensitivity,
        allocations,
        actorStats,
        webHealth,
        upgradeProposals,
    } = params;

    const velocityByKeyword = new Map(velocities.map((v) => [v.keyword, v]));
    const orderedKeywords = Array.from(
        new Set([...velocities.map((v) => v.keyword), ...snapshot.keywords]),
    );

    const gapRows = orderedKeywords.map((kw) => {
        const vel = velocityByKeyword.get(kw);
        const rep = snapshot.reports.find((r) => r.keyword === kw);
        const gapScore = vel?.latestGapScore ?? rep?.opportunityGapScore ?? 0;
        const gapDelta = vel ? `${vel.gapScoreDelta >= 0 ? '+' : ''}${vel.gapScoreDelta}` : '0';
        const topUsers = vel?.latestTopUsers ?? rep?.topActorUsers ?? 0;
        const velocityPerDay = vel ? `${vel.topUsersVelocityPerDay}/day` : '0/day';
        const signal = vel?.momentumSignal ?? 'BASELINE_ONLY';
        const boost = vel?.velocityBoost ?? 0;
        return `| ${escapeMdCell(kw)} | ${escapeMdCell(gapScore)} | ${escapeMdCell(gapDelta)} | ${escapeMdCell(topUsers)} | ${escapeMdCell(velocityPerDay)} | ${escapeMdCell(signal)} | ${escapeMdCell(boost)} |`;
    });

    const oppRows = opportunities.map(
        (o) =>
            `| ${escapeMdCell(o.id)} | ${escapeMdCell(o.decision)} | ${escapeMdCell(o.compositeScore)} | $${escapeMdCell(o.expectedMonthlyNetUsd)} | ${escapeMdCell(o.paybackMonths ?? '-')} |`,
    );

    const allocRows = allocations.map(
        (a) =>
            `| ${escapeMdCell(a.id)} | ${escapeMdCell(a.action)} | ${escapeMdCell(a.trials)} | $${escapeMdCell(a.observedNetPerHourUsd)}/hr | ${escapeMdCell(a.ucb1Score)} | ${escapeMdCell(a.recommendedHoursSharePct)}% | ${escapeMdCell(a.rationale)} |`,
    );

    const lines: string[] = [
        `# Daily Market & Revenue Report — ${snapshot.date}`,
        '',
        `- **Snapshot Date**: \`${snapshot.date}\``,
        `- **Generated At**: \`${snapshot.generatedAt}\``,
        `- **Tracked Keywords**: ${snapshot.keywords.map(escapeMdCell).join(', ')}`,
        '',
        '## 1. Apify Store Gap & Keyword Velocity',
        '',
        '| Keyword | Gap Score | Gap Delta | Top Users | Velocity | Momentum | Boost |',
        '| :--- | ---: | ---: | ---: | ---: | :--- | ---: |',
        ...gapRows,
        '',
        '## 2. Monte Carlo Sensitivity (P10 / P50 / P90)',
        '',
        `### Apify Pay-Per-Event (${ppeSensitivity.iterations} runs, seed ${ppeSensitivity.seed})`,
        `- **P10 Monthly Net**: $${ppeSensitivity.p10NetUsd}`,
        `- **P50 Monthly Net**: $${ppeSensitivity.p50NetUsd}`,
        `- **P90 Monthly Net**: $${ppeSensitivity.p90NetUsd}`,
        `- **Mean Monthly Net**: $${ppeSensitivity.meanNetUsd}`,
        `- **Prob. Profitable**: ${ppeSensitivity.probProfitablePct}%`,
        '',
        `### SaaS Affiliate Funnel (${affiliateSensitivity.iterations} runs, seed ${affiliateSensitivity.seed})`,
        `- **P10 Month-12 MRR**: $${affiliateSensitivity.p10Month12MrrUsd}`,
        `- **P50 Month-12 MRR**: $${affiliateSensitivity.p50Month12MrrUsd}`,
        `- **P90 Month-12 MRR**: $${affiliateSensitivity.p90Month12MrrUsd}`,
        `- **P50 Cumulative Net**: $${affiliateSensitivity.p50CumulativeNetUsd}`,
        `- **Prob. Positive Net**: ${affiliateSensitivity.probPositiveNetPct}%`,
        '',
        '## 3. Opportunity Ranking',
        '',
        '| ID | Decision | Score | Expected Monthly Net | Payback (mo) |',
        '| :--- | :--- | ---: | ---: | ---: |',
        ...oppRows,
        '',
        '## 4. Portfolio Allocation (UCB1)',
        '',
        '| ID | Action | Trials | Net/Hr | UCB1 | Share | Rationale |',
        '| :--- | :--- | ---: | ---: | ---: | ---: | :--- |',
        ...allocRows,
        '',
    ];

    if (actorStats !== undefined || webHealth !== undefined) {
        lines.push('## 5. Live Assets & Product Telemetry', '');

        if (actorStats !== undefined && actorStats.length > 0) {
            lines.push(
                '### Apify Actors',
                '',
                '| Actor | OK | Public | Pricing | Builds | Users (7d / 30d / Total) | Runs | Rating | Notice | Error |',
                '| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- | :--- |',
                ...actorStats.map(
                    (a) =>
                        `| ${escapeMdCell(a.slug)} | ${a.ok ? 'YES' : 'NO'} | ${a.isPublic ? 'YES' : 'NO'} | ${escapeMdCell(a.pricingModel ?? '-')} | ${escapeMdCell(a.totalBuilds ?? '-')} | ${a.totalUsers7Days} / ${a.totalUsers30Days} / ${a.totalUsers} | ${a.totalRuns} | ${a.reviewRating} | ${escapeMdCell(a.notice ?? '-')} | ${escapeMdCell(a.error ?? '-')} |`,
                ),
                '',
            );
        }

        if (webHealth !== undefined && webHealth.length > 0) {
            lines.push(
                '### Web Products',
                '',
                '| URL | OK | Status | Latency (ms) | Error |',
                '| :--- | :--- | ---: | ---: | :--- |',
                ...webHealth.map(
                    (w) =>
                        `| ${escapeMdCell(w.url)} | ${w.ok ? 'YES' : 'NO'} | ${escapeMdCell(w.status ?? '-')} | ${w.latencyMs} | ${escapeMdCell(w.error ?? '-')} |`,
                ),
                '',
            );
        }

        if ((!actorStats || actorStats.length === 0) && (!webHealth || webHealth.length === 0)) {
            lines.push('No live asset telemetry collected.', '');
        }
    }

    if (upgradeProposals !== undefined) {
        lines.push('## 6. Automated Algorithm Upgrade Proposals', '');

        if (upgradeProposals.length === 0) {
            lines.push('No upgrade proposals triggered.', '');
        } else {
            lines.push(
                '| Priority | Category | ID | Title | Evidence | Action | Target Repo |',
                '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
                ...upgradeProposals.map(
                    (p) =>
                        `| ${escapeMdCell(p.priority)} | ${escapeMdCell(p.category)} | ${escapeMdCell(p.id)} | ${escapeMdCell(p.title)} | ${escapeMdCell(p.evidence)} | ${escapeMdCell(p.suggestedAction)} | ${escapeMdCell(p.targetRepo)} |`,
                ),
                '',
            );
        }
    }

    return lines.join('\n');
}
