import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DailyMarketSnapshot } from '../types.js';

const SNAPSHOT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a snapshot date is strictly YYYY-MM-DD and represents a real UTC calendar date.
 * Rejects path traversal, extra characters, and rollover dates like 2026-02-30.
 */
export function assertValidSnapshotDate(date: string): string {
    if (!SNAPSHOT_DATE_PATTERN.test(date)) {
        throw new Error(`Invalid snapshot date "${date}": expected YYYY-MM-DD.`);
    }
    const parsed = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        throw new Error(`Invalid calendar snapshot date "${date}".`);
    }
    return date;
}

/**
 * Safely resolves `<snapshotsDir>/<date>.json` and verifies containment inside `snapshotsDir`.
 */
export function resolveSnapshotPath(snapshotsDir: string, date: string): string {
    const validDate = assertValidSnapshotDate(date);
    const base = path.resolve(snapshotsDir);
    const resolved = path.resolve(base, `${validDate}.json`);
    const prefix = base.endsWith(path.sep) ? base : `${base}${path.sep}`;
    if (!resolved.startsWith(prefix)) {
        throw new Error(`Snapshot path "${resolved}" escapes base directory "${base}".`);
    }
    return resolved;
}

export function saveDailySnapshot(snapshotsDir: string, snapshot: DailyMarketSnapshot): string {
    const targetPath = resolveSnapshotPath(snapshotsDir, snapshot.date);
    mkdirSync(path.resolve(snapshotsDir), { recursive: true });
    writeFileSync(targetPath, JSON.stringify(snapshot, null, 2), 'utf8');
    return targetPath;
}

export function listSnapshotDates(snapshotsDir: string): string[] {
    const base = path.resolve(snapshotsDir);
    if (!existsSync(base)) {
        return [];
    }

    const dates: string[] = [];
    for (const entry of readdirSync(base, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) {
            continue;
        }
        const stem = entry.name.slice(0, -'.json'.length);
        try {
            dates.push(assertValidSnapshotDate(stem));
        } catch {
            // Ignore non-snapshot or malformed filenames
        }
    }

    return dates.sort((a, b) => a.localeCompare(b));
}

export function loadSnapshots(snapshotsDir: string): DailyMarketSnapshot[] {
    return listSnapshotDates(snapshotsDir).map((date) => {
        const filePath = resolveSnapshotPath(snapshotsDir, date);
        const raw = readFileSync(filePath, 'utf8');
        return JSON.parse(raw) as DailyMarketSnapshot;
    });
}
