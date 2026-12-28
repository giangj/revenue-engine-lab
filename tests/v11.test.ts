import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    createSeededRng,
    runAffiliateSensitivity,
    runPpeSensitivity,
} from '../src/models/sensitivity.js';
import { computeKeywordVelocities } from '../src/models/velocityTracker.js';
import { renderDailyMarkdownReport } from '../src/reports/dailyReport.js';
import {
    assertValidSnapshotDate,
    listSnapshotDates,
    loadSnapshots,
    resolveSnapshotPath,
    saveDailySnapshot,
} from '../src/storage/snapshotStore.js';
import type {
    AllocationRecommendation,
    ApifyGapReport,
    DailyMarketSnapshot,
    ScoredOpportunity,
} from '../src/types.js';

const REPO_ROOT = process.cwd();

function makeGapReport(
    keyword: string,
    scannedAt: string,
    opportunityGapScore: number,
    topActorUsers: number,
): ApifyGapReport {
    return {
        keyword,
        scannedAt,
        totalActors: 12,
        sampledActors: 5,
        topActorUsers,
        medianUsers: Math.round(topActorUsers / 4),
        ppeSharePct: 60,
        opportunityGapScore,
        topActors: [
            {
                id: `${keyword}-top`,
                username: 'apify',
                name: `${keyword}-actor`,
                title: `${keyword} Actor`,
                totalUsers: topActorUsers,
                pricingModel: 'PAY_PER_EVENT',
            },
        ],
    };
}

function makeSnapshot(
    date: string,
    reports: ApifyGapReport[],
    generatedAt = `${date}T02:00:00.000Z`,
): DailyMarketSnapshot {
    return {
        date,
        generatedAt,
        keywords: reports.map((r) => r.keyword),
        reports,
    };
}

describe('snapshotStore (AC1 & AC2)', () => {
    const tempDirs: string[] = [];

    function createTempDir(): string {
        const dir = mkdtempSync(path.join(tmpdir(), 'rel-v11-'));
        tempDirs.push(dir);
        return dir;
    }

    afterEach(() => {
        while (tempDirs.length > 0) {
            const dir = tempDirs.pop();
            if (dir) {
                rmSync(dir, { recursive: true, force: true });
            }
        }
    });

    it('AC1: accepts valid snapshot dates and rejects path traversal and impossible calendar dates', () => {
        const baseDir = createTempDir();

        expect(assertValidSnapshotDate('2026-12-28')).toBe('2026-12-28');
        expect(assertValidSnapshotDate('2024-02-29')).toBe('2024-02-29');

        const resolved = resolveSnapshotPath(baseDir, '2026-12-28');
        expect(resolved).toBe(path.join(path.resolve(baseDir), '2026-12-28.json'));

        const invalidInputs = [
            '../secret',
            '2026-12-28/../../x',
            '2026-12-28\\evil',
            '2026-02-30',
            '2026-02-29',
            '2026-13-01',
            '2026-00-10',
            '2026-04-31',
            '2026-12-28.json',
            '',
        ];

        for (const bad of invalidInputs) {
            expect(() => assertValidSnapshotDate(bad)).toThrow();
            expect(() => resolveSnapshotPath(baseDir, bad)).toThrow();
        }
    });

    it('AC2: handles missing dirs, ignores junk files, and loads out-of-order snapshots sorted ascending', () => {
        const baseDir = createTempDir();
        const missingDir = path.join(baseDir, 'does-not-exist');
        expect(listSnapshotDates(missingDir)).toEqual([]);
        expect(loadSnapshots(missingDir)).toEqual([]);

        const storeDir = path.join(baseDir, 'nested', 'snapshots');
        const dec30 = makeSnapshot('2026-12-30', [makeGapReport('mcp', '2026-12-30T02:00:00.000Z', 82, 1600)]);
        const dec28 = makeSnapshot('2026-12-28', [makeGapReport('mcp', '2026-12-28T02:00:00.000Z', 74, 1000)]);
        const dec29 = makeSnapshot('2026-12-29', [makeGapReport('mcp', '2026-12-29T02:00:00.000Z', 78, 1300)]);

        const savedPath = saveDailySnapshot(storeDir, dec30);
        expect(savedPath).toBe(path.join(path.resolve(storeDir), '2026-12-30.json'));
        saveDailySnapshot(storeDir, dec28);
        saveDailySnapshot(storeDir, dec29);

        // Non-matching junk files and invalid calendar dates must be ignored
        writeFileSync(path.join(storeDir, 'notes.txt'), 'ignore me', 'utf8');
        writeFileSync(path.join(storeDir, 'latest.json'), '{}', 'utf8');
        writeFileSync(path.join(storeDir, '2026-02-30.json'), '{}', 'utf8');

        expect(listSnapshotDates(storeDir)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);

        const loaded = loadSnapshots(storeDir);
        expect(loaded.map((s) => s.date)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
        expect(loaded[0].reports[0].topActorUsers).toBe(1000);
        expect(loaded[2].reports[0].topActorUsers).toBe(1600);
    });
});

describe('velocityTracker (AC3 & AC4)', () => {
    it('AC3: returns [] for 0 snapshots and BASELINE_ONLY with finite fields for 1 snapshot', () => {
        expect(computeKeywordVelocities([])).toEqual([]);

        const single = makeSnapshot('2026-12-28', [
            makeGapReport('llms', '2026-12-28T02:00:00.000Z', 81.5, 25_000),
            makeGapReport('mcp', '2026-12-28T02:00:00.000Z', 76.2, 4_200),
        ]);

        const velocities = computeKeywordVelocities([single]);
        expect(velocities).toHaveLength(2);

        for (const v of velocities) {
            expect(v.snapshotCount).toBe(1);
            expect(v.momentumSignal).toBe('BASELINE_ONLY');
            expect(v.previousDate).toBeNull();
            expect(v.daysBetween).toBe(0);
            expect(v.gapScoreDelta).toBe(0);
            expect(v.topUsersDelta).toBe(0);
            expect(v.topUsersVelocityPerDay).toBe(0);
            expect(v.velocityBoost).toBe(0);
            expect(Number.isFinite(v.latestGapScore)).toBe(true);
            expect(Number.isFinite(v.latestTopUsers)).toBe(true);
        }
    });

    it('AC4: handles unsorted multi-day snapshots without mutating input, classifies ACCELERATING vs COOLING, and handles same-day duplicates', () => {
        const dec30 = makeSnapshot('2026-12-30', [
            makeGapReport('mcp', '2026-12-30T02:00:00.000Z', 72, 1500),
            makeGapReport('saturated', '2026-12-30T02:00:00.000Z', 65, 1800),
        ]);
        const dec28 = makeSnapshot('2026-12-28', [
            makeGapReport('mcp', '2026-12-28T02:00:00.000Z', 60, 1000),
            makeGapReport('saturated', '2026-12-28T02:00:00.000Z', 80, 2000),
        ]);
        const input = [dec30, dec28];
        const snapshotOrderBefore = input.map((s) => s.date);

        const velocities = computeKeywordVelocities(input);
        expect(input.map((s) => s.date)).toEqual(snapshotOrderBefore);

        const accelerating = velocities.find((v) => v.keyword === 'mcp');
        const cooling = velocities.find((v) => v.keyword === 'saturated');
        expect(accelerating).toBeDefined();
        expect(cooling).toBeDefined();

        expect(accelerating!.snapshotCount).toBe(2);
        expect(accelerating!.previousDate).toBe('2026-12-28');
        expect(accelerating!.latestDate).toBe('2026-12-30');
        expect(accelerating!.daysBetween).toBe(2);
        expect(accelerating!.gapScoreDelta).toBe(12);
        expect(accelerating!.topUsersDelta).toBe(500);
        expect(accelerating!.topUsersVelocityPerDay).toBe(250);
        expect(accelerating!.momentumSignal).toBe('ACCELERATING');
        expect(accelerating!.velocityBoost).toBeGreaterThan(0);
        expect(accelerating!.velocityBoost).toBeLessThanOrEqual(15);

        expect(cooling!.momentumSignal).toBe('COOLING');
        expect(cooling!.velocityBoost).toBeGreaterThanOrEqual(-10);
        expect(cooling!.velocityBoost).toBeLessThan(0);

        for (let i = 1; i < velocities.length; i++) {
            const prevScore = velocities[i - 1].latestGapScore + velocities[i - 1].velocityBoost;
            const currScore = velocities[i].latestGapScore + velocities[i].velocityBoost;
            expect(prevScore).toBeGreaterThanOrEqual(currScore);
        }

        // Same-day duplicate dates must clamp daysBetween >= 1 and avoid NaN/Infinity
        const sameDayA = makeSnapshot(
            '2026-12-28',
            [makeGapReport('sitemap', '2026-12-28T01:00:00.000Z', 70, 500)],
            '2026-12-28T01:00:00.000Z',
        );
        const sameDayB = makeSnapshot(
            '2026-12-28',
            [makeGapReport('sitemap', '2026-12-28T09:00:00.000Z', 74, 560)],
            '2026-12-28T09:00:00.000Z',
        );
        const sameDayResult = computeKeywordVelocities([sameDayA, sameDayB]);
        expect(sameDayResult).toHaveLength(1);
        expect(sameDayResult[0].daysBetween).toBeGreaterThanOrEqual(1);
        expect(Number.isFinite(sameDayResult[0].topUsersVelocityPerDay)).toBe(true);
        expect(Number.isFinite(sameDayResult[0].velocityBoost)).toBe(true);
    });
});

describe('sensitivity (AC5)', () => {
    const basePpe = {
        actorName: 'apify-mcp-site-intel',
        eventName: 'site-audit',
        monthlyTotalEvents: 50_000,
        referencePriceUsd: 0.01,
        paidUserShare: 0.35,
        platformCostPerEventUsd: 0.001,
        priceElasticity: 0.6,
    };

    const baseAffiliate = {
        name: 'ai-stack-calc-web',
        months: 12,
        month1OrganicVisits: 1200,
        monthlyGrowthRate: 0.2,
        proprietaryUtilityScore: 85,
        toolToLinkCtr: 0.06,
        trialSignupRate: 0.15,
        trialToPaidRate: 0.2,
        avgMonthlyPlanUsd: 49,
        recurringCommissionRate: 0.3,
        monthlyChurnRate: 0.06,
        monthlyFixedCostUsd: 20,
    };

    it('AC5: deterministic PRNG & deep-equal seeded Monte Carlo with sorted percentiles and clamped iterations', () => {
        const rngA = createSeededRng(20261228);
        const rngB = createSeededRng(20261228);
        const seqA = Array.from({ length: 10 }, () => rngA());
        const seqB = Array.from({ length: 10 }, () => rngB());
        expect(seqA).toEqual(seqB);
        for (const n of seqA) {
            expect(n).toBeGreaterThanOrEqual(0);
            expect(n).toBeLessThan(1);
        }

        const ppe1 = runPpeSensitivity(basePpe, { iterations: 250, seed: 42, variancePct: 0.3 });
        const ppe2 = runPpeSensitivity(basePpe, { iterations: 250, seed: 42, variancePct: 0.3 });
        expect(ppe1).toEqual(ppe2);
        expect(ppe1.p10NetUsd).toBeLessThanOrEqual(ppe1.p50NetUsd);
        expect(ppe1.p50NetUsd).toBeLessThanOrEqual(ppe1.p90NetUsd);
        expect(ppe1.probProfitablePct).toBeGreaterThanOrEqual(0);
        expect(ppe1.probProfitablePct).toBeLessThanOrEqual(100);

        const aff1 = runAffiliateSensitivity(baseAffiliate, { iterations: 250, seed: 42, variancePct: 0.3 });
        const aff2 = runAffiliateSensitivity(baseAffiliate, { iterations: 250, seed: 42, variancePct: 0.3 });
        expect(aff1).toEqual(aff2);
        expect(aff1.p10Month12MrrUsd).toBeLessThanOrEqual(aff1.p50Month12MrrUsd);
        expect(aff1.p50Month12MrrUsd).toBeLessThanOrEqual(aff1.p90Month12MrrUsd);
        expect(aff1.probPositiveNetPct).toBeGreaterThanOrEqual(0);
        expect(aff1.probPositiveNetPct).toBeLessThanOrEqual(100);

        const ppeMin = runPpeSensitivity(basePpe, { iterations: 5, seed: 7 });
        const ppeMax = runPpeSensitivity(basePpe, { iterations: 999_999, seed: 7 });
        expect(ppeMin.iterations).toBe(100);
        expect(ppeMax.iterations).toBe(20_000);

        const affMin = runAffiliateSensitivity(baseAffiliate, { iterations: 5, seed: 7 });
        const affMax = runAffiliateSensitivity(baseAffiliate, { iterations: 999_999, seed: 7 });
        expect(affMin.iterations).toBe(100);
        expect(affMax.iterations).toBe(20_000);
    });
});

describe('dailyReport (AC6)', () => {
    it('AC6: renders snapshot date, all keywords, P10/P50/P90 figures, and UCB1 actions', () => {
        const snapshot = makeSnapshot('2026-12-28', [
            makeGapReport('llms', '2026-12-28T02:00:00.000Z', 82.4, 25_000),
            makeGapReport('mcp', '2026-12-28T02:00:00.000Z', 77.1, 4_200),
            makeGapReport('sitemap', '2026-12-28T02:00:00.000Z', 69.5, 1_800),
        ]);
        const velocities = computeKeywordVelocities([snapshot]);

        const opportunities: ScoredOpportunity[] = [
            {
                id: 'apify-mcp-site-intel',
                name: 'Apify MCP Site Intel',
                category: 'apify-actor',
                decision: 'BUILD_FIRST',
                compositeScore: 84.5,
                expectedMonthlyNetUsd: 420,
                paybackMonths: 0,
                reasons: ['Strong MCP demand'],
                productRepoUrl: 'https://github.com/giangj/apify-mcp-site-intel',
            },
        ];

        const ppeSensitivity = {
            iterations: 1000,
            seed: 20261228,
            p10NetUsd: 95.12,
            p50NetUsd: 140.5,
            p90NetUsd: 198.75,
            meanNetUsd: 142.3,
            probProfitablePct: 99.4,
        };

        const affiliateSensitivity = {
            iterations: 1000,
            seed: 20261228,
            p10Month12MrrUsd: 310.25,
            p50Month12MrrUsd: 620.8,
            p90Month12MrrUsd: 1120.4,
            p50CumulativeNetUsd: 2450.0,
            probPositiveNetPct: 96.2,
        };

        const allocations: AllocationRecommendation[] = [
            {
                id: 'exp-scale',
                name: 'Apify MCP Site Intel',
                repoUrl: null,
                trials: 6,
                observedNetPerHourUsd: 55,
                ucb1Score: 72,
                action: 'SCALE',
                recommendedHoursSharePct: 65,
                rationale: 'Top UCB1 arm',
            },
            {
                id: 'exp-iterate',
                name: 'AI Stack Calc Web',
                repoUrl: null,
                trials: 3,
                observedNetPerHourUsd: 22,
                ucb1Score: 48,
                action: 'ITERATE',
                recommendedHoursSharePct: 35,
                rationale: 'Growing funnel',
            },
            {
                id: 'exp-kill',
                name: 'Thin Content Site',
                repoUrl: null,
                trials: 8,
                observedNetPerHourUsd: -5,
                ucb1Score: -1,
                action: 'KILL',
                recommendedHoursSharePct: 0,
                rationale: 'Negative net return',
            },
        ];

        const markdown = renderDailyMarkdownReport({
            snapshot,
            velocities,
            opportunities,
            ppeSensitivity,
            affiliateSensitivity,
            allocations,
        });

        expect(markdown).toContain('2026-12-28');
        for (const kw of snapshot.keywords) {
            expect(markdown).toContain(kw);
        }
        expect(markdown).toMatch(/P10/i);
        expect(markdown).toMatch(/P50/i);
        expect(markdown).toMatch(/P90/i);
        expect(markdown).toContain('95.12');
        expect(markdown).toContain('620.8');
        expect(markdown).toContain('SCALE');
        expect(markdown).toContain('ITERATE');
        expect(markdown).toContain('KILL');
    });
});

describe('automation & workspace artifacts (AC7 & AC8)', () => {
    it('AC7: daily-market-scan workflow triggers daily cron, runs tests before snapshot, and stages only snapshots and report', () => {
        const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'daily-market-scan.yml');
        const yml = readFileSync(workflowPath, 'utf8');

        expect(yml).toContain("cron: '0 2 * * *'");
        expect(yml).toContain('workflow_dispatch');
        expect(yml).toContain('contents: write');
        expect(yml).toContain('npm test');
        expect(yml).toContain('npm run snapshot:daily');
        expect(yml.indexOf('npm test')).toBeLessThan(yml.indexOf('npm run snapshot:daily'));
        expect(yml).toContain('data/snapshots');
        expect(yml).toContain('reports/latest-daily-report.md');
        expect(yml).not.toMatch(/git\s+add\s+(\.|-A|--all)(\s|$)/);
    });

    it('AC8: revenue-engine.code-workspace is valid JSON referencing the three multi-root folders', () => {
        const workspacePath = path.join(REPO_ROOT, 'revenue-engine.code-workspace');
        const raw = readFileSync(workspacePath, 'utf8');
        const parsed = JSON.parse(raw) as { folders?: Array<{ path: string }> };

        expect(Array.isArray(parsed.folders)).toBe(true);
        const paths = parsed.folders!.map((f) => f.path);
        expect(paths).toContain('.');
        expect(paths).toContain('../apify-mcp-site-intel');
        expect(paths).toContain('../ai-stack-calc-web');
    });
});
