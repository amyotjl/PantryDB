import type { Loc } from '../theme';
import type { ItemCode } from './codes';
import type { Lang, ParsedLine } from './heuristics';
import type { KnownMatch } from './knowledge';
import type { ModelAnswer } from './llm';
import { ProductInfo, productLocation, productName } from './productInfo';

/** Where a line's name came from, shown on the review screen. */
export type LineSource = 'remembered' | 'database' | 'model' | 'printed' | 'manual';

export interface DraftLine {
  key: string;
  raw: string;
  itemCode: ItemCode | null;
  name: string;
  quantity: number;
  unit: string;
  location: Loc;
  source: LineSource;
  needsCheck: boolean;
}

/**
 * Decides each line's name, in order of trust: what you confirmed before,
 * then the language model (which sees the barcode-database name when there is
 * one), then the database name trimmed by rules, then the printed text.
 */
export function resolveLine(
  line: ParsedLine,
  known: KnownMatch | null,
  product: ProductInfo | null,
  answer: ModelAnswer | null,
  lang: Lang,
): Omit<DraftLine, 'key'> {
  const base = { raw: line.raw, itemCode: line.itemCode, quantity: line.quantity, unit: line.unit };
  if (known) {
    return { ...base, name: known.name, location: known.location, source: 'remembered', needsCheck: false };
  }
  // An echo is a fine answer for a plain name ("Bananes") but no help for an abbreviation.
  const usable = answer && !(answer.echoed && line.needsCheck) ? answer : null;
  if (usable) {
    return {
      ...base,
      name: usable.name,
      location: product ? productLocation(product, usable.name) : usable.location,
      source: 'model',
      // Without a database name, expanding an abbreviation is a guess; so is a name given to two lines.
      needsCheck: (!product && line.needsCheck && !usable.echoed) || !!usable.doubtful,
    };
  }
  if (product) {
    const name = productName(product, lang);
    return { ...base, name, location: productLocation(product, name), source: 'database', needsCheck: false };
  }
  return { ...base, name: line.name, location: line.location, source: 'printed', needsCheck: line.needsCheck };
}
