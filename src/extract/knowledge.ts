import { Model, Q } from '@nozbe/watermelondb';
import { database } from '../db';
import type { Journal } from '../db/journal';
import { KnownItem } from '../db/models';
import type { Loc } from '../theme';
import type { ItemCode } from './codes';
import { isSimilar, levenshtein, rawKey } from './match';

export { isSimilar, levenshtein, rawKey } from './match';

/**
 * The knowledge bank: what each receipt line turned out to be, learned from
 * receipts the user saved. A barcode entry is used in every store; entries
 * keyed by the store's own item number or by the printed text stay per store,
 * since the same abbreviation can mean different products at different stores.
 */

export interface LineKey {
  storeKey: string;
  itemCode: ItemCode | null;
  raw: string;
}

export interface KnownMatch {
  name: string;
  location: Loc;
  how: 'barcode' | 'item number' | 'text' | 'similar text';
}

const table = () => database.get<KnownItem>('known_items');

/** Finds what the app already knows about each line, by barcode, item number, then printed text. */
export async function findKnown(lines: LineKey[]): Promise<(KnownMatch | null)[]> {
  if (!lines.length) return [];
  const storeKeys = Array.from(new Set(lines.map((l) => l.storeKey)));
  const gtins = lines.map((l) => l.itemCode?.gtin).filter((g): g is string => !!g);

  const [byGtinRows, storeRows] = await Promise.all([
    gtins.length ? table().query(Q.where('gtin', Q.oneOf(gtins))).fetch() : Promise.resolve([] as KnownItem[]),
    table().query(Q.where('store_key', Q.oneOf(storeKeys))).fetch(),
  ]);
  const byGtin = new Map(byGtinRows.map((r) => [r.gtin, r]));

  return lines.map((line) => {
    const gtin = line.itemCode?.gtin;
    if (gtin && byGtin.has(gtin)) {
      const hit = byGtin.get(gtin)!;
      return { name: hit.name, location: hit.location, how: 'barcode' };
    }
    const sameStore = storeRows.filter((r) => r.storeKey === line.storeKey);
    const code = line.itemCode && !line.itemCode.gtin ? line.itemCode.code : '';
    if (code) {
      const hit = sameStore.find((r) => r.code === code);
      if (hit) return { name: hit.name, location: hit.location, how: 'item number' };
    }
    const key = rawKey(line.raw);
    if (!key) return null;
    const exact = sameStore.find((r) => r.rawNorm === key);
    if (exact) return { name: exact.name, location: exact.location, how: 'text' };
    let best: KnownItem | null = null;
    let bestDistance = Infinity;
    for (const r of sameStore) {
      if (!isSimilar(r.rawNorm, key)) continue;
      const d = levenshtein(r.rawNorm, key);
      if (d < bestDistance) {
        best = r;
        bestDistance = d;
      }
    }
    return best ? { name: best.name, location: best.location, how: 'similar text' } : null;
  });
}

export interface Example {
  raw: string;
  name: string;
  location: Loc;
}

/**
 * Confirmed lines from the same store, most similar to the lines being read
 * first. They are shown to the language model as worked examples.
 */
export async function examplesFor(storeKey: string, raws: string[], limit = 8): Promise<Example[]> {
  const rows = await table().query(Q.where('store_key', storeKey)).fetch();
  if (!rows.length) return [];
  const words = new Set(raws.flatMap((r) => rawKey(r).split(' ')).filter((w) => w.length >= 2));
  const scored = rows.map((r) => ({
    r,
    score: r.rawNorm.split(' ').filter((w) => words.has(w)).length * 10 + Math.min(r.timesSeen, 9),
  }));
  scored.sort((a, b) => b.score - a.score || b.r.updatedAt - a.r.updatedAt);
  return scored.slice(0, limit).map(({ r }) => ({ raw: r.rawText, name: r.name, location: r.location }));
}

export interface LearnLine {
  raw: string;
  itemCode: ItemCode | null;
  name: string;
  location: Loc;
}

function setRaw(record: Model, values: Record<string, string | number>): void {
  for (const key of Object.keys(values)) (record as any)._setRaw(key, values[key]);
}

/**
 * Prepares knowledge-bank writes for the lines of a saved receipt. The user
 * has reviewed these lines, so they replace whatever was known before.
 * Must be batched inside a database writer.
 */
export async function prepareLearn(storeKey: string, lines: LearnLine[], journal?: Journal): Promise<Model[]> {
  const usable = lines.filter((l) => l.name.trim() && (l.itemCode || rawKey(l.raw)));
  if (!usable.length) return [];
  const gtins = usable.map((l) => l.itemCode?.gtin).filter((g): g is string => !!g);
  const [gtinRows, storeRows] = await Promise.all([
    gtins.length ? table().query(Q.where('gtin', Q.oneOf(gtins))).fetch() : Promise.resolve([] as KnownItem[]),
    table().query(Q.where('store_key', storeKey)).fetch(),
  ]);

  const ops: Model[] = [];
  const touched = new Set<string>();
  for (const line of usable) {
    const gtin = line.itemCode?.gtin ?? '';
    const code = line.itemCode && !gtin ? line.itemCode.code : '';
    const key = rawKey(line.raw);
    const existing = gtin
      ? gtinRows.find((r) => r.gtin === gtin)
      : code
        ? storeRows.find((r) => r.code === code)
        : storeRows.find((r) => !r.gtin && !r.code && r.rawNorm === key);
    const values = {
      store_key: storeKey,
      gtin,
      code,
      raw_norm: key,
      raw_text: line.raw,
      name: line.name.trim(),
      location: line.location,
    };
    if (existing) {
      if (touched.has(existing.id)) continue;
      touched.add(existing.id);
      journal?.keep(existing);
      ops.push(existing.prepareUpdate((r) => setRaw(r, { ...values, times_seen: existing.timesSeen + 1 })));
    } else {
      const identity = gtin || `${code}|${key}`;
      if (touched.has(identity)) continue;
      touched.add(identity);
      const created = table().prepareCreate((r) => setRaw(r, { ...values, times_seen: 1 }));
      journal?.created(created);
      ops.push(created);
    }
  }
  return ops;
}

export async function updateKnownItem(item: KnownItem, name: string, location: Loc): Promise<void> {
  await database.write(async () => {
    await item.update((r) => setRaw(r, { name: name.trim(), location }));
  });
}

export async function deleteKnownItem(item: KnownItem): Promise<void> {
  await database.write(async () => {
    await item.destroyPermanently();
  });
}
