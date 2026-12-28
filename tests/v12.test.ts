import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyRevenueToPortfolio, parseRevenueCsv } from '../src/importers/revenueCsvImporter.js';
import { runAffiliateSensitivity, runPpeSensitivity } from '../src/models/sensitivity.js';
import { generateUpgradeProposals } from '../src/models/upgradeProposer.js';
import { renderDailyMarkdownReport } from '../src/reports/dailyReport.js';
import { scanApifyStoreKeyword } from '../src/scanners/apifyStoreScanner.js';
import { checkUrlHealth, fetchApifyActorStats } from '../src/scanners/liveAssetsScanner.js';
import type {
    AllocationRecommendation,
    ApifyGapReport,
    DailyMarketSnapshot,
    KeywordVelocity,
    LiveActorStats,
    PortfolioExperiment,
    ScoredOpportunity,
    UrlHealthCheck,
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
        totalActors: 10,
        sampledActors: 5,
        topActorUsers,
        medianUsers: Math.round(topActorUsers / 4),
        ppeSharePct: 60,
        opportunityGapScore,
        topActors: [],
    };
}

function makeSnapshot(date: string, keywords = ['mcp']): DailyMarketSnapshot {
    return {
        date,
        generatedAt: `${date}T02:00:00.000Z`,
        keywords,
        reports: keywords.map((kw) => makeGapReport(kw, `${date}T02:00:00.000Z`, 75, 5000)),
    };
}

function makeVelocity(overrides: Partial<KeywordVelocity> & { keyword: string }): KeywordVelocity {
    return {
        snapshotCount: 3,
        latestDate: '2026-12-28',
        previousDate: '2026-12-27',
        daysBetween: 1,
        latestGapScore: 65,
        gapScoreDelta: 0,
        latestTopUsers: 1000,
        topUsersDelta: 0,
        topUsersVelocityPerDay: 0,
        momentumSignal: 'STABLE',
        velocityBoost: 0,
        ...overrides,
    };
}

function extractRunBlocks(yml: string): string[] {
    const lines = yml.split(/\r?\n/);
    const blocks: string[] = [];

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const match = line.match(/^(\s*)(?:-\s*)?run:\s*(.*)$/);
        if (!match) continue;

        const baseIndent = match[1].length + (line.includes('- run:') ? 2 : 0);
        const rhs = match[2].trim();

        if (rhs === '|' || rhs === '|-' || rhs === '>' || rhs === '>-') {
            const collected: string[] = [];
            for (let j = i + 1; j < lines.length; j++) {
                const sub = lines[j];
                if (sub.trim() === '') {
                    collected.push('');
                    continue;
                }
                const subIndent = sub.match(/^(\s*)/)?.[1].length ?? 0;
                if (subIndent <= baseIndent) {
                    break;
                }
                collected.push(sub);
            }
            blocks.push(collected.join('\n'));
        } else {
            blocks.push(rhs);
        }
    }

    return blocks;
}

describe('AC1: apifyStoreScanner retries & backoff', () => {
    it('retries transient failures up to maxRetries using injected sleep and succeeds on later attempt', async () => {
        let attempts = 0;
        const recordedDelays: number[] = [];

        const fetcher = async () => {
            attempts += 1;
            if (attempts < 3) {
                throw new Error(`Transient HTTP 503 #${attempts}`);
            }
            return {
                data: {
                    total: 2,
                    items: [
                        {
                            id: 'a1',
                            username: 'apify',
                            name: 'mcp-server',
                            title: 'MCP Server',
                            stats: { totalUsers: 1200 },
                            currentPricingInfo: { pricingModel: 'PAY_PER_EVENT' },
                        },
                    ],
                },
            };
        };

        const sleepStub = async (ms: number) => {
            recordedDelays.push(ms);
        };

        const report = await scanApifyStoreKeyword('mcp', 10, fetcher, {
            maxRetries: 2,
            retryDelayMs: 500,
            sleep: sleepStub,
        });

        expect(attempts).toBe(3);
        expect(recordedDelays).toEqual([500, 1000]);
        expect(report.keyword).toBe('mcp');
        expect(report.topActorUsers).toBe(1200);
    });

    it('throws the final error after exhausting maxRetries', async () => {
        let attempts = 0;
        const recordedDelays: number[] = [];

        const failingFetcher = async () => {
            attempts += 1;
            throw new Error(`Permanent failure #${attempts}`);
        };

        const sleepStub = async (ms: number) => {
            recordedDelays.push(ms);
        };

        await expect(
            scanApifyStoreKeyword('mcp', 10, failingFetcher, {
                maxRetries: 2,
                retryDelayMs: 250,
                sleep: sleepStub,
            }),
        ).rejects.toThrow('Permanent failure #3');

        expect(attempts).toBe(3);
        expect(recordedDelays).toEqual([250, 500]);
    });
});

describe('AC2: liveAssetsScanner (fetchApifyActorStats & checkUrlHealth)', () => {
    it('parses Apify v2 Actor JSON and returns ok: false without throwing on network error', async () => {
        let requestedUrl = '';
        const stats = await fetchApifyActorStats('maroon_jumpstart/apify-mcp-site-intel', async (url) => {
            requestedUrl = url;
            return {
                data: {
                    isPublic: true,
                    notice: 'NONE',
                    pricingInfos: [{ pricingModel: 'PAY_PER_EVENT' }],
                    stats: {
                        totalBuilds: 3,
                        totalUsers: 420,
                        totalUsers7Days: 35,
                        totalUsers30Days: 110,
                        totalRuns: 3900,
                        bookmarkCount: 18,
                        actorReviewRating: 4.9,
                        lastRunStartedAt: '2026-12-28T01:00:00.000Z',
                    },
                },
            };
        });

        expect(requestedUrl).toBe('https://api.apify.com/v2/acts/maroon_jumpstart~apify-mcp-site-intel');
        expect(stats.ok).toBe(true);
        expect(stats.slug).toBe('maroon_jumpstart/apify-mcp-site-intel');
        expect(stats.isPublic).toBe(true);
        expect(stats.pricingModel).toBe('PAY_PER_EVENT');
        expect(stats.totalBuilds).toBe(3);
        expect(stats.notice).toBeNull();
        expect(stats.totalUsers).toBe(420);
        expect(stats.totalUsers7Days).toBe(35);
        expect(stats.totalUsers30Days).toBe(110);
        expect(stats.totalRuns).toBe(3900);
        expect(stats.bookmarkCount).toBe(18);
        expect(stats.reviewRating).toBe(4.9);
        expect(stats.lastRunStartedAt).toBe('2026-12-28T01:00:00.000Z');
        expect(stats.error).toBeNull();

        const failed = await fetchApifyActorStats('maroon_jumpstart/apify-mcp-site-intel', async () => {
            throw new Error('ECONNRESET');
        });
        expect(failed.ok).toBe(false);
        expect(failed.isPublic).toBe(false);
        expect(failed.error).toContain('ECONNRESET');
    });

    it('checkUrlHealth handles HTTP 200, network errors, and rejects non-HTTP URLs without throwing', async () => {
        const okRes = await checkUrlHealth('https://giangj.github.io/ai-stack-calc-web/', async () => ({
            ok: true,
            status: 200,
        }));
        expect(okRes.ok).toBe(true);
        expect(okRes.status).toBe(200);
        expect(okRes.latencyMs).toBeGreaterThanOrEqual(0);
        expect(okRes.error).toBeNull();

        const errRes = await checkUrlHealth('https://giangj.github.io/ai-stack-calc-web/', async () => {
            throw new Error('DNS lookup failed');
        });
        expect(errRes.ok).toBe(false);
        expect(errRes.status).toBeNull();
        expect(errRes.error).toContain('DNS lookup failed');

        let calledForUnsafeUrl = false;
        const nonHttpRes = await checkUrlHealth('file:///etc/passwd', async () => {
            calledForUnsafeUrl = true;
            return { ok: true, status: 200 };
        });
        expect(calledForUnsafeUrl).toBe(false);
        expect(nonHttpRes.ok).toBe(false);
        expect(nonHttpRes.status).toBeNull();
        expect(nonHttpRes.error).toBeTruthy();
    });
});

describe('AC3: upgradeProposer deterministic rules & sorting', () => {
    it('emits HIGH/MEDIUM/LOW proposals accurately, skips covered activeKeywords case-insensitively, and sorts deterministically', () => {
        const proposals = generateUpgradeProposals({
            snapshots: [makeSnapshot('2026-12-27'), makeSnapshot('2026-12-28')], // < 3 => LOW/DATA_PIPELINE
            velocities: [
                makeVelocity({
                    keyword: 'MCP',
                    latestGapScore: 84,
                    momentumSignal: 'ACCELERATING',
                    latestTopUsers: 12_000,
                }),
                makeVelocity({
                    keyword: 'agent-eval',
                    latestGapScore: 76,
                    momentumSignal: 'ACCELERATING',
                    latestTopUsers: 3_500,
                }),
                makeVelocity({
                    keyword: 'browser-use',
                    latestGapScore: 73,
                    momentumSignal: 'STABLE',
                    latestTopUsers: 15_000,
                }),
            ],
            allocations: [
                {
                    id: 'thin-site',
                    name: 'Thin Site',
                    repoUrl: null,
                    trials: 8,
                    observedNetPerHourUsd: -5,
                    ucb1Score: -1,
                    action: 'KILL',
                    recommendedHoursSharePct: 0,
                    rationale: 'Negative return',
                },
            ],
            actorStats: [
                {
                    slug: 'user/published-growing',
                    ok: true,
                    isPublic: true,
                    totalUsers: 200,
                    totalUsers7Days: 10,
                    totalUsers30Days: 30,
                    totalRuns: 500,
                    bookmarkCount: 5,
                    reviewRating: 4.8,
                    lastRunStartedAt: '2026-12-28T00:00:00.000Z',
                    checkedAt: '2026-12-28T02:00:00.000Z',
                    error: null,
                },
                {
                    slug: 'user/unpublished-actor',
                    ok: true,
                    isPublic: false,
                    totalUsers: 5,
                    totalUsers7Days: 0,
                    totalUsers30Days: 2,
                    totalRuns: 10,
                    bookmarkCount: 0,
                    reviewRating: 0,
                    lastRunStartedAt: null,
                    checkedAt: '2026-12-28T02:00:00.000Z',
                    error: null,
                },
            ],
            webHealth: [
                {
                    url: 'https://giangj.github.io/ai-stack-calc-web/',
                    ok: false,
                    status: 503,
                    latencyMs: 120,
                    checkedAt: '2026-12-28T02:00:00.000Z',
                    error: 'HTTP 503',
                },
            ],
            activeKeywords: ['mcp'], // case-insensitive match should skip 'MCP'
        });

        const categories = proposals.map((p) => `${p.priority}:${p.category}`);
        expect(categories).toContain('HIGH:INFRA_HEALTH');
        expect(categories).toContain('HIGH:STOP_LOSS');
        expect(categories).toContain('HIGH:NEW_NICHE');
        expect(categories).toContain('MEDIUM:PRICING_TUNE');
        expect(categories).toContain('LOW:DATA_PIPELINE');

        // Both down webHealth and unpublished actor trigger INFRA_HEALTH
        const infraProposals = proposals.filter((p) => p.category === 'INFRA_HEALTH');
        expect(infraProposals.length).toBeGreaterThanOrEqual(2);

        // 'mcp' is covered by activeKeywords: ['mcp'], while 'agent-eval' and 'browser-use' are uncovered
        const nicheProposals = proposals.filter((p) => p.category === 'NEW_NICHE');
        expect(nicheProposals).toHaveLength(2);
        const nicheText = nicheProposals.map((p) => `${p.id} ${p.title} ${p.evidence}`).join(' ');
        expect(nicheText).toContain('agent-eval');
        expect(nicheText).toContain('browser-use');
        expect(nicheText).not.toMatch(/\bmcp\b/i);

        // Verify strict priority sort HIGH -> MEDIUM -> LOW, then ascending id
        const rank: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
        for (let i = 1; i < proposals.length; i++) {
            const prev = proposals[i - 1];
            const curr = proposals[i];
            if (rank[prev.priority] === rank[curr.priority]) {
                expect(prev.id <= curr.id).toBe(true);
            } else {
                expect(rank[prev.priority]).toBeLessThan(rank[curr.priority]);
            }
        }
    });

    it('omits LOW/DATA_PIPELINE when >= 3 snapshots and omits PRICING_TUNE when totalUsers30Days < 25', () => {
        const proposals = generateUpgradeProposals({
            snapshots: [
                makeSnapshot('2026-12-26'),
                makeSnapshot('2026-12-27'),
                makeSnapshot('2026-12-28'),
            ],
            velocities: [],
            allocations: [],
            actorStats: [
                {
                    slug: 'user/healthy-small',
                    ok: true,
                    isPublic: true,
                    totalUsers: 20,
                    totalUsers7Days: 3,
                    totalUsers30Days: 15,
                    totalRuns: 100,
                    bookmarkCount: 1,
                    reviewRating: 5,
                    lastRunStartedAt: '2026-12-28T00:00:00.000Z',
                    checkedAt: '2026-12-28T02:00:00.000Z',
                    error: null,
                },
            ],
            webHealth: [
                {
                    url: 'https://giangj.github.io/ai-stack-calc-web/',
                    ok: true,
                    status: 200,
                    latencyMs: 50,
                    checkedAt: '2026-12-28T02:00:00.000Z',
                    error: null,
                },
            ],
        });

        expect(proposals).toEqual([]);
    });

    it('skips paused KILL arms, resolves targetRepo from owner/slug, and flags Store notices, zero builds, and non-PPE pricing', () => {
        const proposals = generateUpgradeProposals({
            snapshots: [
                makeSnapshot('2026-12-26'),
                makeSnapshot('2026-12-27'),
                makeSnapshot('2026-12-28'),
            ],
            velocities: [],
            allocations: [
                {
                    id: 'legacy-thin-blog-test',
                    name: 'Paused Thin Blog',
                    repoUrl: null,
                    trials: 8,
                    observedNetPerHourUsd: -3.75,
                    ucb1Score: 2.54,
                    action: 'KILL',
                    recommendedHoursSharePct: 0,
                    rationale: 'Stop-loss triggered',
                },
            ],
            pausedExperimentIds: ['legacy-thin-blog-test'],
            actorStats: [
                {
                    slug: 'maroon_jumpstart/apify-b2b-contact-enricher',
                    ok: true,
                    isPublic: true,
                    pricingModel: 'FREE',
                    totalBuilds: 0,
                    totalUsers: 1,
                    totalUsers7Days: 0,
                    totalUsers30Days: 0,
                    totalRuns: 1,
                    bookmarkCount: 0,
                    reviewRating: 0,
                    notice: 'STORE_REVIEW_PENDING',
                    lastRunStartedAt: null,
                    checkedAt: '2026-12-28T02:00:00.000Z',
                    error: null,
                },
            ],
            webHealth: [],
        });

        expect(proposals.some((p) => p.category === 'STOP_LOSS')).toBe(false);
        expect(proposals.map((p) => p.id)).toEqual([
            'infra-actor-builds-maroon-jumpstart-apify-b2b-contact-enricher',
            'infra-actor-notice-maroon-jumpstart-apify-b2b-contact-enricher',
            'pricing-model-maroon-jumpstart-apify-b2b-contact-enricher',
        ]);
        for (const p of proposals) {
            expect(p.targetRepo).toBe('apify-b2b-contact-enricher');
        }
    });
});

describe('AC4: revenueCsvImporter (parseRevenueCsv & applyRevenueToPortfolio)', () => {
    it('parses CRLF/LF, quoted commas, escaped quotes, currency symbols, skips invalid rows, and rounds totalNetUsd', () => {
        const csv = [
            'Created_At,Customer,Notes,Net_Usd',
            '2026-12-28T10:00:00Z,"Acme, Inc.","Widget ""Pro"" Plan","$1,234.50"',
            '2026-12-20,"Beta LLC","Standard",0.1',
            '2026-12-25,"Gamma","Float precision",0.2',
            '2026-12-22,"Invalid Row","Missing amount",N/A',
            '2026-12-23,"Empty Row","Blank",',
        ].join('\r\n');

        const parsed = parseRevenueCsv(csv, 'partnerstack');
        expect(parsed.source).toBe('partnerstack');
        expect(parsed.rowCount).toBe(5);
        expect(parsed.validRowCount).toBe(3);
        expect(parsed.skippedRowCount).toBe(2);
        expect(parsed.totalNetUsd).toBe(1234.8);
        expect(parsed.earliestDate).toBe('2026-12-20');
        expect(parsed.latestDate).toBe('2026-12-28');

        const apifyCsv = 'date,actor,payout\n2026-12-01,site-intel,"$19.99"\n2026-12-15,site-intel,$0.01\n';
        const apifyParsed = parseRevenueCsv(apifyCsv, 'apify');
        expect(apifyParsed.source).toBe('apify');
        expect(apifyParsed.validRowCount).toBe(2);
        expect(apifyParsed.skippedRowCount).toBe(0);
        expect(apifyParsed.totalNetUsd).toBe(20);
        expect(apifyParsed.earliestDate).toBe('2026-12-01');
        expect(apifyParsed.latestDate).toBe('2026-12-15');
    });

    it('applyRevenueToPortfolio updates immutably and rejects unknown ID, NaN/Infinity, and negative ownerHoursDelta', () => {
        const original: PortfolioExperiment[] = [
            {
                id: 'exp-1',
                name: 'Apify MCP Actor',
                category: 'apify-actor',
                repoUrl: null,
                status: 'active',
                trials: 4,
                cumulativeNetUsd: 100.1,
                cumulativeOwnerHours: 5.5,
                priorExpectedNetPerHourUsd: 15,
                notes: 'Baseline',
            },
        ];
        const snapshotBefore = JSON.stringify(original);

        const updated = applyRevenueToPortfolio(original, 'exp-1', 25.25, 1.25);

        expect(JSON.stringify(original)).toBe(snapshotBefore);
        expect(updated).not.toBe(original);
        expect(updated[0]).not.toBe(original[0]);
        expect(updated[0].trials).toBe(5);
        expect(updated[0].cumulativeNetUsd).toBe(125.35);
        expect(updated[0].cumulativeOwnerHours).toBe(6.75);

        expect(() => applyRevenueToPortfolio(original, 'missing-id', 10, 1)).toThrow();
        expect(() => applyRevenueToPortfolio(original, 'exp-1', Number.NaN, 1)).toThrow();
        expect(() => applyRevenueToPortfolio(original, 'exp-1', 10, Number.POSITIVE_INFINITY)).toThrow();
        expect(() => applyRevenueToPortfolio(original, 'exp-1', 10, -0.5)).toThrow();
    });
});

describe('AC5: sensitivity NaN / Infinity safety', () => {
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

    it('falls back to finite defaults when iterations, seed, or variancePct are NaN or Infinity', () => {
        const defaultPpe = runPpeSensitivity(basePpe);
        const badPpe = runPpeSensitivity(basePpe, {
            iterations: Number.NaN,
            seed: Number.NaN,
            variancePct: Number.POSITIVE_INFINITY,
        });
        expect(badPpe).toEqual(defaultPpe);
        for (const val of Object.values(badPpe)) {
            expect(Number.isFinite(val)).toBe(true);
        }

        const defaultAff = runAffiliateSensitivity(baseAffiliate);
        const badAff = runAffiliateSensitivity(baseAffiliate, {
            iterations: Number.POSITIVE_INFINITY,
            seed: Number.NEGATIVE_INFINITY,
            variancePct: Number.NaN,
        });
        expect(badAff).toEqual(defaultAff);
        for (const val of Object.values(badAff)) {
            expect(Number.isFinite(val)).toBe(true);
        }
    });
});

describe('AC6: dailyReport escaping, v1.2 sections, and v1.1 backward compatibility', () => {
    const baseSnapshot = makeSnapshot('2026-12-28', ['mcp|v2']);
    const baseVelocities = [makeVelocity({ keyword: 'mcp|v2', latestGapScore: 80, latestTopUsers: 5000 })];
    const baseOpportunities: ScoredOpportunity[] = [
        {
            id: 'opp|1',
            name: 'Opp 1',
            category: 'apify-actor',
            decision: 'BUILD_FIRST',
            compositeScore: 85,
            expectedMonthlyNetUsd: 500,
            paybackMonths: 1,
            reasons: ['Strong'],
            productRepoUrl: null,
        },
    ];
    const basePpe = {
        iterations: 1000,
        seed: 20261228,
        p10NetUsd: 80,
        p50NetUsd: 120,
        p90NetUsd: 170,
        meanNetUsd: 122,
        probProfitablePct: 98,
    };
    const baseAff = {
        iterations: 1000,
        seed: 20261228,
        p10Month12MrrUsd: 200,
        p50Month12MrrUsd: 400,
        p90Month12MrrUsd: 800,
        p50CumulativeNetUsd: 1500,
        probPositiveNetPct: 95,
    };
    const baseAllocations: AllocationRecommendation[] = [
        {
            id: 'exp-1',
            name: 'Exp 1',
            repoUrl: null,
            trials: 3,
            observedNetPerHourUsd: 30,
            ucb1Score: 50,
            action: 'SCALE',
            recommendedHoursSharePct: 100,
            rationale: 'Pipe | HTML <script>alert(1)</script>\nNext line',
        },
    ];

    it('escapes |, <, >, and newlines in table cells and renders sections 5 & 6 when telemetry is provided', () => {
        const actorStats: LiveActorStats[] = [
            {
                slug: 'maroon_jumpstart/apify-mcp-site-intel',
                ok: true,
                isPublic: true,
                totalUsers: 420,
                totalUsers7Days: 30,
                totalUsers30Days: 100,
                totalRuns: 2000,
                bookmarkCount: 15,
                reviewRating: 4.9,
                lastRunStartedAt: '2026-12-28T01:00:00.000Z',
                checkedAt: '2026-12-28T02:00:00.000Z',
                error: null,
            },
        ];
        const webHealth: UrlHealthCheck[] = [
            {
                url: 'https://giangj.github.io/ai-stack-calc-web/',
                ok: true,
                status: 200,
                latencyMs: 42,
                checkedAt: '2026-12-28T02:00:00.000Z',
                error: null,
            },
        ];
        const upgradeProposals = [
            {
                id: 'prop-1',
                priority: 'HIGH' as const,
                category: 'NEW_NICHE' as const,
                title: 'New niche | <urgent>\nShip > fast',
                evidence: 'Score 85 Accelerating',
                suggestedAction: 'Ship MVP',
                targetRepo: 'revenue-engine-lab',
            },
        ];

        const md = renderDailyMarkdownReport({
            snapshot: baseSnapshot,
            velocities: baseVelocities,
            opportunities: baseOpportunities,
            ppeSensitivity: basePpe,
            affiliateSensitivity: baseAff,
            allocations: baseAllocations,
            actorStats,
            webHealth,
            upgradeProposals,
        });

        expect(md).toContain('## 5. Live Assets & Product Telemetry');
        expect(md).toContain('## 6. Automated Algorithm Upgrade Proposals');
        expect(md).toContain('maroon_jumpstart/apify-mcp-site-intel');
        expect(md).toContain('https://giangj.github.io/ai-stack-calc-web/');

        expect(md).toContain('mcp\\|v2');
        expect(md).toContain('Pipe \\| HTML &lt;script&gt;alert(1)&lt;/script&gt; Next line');
        expect(md).toContain('New niche \\| &lt;urgent&gt; Ship &gt; fast');
        expect(md).not.toContain('<script>');
    });

    it('stays backward compatible when optional v1.2 telemetry fields are omitted', () => {
        const md = renderDailyMarkdownReport({
            snapshot: baseSnapshot,
            velocities: baseVelocities,
            opportunities: baseOpportunities,
            ppeSensitivity: basePpe,
            affiliateSensitivity: baseAff,
            allocations: baseAllocations,
        });

        expect(md).toContain('## 1. Apify Store Gap & Keyword Velocity');
        expect(md).toContain('## 4. Portfolio Allocation (UCB1)');
        expect(md).toContain('Pipe \\| HTML &lt;script&gt;alert(1)&lt;/script&gt; Next line');
    });
});

describe('AC7 & AC8: GitHub Actions workflows safety & configuration', () => {
    it('AC7: daily-market-scan.yml runs tests before snapshot and stages only snapshots, daily report, and upgrade proposals', () => {
        const yml = readFileSync(
            path.join(REPO_ROOT, '.github', 'workflows', 'daily-market-scan.yml'),
            'utf8',
        );

        expect(yml).toContain("cron: '0 2 * * *'");
        expect(yml).toContain('workflow_dispatch');
        expect(yml).toContain('npm test');
        expect(yml).toContain('npm run snapshot:daily');
        expect(yml.indexOf('npm test')).toBeLessThan(yml.indexOf('npm run snapshot:daily'));
        expect(yml).toContain('data/snapshots');
        expect(yml).toContain('reports/latest-daily-report.md');
        expect(yml).toContain('reports/upgrade-proposals.json');
        expect(yml).not.toMatch(/git\s+add\s+(\.|-A|--all)(\s|$)/);
    });

    it('AC8: weekly-upgrade-issue.yml exists, uses safe shell handling (no ${{ inside run:), and triggers weekly upgrade proposals', () => {
        const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'weekly-upgrade-issue.yml');
        expect(existsSync(workflowPath)).toBe(true);

        const yml = readFileSync(workflowPath, 'utf8');
        expect(yml).toContain("cron: '30 2 * * 1'");
        expect(yml).toContain('workflow_dispatch');
        expect(yml).toMatch(/issues:\s*write/);
        expect(yml).toContain('npm test');
        expect(yml).toContain('npm run propose:upgrades');

        const runBlocks = extractRunBlocks(yml);
        expect(runBlocks.length).toBeGreaterThan(0);
        for (const block of runBlocks) {
            expect(block).not.toContain('${{');
        }
    });
});
