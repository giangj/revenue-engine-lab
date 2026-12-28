import { describe, expect, it } from 'vitest';
import {
    SCALED_CONTENT_PENALTY_MULTIPLIER,
    simulateAffiliateFunnel,
} from '../src/models/affiliateFunnelModel.js';
import { evaluatePpePrice, optimizeApifyPpePricing } from '../src/models/apifyPpeOptimizer.js';
import { rankOpportunities, scoreOpportunity } from '../src/models/opportunityScorer.js';
import { allocatePortfolioUcb1 } from '../src/models/portfolioAllocator.js';
import { computeGapScore, scanApifyStoreKeyword } from '../src/scanners/apifyStoreScanner.js';

describe('opportunityScorer', () => {
    it('hard-vetoes unsafe/ToS-violating ideas regardless of expected profit', () => {
        const res = scoreOpportunity({
            id: 'unsafe-spam',
            name: 'Spam Bot',
            category: 'content-affiliate',
            productRepoUrl: null,
            tosSafetyScore: 40,
            demandScore: 100,
            lowCompetitionScore: 100,
            marginScore: 100,
            automationLeverage: 100,
            speedToRevenueScore: 100,
            upfrontCostUsd: 0,
            estimatedMonthlyGrossUsd: 10_000,
            estimatedMonthlyCostUsd: 10,
            probabilityOfTraction: 1,
            notes: 'Unsafe test',
        });
        expect(res.decision).toBe('REJECT_UNSAFE');
        expect(res.compositeScore).toBe(0);
        expect(res.expectedMonthlyNetUsd).toBe(0);
    });

    it('ranks strong legal high-leverage models above negative-EV bots', () => {
        const ranked = rankOpportunities([
            {
                id: 'bad-bot',
                name: 'Naive Trading Bot',
                category: 'trading-bot',
                productRepoUrl: null,
                tosSafetyScore: 85,
                demandScore: 60,
                lowCompetitionScore: 20,
                marginScore: 20,
                automationLeverage: 90,
                speedToRevenueScore: 40,
                upfrontCostUsd: 500,
                estimatedMonthlyGrossUsd: 50,
                estimatedMonthlyCostUsd: 120,
                probabilityOfTraction: 0.2,
                notes: '',
            },
            {
                id: 'good-mcp',
                name: 'Apify MCP Actor',
                category: 'apify-actor',
                productRepoUrl: 'https://github.com/giangj/apify-mcp-site-intel',
                tosSafetyScore: 95,
                demandScore: 80,
                lowCompetitionScore: 75,
                marginScore: 85,
                automationLeverage: 90,
                speedToRevenueScore: 75,
                upfrontCostUsd: 0,
                estimatedMonthlyGrossUsd: 500,
                estimatedMonthlyCostUsd: 50,
                probabilityOfTraction: 0.5,
                notes: '',
            },
        ]);
        expect(ranked[0].id).toBe('good-mcp');
        expect(ranked[0].decision).toBe('BUILD_FIRST');
    });
});

describe('apifyPpeOptimizer', () => {
    it('follows Apify official payout formula excluding free-plan users', () => {
        const candidate = evaluatePpePrice(
            {
                actorName: 'test',
                eventName: 'audit',
                monthlyTotalEvents: 10_000,
                referencePriceUsd: 0.01,
                paidUserShare: 0.4,
                platformCostPerEventUsd: 0.001,
                priceElasticity: 0.5,
            },
            0.01,
        );
        // 4,000 paid events * $0.01 = $40 gross; 80% = $32; minus 4,000 * $0.001 = $4 => $28 net
        expect(candidate.projectedPaidEvents).toBe(4_000);
        expect(candidate.grossPaidRevenueUsd).toBe(40);
        expect(candidate.creatorNetProfitUsd).toBe(28);
    });

    it('finds an optimal price that beats or matches baseline profit', () => {
        const opt = optimizeApifyPpePricing({
            actorName: 'apify-mcp-site-intel',
            eventName: 'site-audit',
            monthlyTotalEvents: 50_000,
            referencePriceUsd: 0.01,
            paidUserShare: 0.35,
            platformCostPerEventUsd: 0.001,
            priceElasticity: 0.6,
        });
        expect(opt.optimal.creatorNetProfitUsd).toBeGreaterThanOrEqual(opt.baseline.creatorNetProfitUsd);
        expect(opt.candidates.length).toBe(25);
    });
});

describe('affiliateFunnelModel', () => {
    it('applies Google Scaled Content Abuse penalty to thin low-utility sites', () => {
        const base = {
            name: 'test',
            months: 6,
            month1OrganicVisits: 1000,
            monthlyGrowthRate: 0.1,
            toolToLinkCtr: 0.05,
            trialSignupRate: 0.15,
            trialToPaidRate: 0.2,
            avgMonthlyPlanUsd: 40,
            recurringCommissionRate: 0.3,
            monthlyChurnRate: 0.05,
            monthlyFixedCostUsd: 0,
        };
        const highUtility = simulateAffiliateFunnel({ ...base, proprietaryUtilityScore: 85 });
        const thinSite = simulateAffiliateFunnel({ ...base, proprietaryUtilityScore: 20 });

        expect(highUtility.penaltyApplied).toBe(false);
        expect(thinSite.penaltyApplied).toBe(true);
        expect(thinSite.trafficMultiplier).toBe(SCALED_CONTENT_PENALTY_MULTIPLIER);
        expect(thinSite.finalMonthCommissionUsd).toBeLessThan(highUtility.finalMonthCommissionUsd);
    });
});

describe('portfolioAllocator', () => {
    it('kills sustained losing arms and distributes 100% share across surviving arms', () => {
        const recs = allocatePortfolioUcb1([
            {
                id: 'winner',
                name: 'Winner',
                category: 'apify-actor',
                repoUrl: null,
                status: 'active',
                trials: 5,
                cumulativeNetUsd: 600,
                cumulativeOwnerHours: 10,
                priorExpectedNetPerHourUsd: 10,
                notes: '',
            },
            {
                id: 'loser',
                name: 'Loser',
                category: 'content-affiliate',
                repoUrl: null,
                status: 'active',
                trials: 8,
                cumulativeNetUsd: -50,
                cumulativeOwnerHours: 10,
                priorExpectedNetPerHourUsd: 5,
                notes: '',
            },
        ]);
        const loser = recs.find((r) => r.id === 'loser')!;
        const winner = recs.find((r) => r.id === 'winner')!;
        expect(loser.action).toBe('KILL');
        expect(loser.recommendedHoursSharePct).toBe(0);
        expect(winner.action).toBe('SCALE');
        expect(winner.recommendedHoursSharePct).toBe(100);
    });
});

describe('apifyStoreScanner', () => {
    it('scores low-competition high-demand niches higher and parses mock Store JSON', async () => {
        const highGap = computeGapScore(5, 80_000, 100);
        const saturated = computeGapScore(400, 80_000, 20);
        expect(highGap).toBeGreaterThan(saturated);

        const report = await scanApifyStoreKeyword('llms', 3, async () => ({
            data: {
                total: 3,
                items: [
                    {
                        id: 'a1',
                        username: 'apify',
                        name: 'rag-web-browser',
                        title: 'RAG Web Browser',
                        stats: { totalUsers: 250000 },
                        currentPricingInfo: { pricingModel: 'PAY_PER_EVENT' },
                    },
                    {
                        id: 'a2',
                        username: 'dev',
                        name: 'llms-audit',
                        title: 'LLMs Audit',
                        stats: { totalUsers: 400 },
                        currentPricingInfo: { pricingModel: 'PAY_PER_EVENT' },
                    },
                ],
            },
        }));
        expect(report.totalActors).toBe(3);
        expect(report.topActorUsers).toBe(250000);
        expect(report.ppeSharePct).toBe(100);
        expect(report.opportunityGapScore).toBeGreaterThan(75);
    });
});
