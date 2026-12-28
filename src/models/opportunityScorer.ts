import type { OpportunityDecision, OpportunityHypothesis, ScoredOpportunity } from '../types.js';

export const MIN_SAFE_TOS_SCORE = 80;

const WEIGHTS = {
    demand: 0.22,
    lowCompetition: 0.20,
    margin: 0.16,
    automationLeverage: 0.24,
    speedToRevenue: 0.18,
} as const;

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * Scores monetization hypotheses using weighted Expected Value (EV) with a
 * non-negotiable Compliance Hard-Veto: any idea below tosSafetyScore 80 is
 * immediately rejected with score 0.
 */
export function scoreOpportunity(hypothesis: OpportunityHypothesis): ScoredOpportunity {
    const reasons: string[] = [];

    if (hypothesis.tosSafetyScore < MIN_SAFE_TOS_SCORE) {
        return {
            id: hypothesis.id,
            name: hypothesis.name,
            category: hypothesis.category,
            decision: 'REJECT_UNSAFE',
            compositeScore: 0,
            expectedMonthlyNetUsd: 0,
            paybackMonths: null,
            reasons: [
                `HARD-VETO: tosSafetyScore (${hypothesis.tosSafetyScore}) < ${MIN_SAFE_TOS_SCORE}. Rejected for legal/ToS/account-ban risk.`,
            ],
            productRepoUrl: hypothesis.productRepoUrl,
        };
    }

    const baseScore =
        clamp(hypothesis.demandScore, 0, 100) * WEIGHTS.demand +
        clamp(hypothesis.lowCompetitionScore, 0, 100) * WEIGHTS.lowCompetition +
        clamp(hypothesis.marginScore, 0, 100) * WEIGHTS.margin +
        clamp(hypothesis.automationLeverage, 0, 100) * WEIGHTS.automationLeverage +
        clamp(hypothesis.speedToRevenueScore, 0, 100) * WEIGHTS.speedToRevenue;

    const monthlyPotential = hypothesis.estimatedMonthlyGrossUsd - hypothesis.estimatedMonthlyCostUsd;
    const expectedMonthlyNetUsd = round2(monthlyPotential * clamp(hypothesis.probabilityOfTraction, 0, 1));

    // Gentle EV adjustment so negative EV cannot masquerade as a top build
    const evPenalty = expectedMonthlyNetUsd < 0 ? 25 : expectedMonthlyNetUsd < 50 ? 10 : 0;
    const compositeScore = round2(clamp(baseScore - evPenalty, 0, 100));

    const paybackMonths =
        expectedMonthlyNetUsd > 0
            ? round2(hypothesis.upfrontCostUsd / expectedMonthlyNetUsd)
            : null;

    if (hypothesis.automationLeverage >= 80) reasons.push('High automation leverage (minimal owner labor).');
    if (hypothesis.lowCompetitionScore >= 70) reasons.push('Underserved niche with manageable competition.');
    if (evPenalty > 0) reasons.push('Low or negative expected monthly net profit penalized.');
    if (hypothesis.upfrontCostUsd === 0) reasons.push('Zero upfront capital required.');

    let decision: OpportunityDecision;
    if (compositeScore >= 72 && expectedMonthlyNetUsd >= 100) {
        decision = 'BUILD_FIRST';
    } else if (compositeScore >= 58 && expectedMonthlyNetUsd > 0) {
        decision = 'TEST_SMALL';
    } else if (compositeScore >= 45) {
        decision = 'WATCH';
    } else {
        decision = 'SKIP';
    }

    return {
        id: hypothesis.id,
        name: hypothesis.name,
        category: hypothesis.category,
        decision,
        compositeScore,
        expectedMonthlyNetUsd,
        paybackMonths,
        reasons,
        productRepoUrl: hypothesis.productRepoUrl,
    };
}

export function rankOpportunities(hypotheses: OpportunityHypothesis[]): ScoredOpportunity[] {
    return hypotheses
        .map(scoreOpportunity)
        .sort((a, b) => b.compositeScore - a.compositeScore || b.expectedMonthlyNetUsd - a.expectedMonthlyNetUsd);
}
