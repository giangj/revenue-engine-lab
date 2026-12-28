import type {
    ApifyGapReport,
    DailyMarketSnapshot,
    KeywordVelocity,
    MomentumSignal,
} from '../types.js';

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function calendarDaysBetween(prevDate: string, latestDate: string): number {
    const prevMs = Date.parse(`${prevDate}T00:00:00.000Z`);
    const latestMs = Date.parse(`${latestDate}T00:00:00.000Z`);
    if (!Number.isFinite(prevMs) || !Number.isFinite(latestMs)) {
        return 1;
    }
    return Math.max(1, Math.round((latestMs - prevMs) / 86_400_000));
}

function classifyMomentum(gapScoreDelta: number, topUsersDelta: number, topUsersVelocityPerDay: number): MomentumSignal {
    if ((gapScoreDelta > 0.5 || topUsersVelocityPerDay >= 5) && gapScoreDelta >= -0.5 && topUsersDelta >= 0) {
        return 'ACCELERATING';
    }
    if (gapScoreDelta < -0.5 || topUsersDelta < 0) {
        return 'COOLING';
    }
    return 'STABLE';
}

function computeVelocityBoost(
    signal: MomentumSignal,
    gapScoreDelta: number,
    topUsersVelocityPerDay: number,
): number {
    const raw = round2(clamp(gapScoreDelta * 0.75 + clamp(topUsersVelocityPerDay / 25, -6, 6), -10, 15));
    if (signal === 'ACCELERATING') {
        return Math.max(0.5, raw);
    }
    if (signal === 'COOLING') {
        return Math.min(-0.5, raw);
    }
    return raw;
}

/**
 * Computes per-keyword cross-day growth velocity and momentum scores from historical snapshots.
 * Defensively sorts snapshots chronologically without mutating caller input.
 */
export function computeKeywordVelocities(snapshots: DailyMarketSnapshot[]): KeywordVelocity[] {
    if (snapshots.length === 0) {
        return [];
    }

    const sortedSnapshots = [...snapshots].sort(
        (a, b) => a.date.localeCompare(b.date) || a.generatedAt.localeCompare(b.generatedAt),
    );

    const byKeyword = new Map<string, Array<{ date: string; report: ApifyGapReport }>>();
    for (const snapshot of sortedSnapshots) {
        for (const report of snapshot.reports) {
            const list = byKeyword.get(report.keyword) ?? [];
            list.push({ date: snapshot.date, report });
            byKeyword.set(report.keyword, list);
        }
    }

    const results: KeywordVelocity[] = [];
    for (const [keyword, entries] of byKeyword.entries()) {
        const latest = entries[entries.length - 1];
        const latestGapScore = round2(latest.report.opportunityGapScore);
        const latestTopUsers = latest.report.topActorUsers;

        if (entries.length === 1) {
            results.push({
                keyword,
                snapshotCount: 1,
                latestDate: latest.date,
                previousDate: null,
                daysBetween: 0,
                latestGapScore,
                gapScoreDelta: 0,
                latestTopUsers,
                topUsersDelta: 0,
                topUsersVelocityPerDay: 0,
                momentumSignal: 'BASELINE_ONLY',
                velocityBoost: 0,
            });
            continue;
        }

        const prev = entries[entries.length - 2];
        const daysBetween = calendarDaysBetween(prev.date, latest.date);
        const gapScoreDelta = round2(latest.report.opportunityGapScore - prev.report.opportunityGapScore);
        const topUsersDelta = latest.report.topActorUsers - prev.report.topActorUsers;
        const topUsersVelocityPerDay = round2(topUsersDelta / daysBetween);
        const momentumSignal = classifyMomentum(gapScoreDelta, topUsersDelta, topUsersVelocityPerDay);
        const velocityBoost = computeVelocityBoost(momentumSignal, gapScoreDelta, topUsersVelocityPerDay);

        results.push({
            keyword,
            snapshotCount: entries.length,
            latestDate: latest.date,
            previousDate: prev.date,
            daysBetween,
            latestGapScore,
            gapScoreDelta,
            latestTopUsers,
            topUsersDelta,
            topUsersVelocityPerDay,
            momentumSignal,
            velocityBoost,
        });
    }

    return results.sort(
        (a, b) => b.latestGapScore + b.velocityBoost - (a.latestGapScore + a.velocityBoost),
    );
}
