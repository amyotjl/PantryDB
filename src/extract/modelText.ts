import { normName, sentenceCase } from './text';

/** A line as shown to the language model. */
export interface ModelLine {
  /** The product text as printed, without item number, price or tax flags. */
  raw: string;
  /** What the barcode database calls the product, when it knows it. */
  hint?: string;
}

const SIZE_IN_NAME = /\b\d+(?:[.,]\d+)?\s?(kg|g|lb|oz|ml|cl|l|un|pk|ct)\b/gi;

/** Removes what small models tend to add: notes in brackets, text after a colon, an equals sign or a semicolon, sizes. */
export function cleanModelName(text: string): string {
  return sentenceCase(
    text
      .replace(/[([{=].*$/, ' ')
      .replace(/[:;].*$/, ' ')
      .replace(SIZE_IN_NAME, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function words(text: string): Set<string> {
  return new Set(
    normName(text)
      .split(' ')
      .filter((w) => w.length >= 3)
      .map((w) => w.slice(0, 5)),
  );
}

function overlap(answer: string, line: ModelLine): number {
  const own = words(`${line.raw} ${line.hint ?? ''}`);
  let n = 0;
  words(answer).forEach((w) => {
    if (own.has(w)) n += 1;
  });
  return n;
}

/**
 * True when the answer shares nothing with its own line but matches another
 * line of the batch: the model has shifted its answers by a line.
 */
export function looksShifted(answer: string, index: number, batch: ModelLine[]): boolean {
  if (overlap(answer, batch[index]) > 0) return false;
  return batch.some((other, j) => j !== index && overlap(answer, other) > 0);
}
