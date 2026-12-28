import type {
    AffiliateFunnelInput,
    AffiliateMonthSnapshot,
    AffiliateSimulationResult,
} from '../types.js';

export const MIN_UTILITY_SCORE_NO_PENALTY = 50;
export const SCALED_CONTENT_PENALTY_MULTIPLIER = 0.15;

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * Simulates 12-month compounding recurring SaaS affiliate revenue from a micro-tool SEO funnel.
 * Applies a harsh 0.15x traffic multiplier when proprietaryUtilityScore < 50 to model
 * Google's Scaled Content Abuse / Thin Affiliate crackdown.
 */
export function simulateAffiliateFunnel(input: AffiliateFunnelInput): AffiliateSimulationResult {
    const months = Math.max(1, Math.min(36, Math.round(input.months)));
    const penaltyApplied = input.proprietaryUtilityScore < MIN_UTILITY_SCORE_NO_PENALTY;
    const trafficMultiplier = penaltyApplied ? SCALED_CONTENT_PENALTY_MULTIPLIER : 1;

    const timeline: AffiliateMonthSnapshot[] = [];
    let activePaidReferrals = 0;
    let cumulativeNetProfitUsd = 0;
    let breakEvenMonth: number | null = null;

    for (let m = 1; m <= months; m++) {
        const rawVisits = input.month1OrganicVisits * Math.pow(1 + input.monthlyGrowthRate, m - 1);
        const organicVisits = Math.round(rawVisits * trafficMultiplier);
        const newPaidReferrals =
            organicVisits * input.toolToLinkCtr * input.trialSignupRate * input.trialToPaidRate;

        activePaidReferrals = activePaidReferrals * (1 - input.monthlyChurnRate) + newPaidReferrals;
        const monthlyRecurringCommissionUsd =
            activePaidReferrals * input.avgMonthlyPlanUsd * input.recurringCommissionRate;
        const netMonthlyProfitUsd = monthlyRecurringCommissionUsd - input.monthlyFixedCostUsd;
        cumulativeNetProfitUsd += netMonthlyProfitUsd;

        if (breakEvenMonth === null && cumulativeNetProfitUsd >= 0) {
            breakEvenMonth = m;
        }

        timeline.push({
            month: m,
            organicVisits,
            newPaidReferrals: round2(newPaidReferrals),
            activePaidReferrals: round2(activePaidReferrals),
            monthlyRecurringCommissionUsd: round2(monthlyRecurringCommissionUsd),
            netMonthlyProfitUsd: round2(netMonthlyProfitUsd),
            cumulativeNetProfitUsd: round2(cumulativeNetProfitUsd),
        });
    }

    const last = timeline[timeline.length - 1];
    return {
        name: input.name,
        penaltyApplied,
        trafficMultiplier,
        finalMonthCommissionUsd: last.monthlyRecurringCommissionUsd,
        finalMonthNetUsd: last.netMonthlyProfitUsd,
        cumulativeNetUsd: last.cumulativeNetProfitUsd,
        breakEvenMonth,
        timeline,
    };
}
