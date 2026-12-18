import { Q } from '@nozbe/watermelondb';
import { database } from '../db';
import { ProductCacheEntry } from '../db/models';
import type { ProductInfo } from './productInfo';

export type { ProductInfo } from './productInfo';
export { productHint, productLocation, productName } from './productInfo';

/**
 * Barcode lookups in Open Food Facts (open data, no account or key).
 * Answers are cached on the phone, including "not found", so each barcode is
 * asked once. Open Food Facts limits how fast one device may ask, so requests
 * are spread out and retried when the service says to slow down.
 */

const API = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'product_name,product_name_fr,product_name_en,generic_name_fr,generic_name_en,brands,categories_tags';
const USER_AGENT = 'PantryReceiptApp/1.0 (Android; personal grocery app)';
const NOT_FOUND_TTL = 30 * 86400000;
const TIMEOUT_MS = 12000;
const CONCURRENCY = 2;


const settingKey = 'onlineLookup';

export async function isOnlineLookupEnabled(): Promise<boolean> {
  const value = await database.localStorage.get<boolean>(settingKey);
  return value !== false;
}

export async function setOnlineLookupEnabled(enabled: boolean): Promise<void> {
  await database.localStorage.set(settingKey, enabled);
}

function fromCache(entry: ProductCacheEntry): ProductInfo | null {
  if (!entry.found) return null;
  return {
    gtin: entry.gtin,
    name: entry.name,
    nameFr: entry.nameFr,
    nameEn: entry.nameEn,
    brands: entry.brands,
    categories: entry.categories ? entry.categories.split('|') : [],
  };
}

async function readCache(gtins: string[]): Promise<Map<string, ProductCacheEntry>> {
  if (!gtins.length) return new Map();
  const rows = await database
    .get<ProductCacheEntry>('product_cache')
    .query(Q.where('gtin', Q.oneOf(gtins)))
    .fetch();
  return new Map(rows.map((r) => [r.gtin, r]));
}

async function writeCache(gtin: string, info: ProductInfo | null): Promise<void> {
  await database.write(async () => {
    const table = database.get<ProductCacheEntry>('product_cache');
    const existing = await table.query(Q.where('gtin', gtin)).fetch();
    const values = {
      gtin,
      found: !!info,
      name: info?.name ?? '',
      name_fr: info?.nameFr ?? '',
      name_en: info?.nameEn ?? '',
      brands: info?.brands ?? '',
      categories: info?.categories.join('|') ?? '',
      fetched_at: Date.now(),
    };
    const apply = (record: ProductCacheEntry) => {
      for (const key of Object.keys(values)) (record as any)._setRaw(key, (values as any)[key]);
    };
    if (existing.length) await existing[0].update(apply);
    else await table.create(apply);
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type FetchResult = { kind: 'found'; info: ProductInfo } | { kind: 'missing' } | { kind: 'error' };

async function fetchProduct(gtin: string): Promise<FetchResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${API}${gtin}.json?fields=${FIELDS}`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (response.status === 429 || response.status >= 500) {
        await wait(1500 * (attempt + 1));
        continue;
      }
      if (response.status === 404) return { kind: 'missing' };
      if (!response.ok) return { kind: 'error' };
      const body = await response.json();
      const p = body?.product;
      if (body?.status !== 1 || !p) return { kind: 'missing' };
      const info: ProductInfo = {
        gtin,
        name: String(p.product_name || ''),
        nameFr: String(p.product_name_fr || p.generic_name_fr || ''),
        nameEn: String(p.product_name_en || p.generic_name_en || ''),
        brands: String(p.brands || ''),
        categories: Array.isArray(p.categories_tags)
          ? p.categories_tags.map((t: string) => String(t).replace(/^[a-z]{2}:/, ''))
          : [],
      };
      if (!info.name && !info.nameFr && !info.nameEn) return { kind: 'missing' };
      return { kind: 'found', info };
    } catch {
      await wait(800 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  return { kind: 'error' };
}

/**
 * Looks up barcodes, cache first. Network failures are not cached, so the
 * next scan tries again. Never throws: a failed lookup is just a missing hint.
 */
export async function lookupProducts(
  gtins: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, ProductInfo>> {
  const unique = Array.from(new Set(gtins.filter(Boolean)));
  const result = new Map<string, ProductInfo>();
  let cache: Map<string, ProductCacheEntry>;
  try {
    cache = await readCache(unique);
  } catch {
    cache = new Map();
  }

  const toFetch: string[] = [];
  for (const gtin of unique) {
    const entry = cache.get(gtin);
    if (entry && (entry.found || Date.now() - entry.fetchedAt < NOT_FOUND_TTL)) {
      const info = fromCache(entry);
      if (info) result.set(gtin, info);
    } else {
      toFetch.push(gtin);
    }
  }

  if (!toFetch.length || !(await isOnlineLookupEnabled())) return result;

  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < toFetch.length) {
      const gtin = toFetch[next];
      next += 1;
      const answer = await fetchProduct(gtin);
      if (answer.kind === 'found') {
        result.set(gtin, answer.info);
        await writeCache(gtin, answer.info).catch(() => undefined);
      } else if (answer.kind === 'missing') {
        await writeCache(gtin, null).catch(() => undefined);
      }
      done += 1;
      onProgress?.(done, toFetch.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, toFetch.length) }, worker));
  return result;
}

