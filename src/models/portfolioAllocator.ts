import type { AllocationRecommendation, PortfolioAction, PortfolioExperiment } from '../types.js';

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * Multi-Armed Bandit (UCB1) portfolio allocator tuned for net USD per owner hour.
 * Automatically recommends SCALE, ITERATE, or KILL so losing channels are stopped early
 * (inspired by Vending-Bench long-horizon failure lessons).
 */
export function allocatePortfolioUcb1(
    experiments: PortfolioExperiment[],
    explorationConstant = 12,
    killAfterTrials = 6,
): AllocationRecommendation[] {
    if (experiments.length === 0) return [];

    const totalTrials = Math.max(
        1,
        experiments.reduce((acc, e) => acc + Math.max(0, e.trials), 0),
    );

    const raw = experiments.map((exp) => {
        const hours = Math.max(0.5, exp.cumulativeOwnerHours);
        const observedNetPerHourUsd =
            exp.trials > 0 ? exp.cumulativeNetUsd / hours : exp.priorExpectedNetPerHourUsd;

        const explorationBonus =
            exp.trials > 0
                ? explorationConstant * Math.sqrt(Math.log(totalTrials + 1) / exp.trials)
                : explorationConstant * 1.5;

        const ucb1Score = observedNetPerHourUsd + explorationBonus;

        let action: PortfolioAction;
        let rationale: string;

        if (exp.trials >= killAfterTrials && exp.cumulativeNetUsd <= 0) {
            action = 'KILL';
            rationale = `Stop-loss triggered: ${exp.trials} cycles completed with non-positive net profit ($${round2(exp.cumulativeNetUsd)}).`;
        } else if (exp.trials >= 2 && observedNetPerHourUsd >= 15) {
            action = 'SCALE';
            rationale = `Proven positive yield ($${round2(observedNetPerHourUsd)}/owner-hr across ${exp.trials} cycles).`;
        } else {
            action = 'ITERATE';
            rationale =
                exp.trials === 0
                    ? `Unmeasured channel — run small validation batch using prior ($${round2(exp.priorExpectedNetPerHourUsd)}/hr).`
                    : `Insufficient signal (${exp.trials} cycles) — keep iterating before committing major budget.`;
        }

        return {
            id: exp.id,
            name: exp.name,
            repoUrl: exp.repoUrl,
            trials: exp.trials,
            observedNetPerHourUsd: round2(observedNetPerHourUsd),
            ucb1Score: round2(ucb1Score),
            action,
            rationale,
        };
    });

    const activeWeightSum = raw
        .filter((r) => r.action !== 'KILL')
        .reduce((acc, r) => acc + Math.max(1, r.ucb1Score), 0);

    return raw
        .map((r) => {
            const recommendedHoursSharePct =
                r.action === 'KILL' || activeWeightSum <= 0
                    ? 0
                    : round2((Math.max(1, r.ucb1Score) / activeWeightSum) * 100);
            return { ...r, recommendedHoursSharePct };
        })
        .sort((a, b) => b.ucb1Score - a.ucb1Score);
}
