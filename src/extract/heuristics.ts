import type { Loc } from '../theme';
import { classifyCode, ItemCode, repairDigits } from './codes';
import { guessLocation, normName, sentenceCase } from './text';

export type Lang = 'fr' | 'en';

export interface ParsedLine {
  /** The product text as printed, without item number, price or tax flags. */
  raw: string;
  itemCode: ItemCode | null;
  name: string;
  quantity: number;
  unit: string;
  location: Loc;
  needsCheck: boolean;
}

export interface ParsedReceipt {
  store: string;
  storeKey: string;
  purchasedAt: number | null;
  language: Lang;
  lines: ParsedLine[];
}

// Prices as phone OCR reads them: "4.49", "4. 49", "42,80", "42. 8O" (letter O for zero).
const PRICE = /-?\$?\s?\d{1,4}\s?[.,]\s?[\dOo]{2}(?![\dA-Za-z])/;
const PRICE_G = /-?\$?\s?\d{1,4}\s?[.,]\s?[\dOo]{2}(?![\dA-Za-z])/g;
// A price at the end of the row, optionally followed by tax flags ("4.59 F", "2,99 TP").
const PRICE_AT_END = /-?\$?\s?\d{1,4}\s?[.,]\s?[\dOo]{2}\s*-?\s*[A-Za-z]{0,4}\s*$/;

// Rows that carry a price but are not products.
const NOT_AN_ITEM = new RegExp(
  '(?:^|[^a-z])(' +
    [
      'sub ?-?total', 'sous ?-?total', 'total', 'tax', 'taxe', 'tps', 'tvq', 't\\.p\\.s', 't\\.v\\.q',
      'gst', 'hst', 'pst', 'qst', 'cash', 'comptant', 'change', 'monnaie', 'visa', 'mastercard',
      'master card', 'amex', 'debit', 'credit', 'interac', 'card', 'carte', 'balance', 'solde',
      'tender', 'payment', 'paiement', 'points', 'pts', 'savings', 'saved', 'economie', 'rabais',
      'discount', 'coupon', 'deposit', 'consigne', 'ecofrais', 'eco fee', 'tip', 'pourboire',
      'rounding', 'arrondi', 'refund', 'remboursement', 'approved', 'approuve', 'auth', 'invoice',
      'facture', 'items sold', 'articles', 'nb art', 'cad', 'lmt', 'limit',
    ].join('|') +
    ')(?:[^a-z]|$)',
  'i',
);

// "1.470 kg @ $1.74/kg", "0,540 kg @ 2,07 $/kg", "@ $3.99/lb"
const WEIGHT_LINE = /(?:\b(kg|lb)\b\s*@|@\s*\$?\s*\d+\s?[.,]\s?\d{2}\s*\$?\s*\/\s*(kg|k8|lb|100 ?g))/i;
// "1.470 kg", "1. 195 kg", "1. 47C kg" (letter C for zero)
const WEIGHT_VALUE = /(\d+\s?[.,]\s?[\dOC]+)\s*(kg|lb)\b/i;
// "2 @ $6.00", "4 @ $1.50", "1 @ $2.99 ch"
const MULTIPLE_LINE = /^\s*(\d{1,2})\s*[@xX]\s*\$?\s*\d+\s?[.,]\s?\d{2}/;
// "(2)06038368500 SN BEURRE" or "06038309091 PC JUS ORANGE"
const CODE_PREFIX = /^\s*(?:\((\d{1,3})\)\s*)?([0-9OoQDCUIl|ZzSsBGbT]{4,14})\s+(.*)$/;
// Tax and loyalty flags printed after the description ("RJ", "FPRJ", "RQ", "Q").
// Also drops flags with OCR noise stuck to them ("RJbvite"): receipt text is upper case, so a lower-case tail is noise.
const TRAILING_FLAGS = /(?:\s+[FPRJQHGTX]{1,4}[a-z]*)+\s*$/;
const DEPARTMENT_HEADER = /^\s*\d{1,3}\s*[-–]\s*[A-Za-zÀ-ÿ]/;
const SIZE_IN_NAME = /\b(\d+(?:[.,]\d+)?)\s?(kg|g|lb|oz|ml|cl|l|un|pk|ct)\b/i;

/** Grocery chains recognised by name in the receipt header. The key groups receipts per chain. */
const CHAINS: { key: string; name: string; pattern: RegExp }[] = [
  { key: 'maxi', name: 'Maxi', pattern: /\bmaxi/i },
  { key: 'provigo', name: 'Provigo', pattern: /\bprovigo\b/i },
  { key: 'loblaws', name: 'Loblaws', pattern: /\bloblaws?\b/i },
  { key: 'superstore', name: 'Real Canadian Superstore', pattern: /superstore/i },
  { key: 'nofrills', name: 'No Frills', pattern: /no ?frills/i },
  { key: 'iga', name: 'IGA', pattern: /\biga\b/i },
  { key: 'metro', name: 'Metro', pattern: /\bmetro\b/i },
  { key: 'superc', name: 'Super C', pattern: /\bsuper ?c\b/i },
  { key: 'foodbasics', name: 'Food Basics', pattern: /food ?basics/i },
  { key: 'sobeys', name: 'Sobeys', pattern: /\bsobeys\b/i },
  { key: 'freshco', name: 'FreshCo', pattern: /fresh ?co\b/i },
  { key: 'costco', name: 'Costco', pattern: /\bcostco\b/i },
  { key: 'walmart', name: 'Walmart', pattern: /\bwal ?-?mart\b/i },
  { key: 'adonis', name: 'Adonis', pattern: /\badonis\b/i },
  { key: 'giant-tiger', name: 'Giant Tiger', pattern: /giant ?tiger|tigre g[eé]ant/i },
  { key: 'jeancoutu', name: 'Jean Coutu', pattern: /jean ?coutu/i },
  { key: 'pharmaprix', name: 'Pharmaprix', pattern: /pharmaprix|shoppers/i },
];

const MONTH_NAMES: Record<string, number> = {
  jan: 0, janv: 0, feb: 1, fev: 1, fevr: 1, mar: 2, mars: 2, apr: 3, avr: 3, may: 4, mai: 4,
  jun: 5, juin: 5, jul: 6, juil: 6, aug: 7, aou: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

function stripAccents(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function makeDate(year: number, month: number, day: number): number | null {
  const y = year < 100 ? 2000 + year : year;
  if (month < 0 || month > 11 || day < 1 || day > 31 || y < 2000 || y > 2100) return null;
  const date = new Date(y, month, day, 12);
  return date.getMonth() === month ? date.getTime() : null;
}

/**
 * Picks the reading of an ambiguous numeric date that is closest to today
 * without being in the future: "26/11/15" is 15 Nov 2026, not 26 Nov 2015.
 */
function bestNumericDate(a: number, b: number, c: number, now: number): number | null {
  const candidates = [
    makeDate(c, b - 1, a), // day/month/year
    makeDate(c, a - 1, b), // month/day/year
    makeDate(a, b - 1, c), // year/month/day
  ].filter((d): d is number => d !== null && d <= now + 2 * 86400000);
  if (!candidates.length) return null;
  return candidates.sort((x, y) => now - x - (now - y))[0];
}

/** Finds the purchase date in the receipt text. */
export function findDate(rows: string[], now: number = Date.now()): number | null {
  for (const row of rows) {
    const text = stripAccents(row);
    let m = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
    if (m) {
      const d = makeDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      if (d) return d;
    }
    m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/.exec(text);
    if (m) {
      const d = bestNumericDate(Number(m[1]), Number(m[2]), Number(m[3]), now);
      if (d) return d;
    }
    m = /\b(\d{2})[-/.](\d{2})[-/.](\d{2})\b/.exec(text);
    if (m) {
      const d = bestNumericDate(Number(m[1]), Number(m[2]), Number(m[3]), now);
      if (d) return d;
    }
    m = /\b(\d{1,2})\s*([A-Za-z]{3,5})\.?,?\s*(20\d{2})\b/.exec(text);
    if (m && m[2].toLowerCase() in MONTH_NAMES) {
      const d = makeDate(Number(m[3]), MONTH_NAMES[m[2].toLowerCase()], Number(m[1]));
      if (d) return d;
    }
    m = /\b([A-Za-z]{3,5})[a-z]*\.?\s*(\d{1,2}),?\s*(20\d{2})\b/.exec(text);
    if (m && m[1].toLowerCase() in MONTH_NAMES) {
      const d = makeDate(Number(m[3]), MONTH_NAMES[m[1].toLowerCase()], Number(m[2]));
      if (d) return d;
    }
  }
  return null;
}

const FR_MARKERS = /\b(sous-?total|tps|tvq|t\.p\.s|t\.v\.q|articles|achat|consigne|merci|bienvenue|epicerie|produits|laitiers|legumes|fruits|lait|fromage|oeufs|beurre|pomme|pain|poulet|jus|copie|numero|caissier|remise)\b/gi;
const EN_MARKERS = /\b(subtotal|sub-total|gst|hst|items|purchase|thank|change|grocery|produce|dairy|milk|cheese|eggs|butter|apple|bread|chicken|juice|copy|number|cashier|savings)\b/gi;

/** Guesses whether the receipt is in French or English. Ties go to French. */
export function detectLanguage(rows: string[]): Lang {
  const text = stripAccents(rows.join('\n'));
  const fr = (text.match(FR_MARKERS) || []).length + (rows.join('').match(/[éèêàçôû]/gi) || []).length;
  const en = (text.match(EN_MARKERS) || []).length;
  return en > fr ? 'en' : 'fr';
}

/** Lookup key for a store name typed or detected: the chain when recognised, else the name itself. */
export function storeKeyFor(store: string): string {
  const plain = stripAccents(store);
  const chain = CHAINS.find((c) => c.pattern.test(plain));
  if (chain) return chain.key;
  return normName(store) || 'unknown';
}

/** Finds the store chain in the first rows of the receipt. */
export function detectStore(rows: string[]): { store: string; storeKey: string } {
  const head = rows.slice(0, 10);
  for (const row of head) {
    const chain = CHAINS.find((c) => c.pattern.test(stripAccents(row)));
    if (chain) return { store: chain.name, storeKey: chain.key };
  }
  for (const row of rows.slice(0, 4)) {
    const plain = stripAccents(row).trim();
    const letters = (plain.match(/[A-Za-z]/g) || []).length;
    if (letters >= 3 && !PRICE.test(plain) && !/\d{3}/.test(plain)) {
      const store = sentenceCase(plain.replace(/[^A-Za-z0-9 '&-]/g, ' ').replace(/\s+/g, ' '));
      return { store, storeKey: normName(store) || 'unknown' };
    }
  }
  return { store: '', storeKey: 'unknown' };
}

// Short words that are real words, not abbreviations.
const SHORT_WORDS = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'et', 'au', 'aux', 'en', 'sans', 'bio', 'jus', 'lait', 'riz',
  'the', 'of', 'and', 'with', 'oil', 'tea', 'ice', 'egg', 'eggs', 'pie', 'jam', 'ham', 'nut', 'nuts', 'mix',
  'oeuf', 'pain', 'miel', 'sel', 'mais', 'thon', 'kiwi', 'lime', 'pois', 'pc', 'gros',
]);

/** True when the cleaned name still looks like a receipt abbreviation the user should review. */
export function looksAbbreviated(name: string): boolean {
  if (name.length < 4) return true;
  const words = stripAccents(name)
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 2);
  if (!words.length) return true;
  // A word of three or more letters with no vowel ("mlk", "bsgr") is shorthand.
  if (words.some((w) => w.length >= 3 && !/[aeiouy]/.test(w))) return true;
  // So is a run of short words that are not common words ("clso itl pep oni").
  const short = words.filter((w) => w.length <= 4 && !SHORT_WORDS.has(w)).length;
  return short >= 2 && short / words.length >= 0.5;
}

/** Removes price, tax flags and size from a product description. */
function describe(text: string): { raw: string; name: string; unit: string } {
  let raw = text.replace(PRICE_AT_END, ' ').replace(PRICE_G, ' ');
  raw = raw.replace(TRAILING_FLAGS, '').replace(/\s+/g, ' ').trim();

  let name = raw;
  let unit = '';
  const size = SIZE_IN_NAME.exec(name);
  if (size) {
    const u = size[2].toLowerCase();
    unit = `${size[1].replace(',', '.')} ${u === 'l' ? 'L' : u}`;
    name = name.replace(size[0], ' ');
  }
  name = name.replace(/[$*#]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { raw, name: sentenceCase(name), unit };
}

function lineFrom(description: string, quantity: number, itemCode: ItemCode | null): ParsedLine | null {
  const { raw, name, unit } = describe(description);
  if (name.replace(/[^A-Za-zÀ-ÿ]/g, '').length < 2) return null;
  return {
    raw,
    itemCode,
    name,
    quantity,
    unit,
    location: guessLocation(name),
    needsCheck: looksAbbreviated(name),
  };
}

/** Turns the rows of a receipt into product lines, using layout rules only. */
export function parseReceiptRows(rows: string[], now: number = Date.now()): ParsedReceipt {
  const lines: ParsedLine[] = [];

  for (const rawRow of rows) {
    const row = rawRow.trim();
    if (!row) continue;
    const plain = stripAccents(row);
    const previous = lines[lines.length - 1];

    if (WEIGHT_LINE.test(plain)) {
      const weight = WEIGHT_VALUE.exec(plain);
      if (weight && previous) {
        const value = weight[1].replace(/\s/g, '').replace(',', '.').replace(/[OC]/g, '0');
        previous.unit = `${value} ${weight[2].toLowerCase()}`;
      }
      continue;
    }
    const multiple = MULTIPLE_LINE.exec(plain);
    if (multiple) {
      if (previous) previous.quantity = Math.max(1, Number(multiple[1]));
      continue;
    }
    if (DEPARTMENT_HEADER.test(plain) && !PRICE.test(plain)) continue;
    if (/^\s*\$/.test(plain)) continue; // a price note such as "$2.99 lmt 6, $4.17 ch"

    // A row that starts with an item number is a product, priced or not: when
    // a product is weighed or bought several at once, its price is on the next row.
    const coded = CODE_PREFIX.exec(plain);
    if (coded) {
      const repaired = repairDigits(coded[2]);
      const itemCode = repaired ? classifyCode(repaired) : null;
      if (itemCode && /[A-Za-z]{2}/.test(coded[3]) && !NOT_AN_ITEM.test(coded[3])) {
        const line = lineFrom(coded[3], coded[1] ? Math.max(1, Number(coded[1])) : 1, itemCode);
        if (line) lines.push(line);
        continue;
      }
    }

    // Without an item number, a product row must end with a price.
    const letters = (plain.match(/[A-Za-z]/g) || []).length;
    if (!PRICE_AT_END.test(plain) || letters < 2 || NOT_AN_ITEM.test(plain)) continue;
    if (/%/.test(plain) && /@/.test(plain)) continue; // tax rate line
    if (/-\s*\$?\s?\d{1,4}\s?[.,]\s?\d{2}|\d[.,]\s?\d{2}\s*-/.test(plain)) continue; // a discount

    let description = row;
    let quantity = 1;
    const lead = /^\s*(\d{1,2})\s*[xX@]\s+/.exec(description);
    if (lead) {
      quantity = Math.max(1, Number(lead[1]));
      description = description.slice(lead[0].length);
    }
    const line = lineFrom(description, quantity, null);
    if (line) lines.push(line);
  }

  const { store, storeKey } = detectStore(rows);
  return { store, storeKey, purchasedAt: findDate(rows, now), language: detectLanguage(rows), lines };
}
