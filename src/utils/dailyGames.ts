import type { PlatformItem } from '../types';

export const HITTING_PRIORITY_IDS: ReadonlySet<string> = new Set([
  'ultra-panda',
  'vblink',
  'yolo-777',
  'juwa',
]);

export function getLocalDayKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic daily shuffle — returns `count` unique games for the given date. */
export function pickDailyPlatforms(
  platforms: PlatformItem[],
  seedPrefix: string,
  dayKey: string,
  count = 4,
): PlatformItem[] {
  if (platforms.length <= count) return platforms;
  const sorted = [...platforms].sort((a, b) => a.id.localeCompare(b.id));
  const rng = createSeededRng(hashSeed(`${seedPrefix}-${dayKey}`));
  for (let i = sorted.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  }
  return sorted.slice(0, count);
}

/**
 * Deterministic daily weighted shuffle without replacement.
 * Games whose `id` is in `priorityIds` appear significantly more often
 * while still rotating cleanly with the rest of the catalog each day.
 */
export function pickDailyWeightedPlatforms(
  platforms: PlatformItem[],
  seedPrefix: string,
  dayKey: string,
  priorityIds: ReadonlySet<string>,
  priorityWeight = 4,
  count = 4,
): PlatformItem[] {
  if (platforms.length <= count) return platforms;
  const pool = [...platforms].sort((a, b) => a.id.localeCompare(b.id));
  const rng = createSeededRng(hashSeed(`${seedPrefix}-${dayKey}`));
  const selected: PlatformItem[] = [];

  while (selected.length < count && pool.length > 0) {
    let totalWeight = 0;
    for (const item of pool) {
      totalWeight += priorityIds.has(item.id) ? priorityWeight : 1;
    }
    let threshold = rng() * totalWeight;
    let pickIndex = 0;
    for (let i = 0; i < pool.length; i += 1) {
      const weight = priorityIds.has(pool[i].id) ? priorityWeight : 1;
      threshold -= weight;
      if (threshold <= 0) {
        pickIndex = i;
        break;
      }
    }
    selected.push(pool.splice(pickIndex, 1)[0]);
  }

  return selected;
}
