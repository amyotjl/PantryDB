import { normName } from './text';

/** Printed text as a lookup key: item number and spacing removed, OCR look-alikes merged. */
export function rawKey(raw: string): string {
  return normName(raw).replace(/0/g, 'o').replace(/1/g, 'l').replace(/5/g, 's');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Close enough to be the same printed line read with a small OCR slip. */
export function isSimilar(a: string, b: string): boolean {
  const shorter = Math.min(a.length, b.length);
  if (shorter < 6) return false;
  return levenshtein(a, b) <= Math.max(1, Math.floor(shorter * 0.12));
}
