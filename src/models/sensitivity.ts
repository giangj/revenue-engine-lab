import { simulateAffiliateFunnel } from './affiliateFunnelModel.js';
import { evaluatePpePrice } from './apifyPpeOptimizer.js';
import type {
    AffiliateFunnelInput,
    AffiliateSensitivityResult,
    PpeOptimizerInput,
    PpeSensitivityResult,
    SensitivityOptions,
} from '../types.js';

const DEFAULT_ITERATIONS = 1000;
const MIN_ITERATIONS = 100;
const MAX_ITERATIONS = 20_000;
const DEFAULT_SEED = 20261228;
const DEFAULT_VARIANCE_PCT = 0.25;

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function normalizeOptions(options?: SensitivityOptions): {
    iterations: number;
    seed: number;
    variancePct: number;
} {
    const rawIterations =
        typeof options?.iterations === 'number' && Number.isFinite(options.iterations)
            ? options.iterations
            : DEFAULT_ITERATIONS;
    const rawSeed =
        typeof options?.seed === 'number' && Number.isFinite(options.seed)
            ? options.seed
            : DEFAULT_SEED;
    const rawVariancePct =
        typeof options?.variancePct === 'number' && Number.isFinite(options.variancePct)
            ? options.variancePct
            : DEFAULT_VARIANCE_PCT;

    return {
        iterations: clamp(Math.round(rawIterations), MIN_ITERATIONS, MAX_ITERATIONS),
        seed: Math.trunc(rawSeed),
        variancePct: clamp(rawVariancePct, 0, 0.95),
    };
}

function perturb(base: number, rng: () => number, variancePct: number): number {
    const factor = 1 + (rng() * 2 - 1) * variancePct;
    return base * factor;
}

function percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return round2(sorted[lo]);
    const weight = idx - lo;
    return round2(sorted[lo] * (1 - weight) + sorted[hi] * weight);
}

/**
 * Deterministic mulberry32 PRNG returning floats in [0, 1).
 */
export function createSeededRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function runPpeSensitivity(
    baseInput: PpeOptimizerInput,
    options?: SensitivityOptions,
): PpeSensitivityResult {
    const { iterations, seed, variancePct } = normalizeOptions(options);
    const rng = createSeededRng(seed);

    const nets: number[] = [];
    let totalNet = 0;
    let profitableCount = 0;

    for (let i = 0; i < iterations; i++) {
        const perturbed: PpeOptimizerInput = {
            ...baseInput,
            monthlyTotalEvents: Math.max(0, Math.round(perturb(baseInput.monthlyTotalEvents, rng, variancePct))),
            paidUserShare: clamp(perturb(baseInput.paidUserShare, rng, variancePct), 0.05, 0.95),
            platformCostPerEventUsd: Math.max(0, perturb(baseInput.platformCostPerEventUsd, rng, variancePct)),
            priceElasticity: Math.max(0.1, perturb(baseInput.priceElasticity, rng, variancePct)),
        };

        const candidate = evaluatePpePrice(perturbed, perturbed.referencePriceUsd);
        nets.push(candidate.creatorNetProfitUsd);
        totalNet += candidate.creatorNetProfitUsd;
        if (candidate.creatorNetProfitUsd > 0) {
            profitableCount += 1;
        }
    }

    nets.sort((a, b) => a - b);

    return {
        iterations,
        seed,
        p10NetUsd: percentile(nets, 0.1),
        p50NetUsd: percentile(nets, 0.5),
        p90NetUsd: percentile(nets, 0.9),
        meanNetUsd: round2(totalNet / iterations),
        probProfitablePct: round2((profitableCount / iterations) * 100),
    };
}

export function runAffiliateSensitivity(
    baseInput: AffiliateFunnelInput,
    options?: SensitivityOptions,
): AffiliateSensitivityResult {
    const { iterations, seed, variancePct } = normalizeOptions(options);
    const rng = createSeededRng(seed);

    const mrrs: number[] = [];
    const cumulativeNets: number[] = [];
    let positiveNetCount = 0;

    for (let i = 0; i < iterations; i++) {
        const perturbed: AffiliateFunnelInput = {
            ...baseInput,
            month1OrganicVisits: Math.max(0, Math.round(perturb(baseInput.month1OrganicVisits, rng, variancePct))),
            monthlyGrowthRate: Math.max(-0.2, perturb(baseInput.monthlyGrowthRate, rng, variancePct)),
            toolToLinkCtr: clamp(perturb(baseInput.toolToLinkCtr, rng, variancePct), 0.001, 0.5),
            trialToPaidRate: clamp(perturb(baseInput.trialToPaidRate, rng, variancePct), 0.01, 0.95),
            monthlyChurnRate: clamp(perturb(baseInput.monthlyChurnRate, rng, variancePct), 0.01, 0.5),
        };

        const sim = simulateAffiliateFunnel(perturbed);
        mrrs.push(sim.finalMonthCommissionUsd);
        cumulativeNets.push(sim.cumulativeNetUsd);
        if (sim.cumulativeNetUsd > 0) {
            positiveNetCount += 1;
        }
    }

    mrrs.sort((a, b) => a - b);
    cumulativeNets.sort((a, b) => a - b);

    return {
        iterations,
        seed,
        p10Month12MrrUsd: percentile(mrrs, 0.1),
        p50Month12MrrUsd: percentile(mrrs, 0.5),
        p90Month12MrrUsd: percentile(mrrs, 0.9),
        p50CumulativeNetUsd: percentile(cumulativeNets, 0.5),
        probPositiveNetPct: round2((positiveNetCount / iterations) * 100),
    };
}
