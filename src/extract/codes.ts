/**
 * Item numbers printed on receipts.
 *
 * Loblaw-family stores (Maxi, Provigo, Loblaws) print the product's UPC
 * barcode without its final check digit: "05700001247" is UPC 05700001247 + 2.
 * Barcodes are the same everywhere, so they can be looked up in a public
 * product database. Short numbers (4–5 digits) are produce PLU codes, and
 * numbers of other lengths are treated as the store's own item numbers.
 */

export type CodeKind = 'gtin' | 'plu' | 'store';

export interface ItemCode {
  code: string;
  kind: CodeKind;
  /** GTIN-13 to look up, when the code is a barcode. */
  gtin: string;
}

/** Check digit for a GTIN body (any length), as used by UPC-A and EAN-13. */
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const digit = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? digit * 3 : digit;
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheckDigit(code: string): boolean {
  return gtinCheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

function toGtin13(code: string): string {
  return code.padStart(13, '0');
}

/** Turns a printed item number into a lookup key. Returns null for numbers that are not item numbers. */
export function classifyCode(code: string): ItemCode | null {
  if (!/^\d+$/.test(code)) return null;
  if (code.length === 4 || code.length === 5) return { code, kind: 'plu', gtin: '' };
  if (code.length === 11) return { code, kind: 'gtin', gtin: toGtin13(code + gtinCheckDigit(code)) };
  if (code.length === 12) {
    if (hasValidCheckDigit(code)) return { code, kind: 'gtin', gtin: toGtin13(code) };
    return { code, kind: 'gtin', gtin: code + gtinCheckDigit(code) };
  }
  if (code.length === 13 && hasValidCheckDigit(code)) return { code, kind: 'gtin', gtin: code };
  if (code.length === 8 && hasValidCheckDigit(code)) return { code, kind: 'gtin', gtin: toGtin13(code) };
  if (code.length >= 6 && code.length <= 14) return { code, kind: 'store', gtin: '' };
  return null;
}

// Letters that OCR commonly returns in place of digits inside a number.
const DIGIT_LOOKALIKES: Record<string, string> = {
  O: '0', o: '0', Q: '0', D: '0', C: '0', U: '0',
  I: '1', l: '1', i: '1', '|': '1',
  Z: '2', z: '2', S: '5', s: '5', B: '8', G: '6', b: '6', T: '7',
};

/**
 * Repairs an item-number token read by OCR ("0603830909l" → "06038309091").
 * Returns null when the token is not mostly digits.
 */
export function repairDigits(token: string): string | null {
  if (token.length < 4) return null;
  const digits = (token.match(/\d/g) || []).length;
  if (digits / token.length < 0.75) return null;
  let out = '';
  for (const ch of token) {
    if (/\d/.test(ch)) out += ch;
    else if (DIGIT_LOOKALIKES[ch]) out += DIGIT_LOOKALIKES[ch];
    else return null;
  }
  return out;
}
