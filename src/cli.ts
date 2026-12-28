import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulateAffiliateFunnel } from './models/affiliateFunnelModel.js';
import { optimizeApifyPpePricing } from './models/apifyPpeOptimizer.js';
import { rankOpportunities } from './models/opportunityScorer.js';
import { allocatePortfolioUcb1 } from './models/portfolioAllocator.js';
import { scanApifyStoreKeyword } from './scanners/apifyStoreScanner.js';
import type { OpportunityHypothesis, PortfolioExperiment } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function loadJson<T>(relativePath: string): T {
    const raw = readFileSync(resolve(rootDir, relativePath), 'utf8');
    return JSON.parse(raw) as T;
}

async function main() {
    const [, , command = 'analyze', ...args] = process.argv;

    if (command === 'analyze') {
        const hypotheses = loadJson<OpportunityHypothesis[]>('experiments/hypotheses.json');
        const ranked = rankOpportunities(hypotheses);
        console.log('\n=== OPPORTUNITY SCORER (EV + ToS Hard-Veto) ===\n');
        console.table(
            ranked.map((r) => ({
                id: r.id,
                decision: r.decision,
                score: r.compositeScore,
                expMonthlyNetUsd: r.expectedMonthlyNetUsd,
                paybackMo: r.paybackMonths ?? '-',
                repo: r.productRepoUrl ?? '-',
            })),
        );
        return;
    }

    if (command === 'simulate') {
        const ppe = optimizeApifyPpePricing({
            actorName: 'apify-mcp-site-intel',
            eventName: 'site-audit',
            monthlyTotalEvents: 60_000,
            referencePriceUsd: 0.01,
            paidUserShare: 0.35,
            platformCostPerEventUsd: 0.0012,
            priceElasticity: 0.65,
            minPriceUsd: 0.003,
            maxPriceUsd: 0.035,
            steps: 17,
        });
        console.log('\n=== APIFY PAY-PER-EVENT OPTIMIZER ===\n');
        console.log(`Actor: ${ppe.actorName} (${ppe.eventName})`);
        console.log(
            `Baseline @ $${ppe.baseline.priceUsd} -> Net $${ppe.baseline.creatorNetProfitUsd}/mo (margin ${ppe.baseline.marginPct}%)`,
        );
        console.log(
            `Optimal  @ $${ppe.optimal.priceUsd} -> Net $${ppe.optimal.creatorNetProfitUsd}/mo (margin ${ppe.optimal.marginPct}%, lift ${ppe.profitLiftPct}%)`,
        );

        const goodFunnel = simulateAffiliateFunnel({
            name: 'ai-stack-calc-web (Real Micro-Tool)',
            months: 12,
            month1OrganicVisits: 300,
            monthlyGrowthRate: 0.28,
            proprietaryUtilityScore: 88,
            toolToLinkCtr: 0.06,
            trialSignupRate: 0.14,
            trialToPaidRate: 0.20,
            avgMonthlyPlanUsd: 49,
            recurringCommissionRate: 0.30,
            monthlyChurnRate: 0.06,
            monthlyFixedCostUsd: 1,
        });

        const thinFunnel = simulateAffiliateFunnel({
            name: 'Thin AI Blog (Google Penalty Control)',
            months: 12,
            month1OrganicVisits: 300,
            monthlyGrowthRate: 0.28,
            proprietaryUtilityScore: 25,
            toolToLinkCtr: 0.02,
            trialSignupRate: 0.10,
            trialToPaidRate: 0.15,
            avgMonthlyPlanUsd: 49,
            recurringCommissionRate: 0.30,
            monthlyChurnRate: 0.08,
            monthlyFixedCostUsd: 25,
        });

        console.log('\n=== 12-MONTH SAAS AFFILIATE COMPOUNDING ===\n');
        console.table([goodFunnel, thinFunnel].map((f) => ({
            scenario: f.name,
            penalty: f.penaltyApplied ? 'YES (0.15x)' : 'NO',
            month12MrrUsd: f.finalMonthCommissionUsd,
            month12NetUsd: f.finalMonthNetUsd,
            cumulativeNetUsd: f.cumulativeNetUsd,
            breakEvenMo: f.breakEvenMonth ?? '-',
        })));
        return;
    }

    if (command === 'allocate') {
        const portfolio = loadJson<PortfolioExperiment[]>('experiments/portfolio.json');
        const recs = allocatePortfolioUcb1(portfolio);
        console.log('\n=== PORTFOLIO ALLOCATOR (UCB1 + Stop-Loss) ===\n');
        console.table(
            recs.map((r) => ({
                id: r.id,
                action: r.action,
                trials: r.trials,
                netPerHrUsd: r.observedNetPerHourUsd,
                ucb1: r.ucb1Score,
                sharePct: `${r.recommendedHoursSharePct}%`,
            })),
        );
        return;
    }

    if (command === 'scan:apify') {
        const keywords = args.length > 0 ? args : ['llms', 'mcp', 'sitemap', 'b2b tech stack'];
        console.log(`\n=== LIVE APIFY STORE GAP SCANNER (${keywords.length} keywords) ===\n`);
        const reports = [];
        for (const kw of keywords) {
            reports.push(await scanApifyStoreKeyword(kw, 100));
        }
        reports.sort((a, b) => b.opportunityGapScore - a.opportunityGapScore);
        console.table(
            reports.map((r) => ({
                keyword: r.keyword,
                totalActors: r.totalActors,
                topUsers: r.topActorUsers,
                medianUsers: r.medianUsers,
                ppeShare: `${r.ppeSharePct}%`,
                gapScore: r.opportunityGapScore,
            })),
        );
        return;
    }

    console.error(`Unknown command: ${command}. Use: analyze | simulate | allocate | scan:apify`);
    process.exit(1);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
