export type MonetizationCategory =
    | 'apify-actor'
    | 'micro-tool-affiliate'
    | 'micro-saas'
    | 'b2b-service'
    | 'digital-product'
    | 'content-affiliate'
    | 'trading-bot'
    | 'bounty-automation';

export type OpportunityDecision = 'BUILD_FIRST' | 'TEST_SMALL' | 'WATCH' | 'REJECT_UNSAFE' | 'SKIP';

export interface OpportunityHypothesis {
    id: string;
    name: string;
    category: MonetizationCategory;
    productRepoUrl: string | null;
    tosSafetyScore: number; // 0-100; HARD VETO if < 80
    demandScore: number; // 0-100
    lowCompetitionScore: number; // 0-100 (higher = less crowded)
    marginScore: number; // 0-100
    automationLeverage: number; // 0-100 (higher = less manual work)
    speedToRevenueScore: number; // 0-100
    upfrontCostUsd: number;
    estimatedMonthlyGrossUsd: number;
    estimatedMonthlyCostUsd: number;
    probabilityOfTraction: number; // 0-1
    notes: string;
}

export interface ScoredOpportunity {
    id: string;
    name: string;
    category: MonetizationCategory;
    decision: OpportunityDecision;
    compositeScore: number; // 0-100
    expectedMonthlyNetUsd: number;
    paybackMonths: number | null;
    reasons: string[];
    productRepoUrl: string | null;
}

export interface PpeOptimizerInput {
    actorName: string;
    eventName: string;
    monthlyTotalEvents: number; // baseline demand at referencePriceUsd
    referencePriceUsd: number;
    paidUserShare: number; // Apify only pays out from paid-plan users (0-1)
    platformCostPerEventUsd: number;
    priceElasticity: number; // >= 0, higher means demand drops faster when price rises
    minPriceUsd?: number;
    maxPriceUsd?: number;
    steps?: number;
}

export interface PpePriceCandidate {
    priceUsd: number;
    projectedTotalEvents: number;
    projectedPaidEvents: number;
    grossPaidRevenueUsd: number;
    apifyCommissionUsd: number;
    platformCostsUsd: number;
    creatorNetProfitUsd: number;
    marginPct: number;
}

export interface PpeOptimizationResult {
    actorName: string;
    eventName: string;
    optimal: PpePriceCandidate;
    baseline: PpePriceCandidate;
    profitLiftPct: number;
    candidates: PpePriceCandidate[];
}

export interface AffiliateFunnelInput {
    name: string;
    months: number;
    month1OrganicVisits: number;
    monthlyGrowthRate: number; // e.g. 0.25 = +25%/mo
    proprietaryUtilityScore: number; // 0-100; < 50 triggers Google Scaled Content Abuse penalty
    toolToLinkCtr: number; // e.g. 0.06
    trialSignupRate: number; // e.g. 0.15
    trialToPaidRate: number; // e.g. 0.20
    avgMonthlyPlanUsd: number;
    recurringCommissionRate: number; // e.g. 0.30
    monthlyChurnRate: number; // e.g. 0.06
    monthlyFixedCostUsd: number;
}

export interface AffiliateMonthSnapshot {
    month: number;
    organicVisits: number;
    newPaidReferrals: number;
    activePaidReferrals: number;
    monthlyRecurringCommissionUsd: number;
    netMonthlyProfitUsd: number;
    cumulativeNetProfitUsd: number;
}

export interface AffiliateSimulationResult {
    name: string;
    penaltyApplied: boolean;
    trafficMultiplier: number;
    finalMonthCommissionUsd: number;
    finalMonthNetUsd: number;
    cumulativeNetUsd: number;
    breakEvenMonth: number | null;
    timeline: AffiliateMonthSnapshot[];
}

export type PortfolioAction = 'SCALE' | 'ITERATE' | 'KILL';

export interface PortfolioExperiment {
    id: string;
    name: string;
    category: MonetizationCategory;
    repoUrl: string | null;
    status: 'active' | 'planned' | 'paused';
    trials: number; // number of cycles/weeks measured
    cumulativeNetUsd: number;
    cumulativeOwnerHours: number;
    priorExpectedNetPerHourUsd: number;
    notes: string;
}

export interface AllocationRecommendation {
    id: string;
    name: string;
    repoUrl: string | null;
    trials: number;
    observedNetPerHourUsd: number;
    ucb1Score: number;
    action: PortfolioAction;
    recommendedHoursSharePct: number;
    rationale: string;
}

export interface ApifyStoreActorSummary {
    id: string;
    username: string;
    name: string;
    title: string;
    totalUsers: number;
    pricingModel: string;
}

export interface ApifyGapReport {
    keyword: string;
    scannedAt: string;
    totalActors: number;
    sampledActors: number;
    topActorUsers: number;
    medianUsers: number;
    ppeSharePct: number;
    opportunityGapScore: number; // 0-100
    topActors: ApifyStoreActorSummary[];
}
