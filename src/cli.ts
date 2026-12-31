import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulateAffiliateFunnel } from './models/affiliateFunnelModel.js';
import { optimizeApifyPpePricing } from './models/apifyPpeOptimizer.js';
import { rankOpportunities } from './models/opportunityScorer.js';
import { allocatePortfolioUcb1 } from './models/portfolioAllocator.js';
import { runAffiliateSensitivity, runPpeSensitivity } from './models/sensitivity.js';
import { generateUpgradeProposals } from './models/upgradeProposer.js';
import { computeKeywordVelocities } from './models/velocityTracker.js';
import { applyRevenueToPortfolio, parseRevenueCsv } from './importers/revenueCsvImporter.js';
import { renderDailyMarkdownReport } from './reports/dailyReport.js';
import { scanApifyStoreKeyword } from './scanners/apifyStoreScanner.js';
import { checkUrlHealth, fetchApifyActorStats } from './scanners/liveAssetsScanner.js';
import { loadSnapshots, saveDailySnapshot } from './storage/snapshotStore.js';
import type {
    AffiliateFunnelInput,
    ApifyGapReport,
    DailyMarketSnapshot,
    OpportunityHypothesis,
    PortfolioExperiment,
    PpeOptimizerInput,
    RevenueCsvSource,
} from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const TRACKED_APIFY_ACTORS = [
    'maroon_jumpstart/apify-mcp-site-intel',
    'maroon_jumpstart/apify-b2b-contact-enricher',
    'maroon_jumpstart/apify-shopify-woo-scraper',
    'maroon_jumpstart/apify-ats-jobs-scraper',
    'maroon_jumpstart/apify-ssl-broken-link-auditor',
];
const TRACKED_WEB_URLS = [
    'https://giangj.github.io/ai-stack-calc-web/',
    'https://giangj.github.io/ai-stack-calc-web/llms.txt',
    'https://giangj.github.io/ai-stack-calc-web/robots.txt',
    'https://giangj.github.io/ai-stack-calc-web/sitemap.xml',
    'https://giangj.github.io/llms-robots-audit-web/',
    'https://giangj.github.io/llms-robots-audit-web/llms.txt',
    'https://giangj.github.io/shopify-ats-endpoint-web/',
    'https://giangj.github.io/shopify-ats-endpoint-web/llms.txt',
    'https://giangj.github.io/b2b-domain-dns-web/',
    'https://giangj.github.io/b2b-domain-dns-web/llms.txt',
];

const BASELINE_PPE_INPUT: PpeOptimizerInput = {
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
};

const BASELINE_AFFILIATE_INPUT: AffiliateFunnelInput = {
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
};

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
        const ppe = optimizeApifyPpePricing(BASELINE_PPE_INPUT);
        console.log('\n=== APIFY PAY-PER-EVENT OPTIMIZER ===\n');
        console.log(`Actor: ${ppe.actorName} (${ppe.eventName})`);
        console.log(
            `Baseline @ $${ppe.baseline.priceUsd} -> Net $${ppe.baseline.creatorNetProfitUsd}/mo (margin ${ppe.baseline.marginPct}%)`,
        );
        console.log(
            `Optimal  @ $${ppe.optimal.priceUsd} -> Net $${ppe.optimal.creatorNetProfitUsd}/mo (margin ${ppe.optimal.marginPct}%, lift ${ppe.profitLiftPct}%)`,
        );

        const goodFunnel = simulateAffiliateFunnel(BASELINE_AFFILIATE_INPUT);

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
        const keywords = args.length > 0 ? args : loadJson<string[]>('experiments/keywords.json');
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

    if (command === 'sensitivity') {
        const ppe = runPpeSensitivity(BASELINE_PPE_INPUT);
        const affiliate = runAffiliateSensitivity(BASELINE_AFFILIATE_INPUT);
        console.log('\n=== MONTE CARLO SENSITIVITY (P10 / P50 / P90) ===\n');
        console.table([
            {
                model: `Apify PPE (${BASELINE_PPE_INPUT.actorName})`,
                iterations: ppe.iterations,
                seed: ppe.seed,
                p10Usd: ppe.p10NetUsd,
                p50Usd: ppe.p50NetUsd,
                p90Usd: ppe.p90NetUsd,
                probPositivePct: `${ppe.probProfitablePct}%`,
            },
            {
                model: 'SaaS Affiliate (Month 12 MRR)',
                iterations: affiliate.iterations,
                seed: affiliate.seed,
                p10Usd: affiliate.p10Month12MrrUsd,
                p50Usd: affiliate.p50Month12MrrUsd,
                p90Usd: affiliate.p90Month12MrrUsd,
                probPositivePct: `${affiliate.probPositiveNetPct}%`,
            },
        ]);
        return;
    }

    if (command === 'snapshot:daily') {
        const keywords = loadJson<string[]>('experiments/keywords.json');
        const hypotheses = loadJson<OpportunityHypothesis[]>('experiments/hypotheses.json');
        const portfolio = loadJson<PortfolioExperiment[]>('experiments/portfolio.json');

        const reports: ApifyGapReport[] = [];
        for (const kw of keywords) {
            try {
                reports.push(await scanApifyStoreKeyword(kw, 100));
            } catch (err) {
                console.warn(
                    `Warning: failed to scan keyword "${kw}" after retries: ${err instanceof Error ? err.message : String(err)}`,
                );
            }
        }

        const [actorStats, webHealth] = await Promise.all([
            Promise.all(TRACKED_APIFY_ACTORS.map((slug) => fetchApifyActorStats(slug))),
            Promise.all(TRACKED_WEB_URLS.map((url) => checkUrlHealth(url))),
        ]);

        const now = new Date();
        const date = now.toISOString().slice(0, 10);
        const snapshot: DailyMarketSnapshot = {
            date,
            generatedAt: now.toISOString(),
            keywords,
            reports,
        };

        const snapshotsDir = resolve(rootDir, 'data', 'snapshots');
        const snapshotPath = saveDailySnapshot(snapshotsDir, snapshot);
        const history = loadSnapshots(snapshotsDir);
        const velocities = computeKeywordVelocities(history);
        const opportunities = rankOpportunities(hypotheses);
        const allocations = allocatePortfolioUcb1(portfolio);
        const ppeSensitivity = runPpeSensitivity(BASELINE_PPE_INPUT);
        const affiliateSensitivity = runAffiliateSensitivity(BASELINE_AFFILIATE_INPUT);
        const pausedExperimentIds = portfolio.filter((e) => e.status === 'paused').map((e) => e.id);
        const upgradeProposals = generateUpgradeProposals({
            snapshots: history,
            velocities,
            allocations,
            actorStats,
            webHealth,
            activeKeywords: keywords,
            pausedExperimentIds,
        });

        const markdown = renderDailyMarkdownReport({
            snapshot,
            velocities,
            opportunities,
            ppeSensitivity,
            affiliateSensitivity,
            allocations,
            actorStats,
            webHealth,
            upgradeProposals,
        });

        const reportsDir = resolve(rootDir, 'reports');
        mkdirSync(reportsDir, { recursive: true });
        const reportPath = resolve(reportsDir, 'latest-daily-report.md');
        writeFileSync(reportPath, markdown, 'utf8');

        const proposalsPath = resolve(reportsDir, 'upgrade-proposals.json');
        writeFileSync(
            proposalsPath,
            `${JSON.stringify(
                {
                    generatedAt: now.toISOString(),
                    snapshotCount: history.length,
                    highPriorityCount: upgradeProposals.filter((p) => p.priority === 'HIGH').length,
                    proposals: upgradeProposals,
                },
                null,
                2,
            )}\n`,
            'utf8',
        );

        console.log(`Saved daily snapshot: ${snapshotPath}`);
        console.log(`Saved daily report:   ${reportPath}`);
        console.log(`Saved proposals:      ${proposalsPath}`);
        return;
    }

    if (command === 'propose:upgrades') {
        const offline = args.includes('--offline');
        const keywords = loadJson<string[]>('experiments/keywords.json');
        const portfolio = loadJson<PortfolioExperiment[]>('experiments/portfolio.json');
        const snapshotsDir = resolve(rootDir, 'data', 'snapshots');
        const history = loadSnapshots(snapshotsDir);
        const velocities = computeKeywordVelocities(history);
        const allocations = allocatePortfolioUcb1(portfolio);

        const [actorStats, webHealth] = offline
            ? [[], []]
            : await Promise.all([
                  Promise.all(TRACKED_APIFY_ACTORS.map((slug) => fetchApifyActorStats(slug))),
                  Promise.all(TRACKED_WEB_URLS.map((url) => checkUrlHealth(url))),
              ]);

        const pausedExperimentIds = portfolio.filter((e) => e.status === 'paused').map((e) => e.id);
        const upgradeProposals = generateUpgradeProposals({
            snapshots: history,
            velocities,
            allocations,
            actorStats,
            webHealth,
            activeKeywords: keywords,
            pausedExperimentIds,
        });

        const reportsDir = resolve(rootDir, 'reports');
        mkdirSync(reportsDir, { recursive: true });
        const proposalsPath = resolve(reportsDir, 'upgrade-proposals.json');
        const highPriorityCount = upgradeProposals.filter((p) => p.priority === 'HIGH').length;
        writeFileSync(
            proposalsPath,
            `${JSON.stringify(
                {
                    generatedAt: new Date().toISOString(),
                    snapshotCount: history.length,
                    highPriorityCount,
                    proposals: upgradeProposals,
                },
                null,
                2,
            )}\n`,
            'utf8',
        );

        console.log(`\n=== AUTOMATED UPGRADE PROPOSALS (${upgradeProposals.length} total, ${highPriorityCount} HIGH) ===\n`);
        console.table(
            upgradeProposals.map((p) => ({
                priority: p.priority,
                category: p.category,
                id: p.id,
                targetRepo: p.targetRepo,
            })),
        );
        console.log(`Saved proposals: ${proposalsPath}`);
        return;
    }

    if (command === 'import:revenue') {
        const apply = args.includes('--apply');
        const positional = args.filter((a) => a !== '--apply');
        const [csvPathArg, sourceArg, experimentId, hoursArg = '0'] = positional;

        if (!csvPathArg || !sourceArg || !experimentId) {
            console.error(
                'Usage: npm run import:revenue -- <csvPath> <apify|partnerstack> <experimentId> [ownerHoursDelta] [--apply]',
            );
            process.exit(1);
        }
        if (sourceArg !== 'apify' && sourceArg !== 'partnerstack') {
            console.error(`Invalid source "${sourceArg}". Expected "apify" or "partnerstack".`);
            process.exit(1);
        }

        const ownerHoursDelta = Number(hoursArg);
        if (!Number.isFinite(ownerHoursDelta) || ownerHoursDelta < 0) {
            console.error(`Invalid ownerHoursDelta "${hoursArg}". Expected a finite number >= 0.`);
            process.exit(1);
        }

        const csvText = readFileSync(resolve(process.cwd(), csvPathArg), 'utf8');
        const parsed = parseRevenueCsv(csvText, sourceArg as RevenueCsvSource);
        console.log('\n=== REVENUE CSV SUMMARY ===\n');
        console.log(parsed);

        const portfolioPath = resolve(rootDir, 'experiments', 'portfolio.json');
        const portfolio = JSON.parse(readFileSync(portfolioPath, 'utf8')) as PortfolioExperiment[];
        const updated = applyRevenueToPortfolio(
            portfolio,
            experimentId,
            parsed.totalNetUsd,
            ownerHoursDelta,
        );

        const target = updated.find((e) => e.id === experimentId);
        console.log(`Updated experiment preview: ${JSON.stringify(target)}`);

        if (apply) {
            writeFileSync(portfolioPath, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
            console.log(`Applied revenue update to ${portfolioPath}`);
        } else {
            console.log('Dry run only. Pass --apply to write changes to experiments/portfolio.json.');
        }
        return;
    }

    console.error(
        `Unknown command: ${command}. Use: analyze | simulate | allocate | scan:apify | sensitivity | snapshot:daily | propose:upgrades | import:revenue`,
    );
    process.exit(1);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
