import type { PpeOptimizationResult, PpeOptimizerInput, PpePriceCandidate } from '../types.js';

const APIFY_REVENUE_SHARE = 0.8; // Official Apify formula: profit = (0.8 * revenue) - platform costs

function round4(value: number): number {
    return Math.round(value * 10_000) / 10_000;
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

export function evaluatePpePrice(input: PpeOptimizerInput, priceUsd: number): PpePriceCandidate {
    const safePrice = Math.max(0.0005, priceUsd);
    const ratio = safePrice / Math.max(0.0005, input.referencePriceUsd);

    // Constant-elasticity demand curve capped reasonably for extreme low prices
    const elasticityMultiplier = Math.min(3, Math.pow(ratio, -Math.max(0, input.priceElasticity)));
    const projectedTotalEvents = Math.max(0, Math.round(input.monthlyTotalEvents * elasticityMultiplier));
    const paidShare = Math.min(1, Math.max(0, input.paidUserShare));
    const projectedPaidEvents = Math.round(projectedTotalEvents * paidShare);

    const grossPaidRevenueUsd = projectedPaidEvents * safePrice;
    const apifyCommissionUsd = grossPaidRevenueUsd * (1 - APIFY_REVENUE_SHARE);
    // Apify computes creator profit from paid-plan users' revenue & usage costs
    const platformCostsUsd = projectedPaidEvents * Math.max(0, input.platformCostPerEventUsd);
    const creatorNetProfitUsd = grossPaidRevenueUsd * APIFY_REVENUE_SHARE - platformCostsUsd;
    const marginPct = grossPaidRevenueUsd > 0 ? (creatorNetProfitUsd / grossPaidRevenueUsd) * 100 : 0;

    return {
        priceUsd: round4(safePrice),
        projectedTotalEvents,
        projectedPaidEvents,
        grossPaidRevenueUsd: round2(grossPaidRevenueUsd),
        apifyCommissionUsd: round2(apifyCommissionUsd),
        platformCostsUsd: round2(platformCostsUsd),
        creatorNetProfitUsd: round2(creatorNetProfitUsd),
        marginPct: round2(marginPct),
    };
}

/**
 * Grid-searches candidate Pay-Per-Event prices using Apify's official formula:
 *   profit = (0.8 * paid_revenue) - platform_costs
 * Explicitly excludes free-plan users because Apify excludes them from creator payout.
 */
export function optimizeApifyPpePricing(input: PpeOptimizerInput): PpeOptimizationResult {
    const minPrice = input.minPriceUsd ?? 0.002;
    const maxPrice = input.maxPriceUsd ?? 0.05;
    const steps = Math.max(5, input.steps ?? 25);
    const delta = (maxPrice - minPrice) / (steps - 1);

    const candidates: PpePriceCandidate[] = [];
    for (let i = 0; i < steps; i++) {
        const price = minPrice + delta * i;
        candidates.push(evaluatePpePrice(input, price));
    }

    const optimal = candidates.reduce((best, cur) =>
        cur.creatorNetProfitUsd > best.creatorNetProfitUsd ? cur : best,
    );
    const baseline = evaluatePpePrice(input, input.referencePriceUsd);

    const profitLiftPct =
        Math.abs(baseline.creatorNetProfitUsd) > 0.01
            ? round2(((optimal.creatorNetProfitUsd - baseline.creatorNetProfitUsd) / Math.abs(baseline.creatorNetProfitUsd)) * 100)
            : 0;

    return {
        actorName: input.actorName,
        eventName: input.eventName,
        optimal,
        baseline,
        profitLiftPct,
        candidates,
    };
}
