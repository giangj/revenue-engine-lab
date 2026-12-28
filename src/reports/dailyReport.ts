import type {
    AffiliateSensitivityResult,
    AllocationRecommendation,
    DailyMarketSnapshot,
    KeywordVelocity,
    PpeSensitivityResult,
    ScoredOpportunity,
} from '../types.js';

export interface DailyReportParams {
    snapshot: DailyMarketSnapshot;
    velocities: KeywordVelocity[];
    opportunities: ScoredOpportunity[];
    ppeSensitivity: PpeSensitivityResult;
    affiliateSensitivity: AffiliateSensitivityResult;
    allocations: AllocationRecommendation[];
}

export function renderDailyMarkdownReport(params: DailyReportParams): string {
    const {
        snapshot,
        velocities,
        opportunities,
        ppeSensitivity,
        affiliateSensitivity,
        allocations,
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
        return `| ${kw} | ${gapScore} | ${gapDelta} | ${topUsers} | ${velocityPerDay} | ${signal} | ${boost} |`;
    });

    const oppRows = opportunities.map(
        (o) =>
            `| ${o.id} | ${o.decision} | ${o.compositeScore} | $${o.expectedMonthlyNetUsd} | ${o.paybackMonths ?? '-'} |`,
    );

    const allocRows = allocations.map(
        (a) =>
            `| ${a.id} | ${a.action} | ${a.trials} | $${a.observedNetPerHourUsd}/hr | ${a.ucb1Score} | ${a.recommendedHoursSharePct}% | ${a.rationale} |`,
    );

    return [
        `# Daily Market & Revenue Report — ${snapshot.date}`,
        '',
        `- **Snapshot Date**: \`${snapshot.date}\``,
        `- **Generated At**: \`${snapshot.generatedAt}\``,
        `- **Tracked Keywords**: ${snapshot.keywords.join(', ')}`,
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
    ].join('\n');
}
