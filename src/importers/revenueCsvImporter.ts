import type { ParsedRevenueCsv, PortfolioExperiment, RevenueCsvSource } from '../types.js';

const AMOUNT_HEADERS = ['amount', 'net', 'net_usd', 'commission', 'profit', 'payout'];
const DATE_HEADERS = ['date', 'created_at', 'payout_date'];

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * RFC-4180 CSV parser supporting CRLF/LF, quoted commas, and escaped quotes ("").
 */
function parseCsvRows(csvText: string): string[][] {
    const text = csvText.startsWith('\uFEFF') ? csvText.slice(1) : csvText;
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    currentCell += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                currentCell += ch;
            }
            continue;
        }

        if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            currentRow.push(currentCell);
            currentCell = '';
        } else if (ch === '\r') {
            if (text[i + 1] === '\n') {
                i += 1;
            }
            currentRow.push(currentCell);
            rows.push(currentRow);
            currentRow = [];
            currentCell = '';
        } else if (ch === '\n') {
            currentRow.push(currentCell);
            rows.push(currentRow);
            currentRow = [];
            currentCell = '';
        } else {
            currentCell += ch;
        }
    }

    if (inQuotes || currentCell.length > 0 || currentRow.length > 0) {
        currentRow.push(currentCell);
        rows.push(currentRow);
    }

    return rows.filter((row) => !(row.length === 1 && row[0].trim() === ''));
}

function parseAmount(raw: string | undefined): number | null {
    if (raw === undefined) return null;
    const cleaned = raw.replace(/[$,\s]/g, '');
    if (!cleaned) return null;
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : null;
}

function normalizeDatePrefix(raw: string | undefined): string | null {
    if (!raw) return null;
    const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (!match) return null;
    const dateStr = match[1];
    const [year, month, day] = dateStr.split('-').map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    if (
        utc.getUTCFullYear() !== year ||
        utc.getUTCMonth() + 1 !== month ||
        utc.getUTCDate() !== day
    ) {
        return null;
    }
    return dateStr;
}

/**
 * Parses an Apify or PartnerStack CSV payout export into an aggregated net revenue summary.
 */
export function parseRevenueCsv(csvText: string, source: RevenueCsvSource): ParsedRevenueCsv {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
        return {
            source,
            rowCount: 0,
            validRowCount: 0,
            skippedRowCount: 0,
            totalNetUsd: 0,
            earliestDate: null,
            latestDate: null,
        };
    }

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const amountColIdx = headers.findIndex((h) => AMOUNT_HEADERS.includes(h));
    const dateColIdx = headers.findIndex((h) => DATE_HEADERS.includes(h));

    let rowCount = 0;
    let validRowCount = 0;
    let skippedRowCount = 0;
    let totalNetUsd = 0;
    let earliestDate: string | null = null;
    let latestDate: string | null = null;

    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        rowCount += 1;

        if (amountColIdx < 0) {
            skippedRowCount += 1;
            continue;
        }

        const amount = parseAmount(row[amountColIdx]);
        if (amount === null) {
            skippedRowCount += 1;
            continue;
        }

        validRowCount += 1;
        totalNetUsd += amount;

        if (dateColIdx >= 0) {
            const dateStr = normalizeDatePrefix(row[dateColIdx]);
            if (dateStr) {
                if (earliestDate === null || dateStr < earliestDate) {
                    earliestDate = dateStr;
                }
                if (latestDate === null || dateStr > latestDate) {
                    latestDate = dateStr;
                }
            }
        }
    }

    return {
        source,
        rowCount,
        validRowCount,
        skippedRowCount,
        totalNetUsd: round2(totalNetUsd),
        earliestDate,
        latestDate,
    };
}

/**
 * Immutably applies realized net revenue and owner hours to a target portfolio experiment.
 */
export function applyRevenueToPortfolio(
    portfolio: PortfolioExperiment[],
    experimentId: string,
    netUsdDelta: number,
    ownerHoursDelta: number,
): PortfolioExperiment[] {
    if (!Number.isFinite(netUsdDelta)) {
        throw new Error(`Invalid netUsdDelta: ${netUsdDelta}`);
    }
    if (!Number.isFinite(ownerHoursDelta) || ownerHoursDelta < 0) {
        throw new Error(`Invalid ownerHoursDelta: ${ownerHoursDelta}`);
    }

    const exists = portfolio.some((exp) => exp.id === experimentId);
    if (!exists) {
        throw new Error(`Experiment ID not found in portfolio: ${experimentId}`);
    }

    return portfolio.map((exp) =>
        exp.id === experimentId
            ? {
                  ...exp,
                  trials: exp.trials + 1,
                  cumulativeNetUsd: round2(exp.cumulativeNetUsd + netUsdDelta),
                  cumulativeOwnerHours: round2(exp.cumulativeOwnerHours + ownerHoursDelta),
              }
            : { ...exp },
    );
}
