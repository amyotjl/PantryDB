import * as FileSystem from 'expo-file-system/legacy';
import { Lang, parseReceiptRows, ParsedLine } from './heuristics';
import { examplesFor, findKnown } from './knowledge';
import { getModelStatus, ModelAnswer, nameWithModel } from './llm';
import { readReceiptText } from './ocr';
import { lookupProducts, ProductInfo, productHint } from './products';
import { DraftLine, LineSource, resolveLine } from './resolve';

export type { DraftLine, LineSource } from './resolve';

export interface Draft {
  receiptId?: string;
  store: string;
  storeKey: string;
  language: Lang;
  purchasedAt: number;
  imageUri: string | null;
  rawText: string;
  ocrJson: string;
  lines: DraftLine[];
  /** How the names were produced, shown to the user on the review screen. */
  note: string;
}

let keyCounter = 0;
export function newKey(): string {
  keyCounter += 1;
  return `line-${Date.now()}-${keyCounter}`;
}

export function emptyDraft(): Draft {
  return {
    store: '',
    storeKey: 'unknown',
    language: 'fr',
    purchasedAt: Date.now(),
    imageUri: null,
    rawText: '',
    ocrJson: '',
    lines: [],
    note: '',
  };
}

const RECEIPT_DIR = `${FileSystem.documentDirectory}receipts/`;

async function keepPhoto(pickedUri: string): Promise<string> {
  await FileSystem.makeDirectoryAsync(RECEIPT_DIR, { intermediates: true });
  const target = `${RECEIPT_DIR}${Date.now()}.jpg`;
  await FileSystem.copyAsync({ from: pickedUri, to: target });
  return target;
}

export async function deletePhoto(uri: string | null): Promise<void> {
  if (uri) await FileSystem.deleteAsync(uri, { idempotent: true });
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Photo in, editable receipt draft out. */
export async function scanReceipt(pickedUri: string, onStage: (stage: string) => void): Promise<Draft> {
  onStage('Saving the photo on this phone');
  const imageUri = await keepPhoto(pickedUri);

  onStage('Reading the text');
  const ocr = await readReceiptText(imageUri);
  const parsed = parseReceiptRows(ocr.rows);
  const { lines, storeKey, language } = parsed;

  onStage('Checking products you bought before');
  const known = await findKnown(lines.map((l) => ({ storeKey, itemCode: l.itemCode, raw: l.raw }))).catch(
    () => lines.map(() => null),
  );

  const gtins = lines.map((l, i) => (known[i] ? '' : l.itemCode?.gtin || '')).filter(Boolean);
  let products = new Map<string, ProductInfo>();
  if (gtins.length) {
    onStage('Looking up barcodes');
    products = await lookupProducts(gtins, (done, total) => onStage(`Looking up barcodes (${done} of ${total})`));
  }
  const productFor = (l: ParsedLine) => (l.itemCode?.gtin ? products.get(l.itemCode.gtin) ?? null : null);

  const unknownIdx = lines.map((_, i) => i).filter((i) => !known[i]);
  const answers: (ModelAnswer | null)[] = lines.map(() => null);
  let modelNote = '';
  const model = await getModelStatus();
  if (model.installed && unknownIdx.length) {
    try {
      onStage('Loading the language model');
      const examples = await examplesFor(storeKey, unknownIdx.map((i) => lines[i].raw)).catch(() => []);
      const modelLines = unknownIdx.map((i) => {
        const product = productFor(lines[i]);
        return { raw: lines[i].raw, hint: product ? productHint(product, language) : undefined };
      });
      const result = await nameWithModel(modelLines, { lang: language, store: parsed.store, examples }, (tokens) =>
        onStage(`Naming ${plural(unknownIdx.length, 'item', 'items')} (${tokens} tokens)`),
      );
      unknownIdx.forEach((lineIndex, j) => {
        answers[lineIndex] = result[j];
      });
    } catch (error) {
      modelNote = ` The language model failed (${error instanceof Error ? error.message : String(error)}).`;
    }
  }

  const draftLines: DraftLine[] = lines.map((line, i) => ({
    key: newKey(),
    ...resolveLine(line, known[i], productFor(line), answers[i], language),
  }));

  const count = (source: LineSource) => draftLines.filter((l) => l.source === source).length;
  const toCheck = draftLines.filter((l) => l.needsCheck).length;
  const parts = [
    count('remembered') ? `${count('remembered')} remembered` : '',
    count('database') ? `${count('database')} from the barcode database` : '',
    count('model') ? `${count('model')} named by the language model` : '',
    count('printed') ? `${count('printed')} as printed` : '',
  ].filter(Boolean);
  let note = parts.length ? `${parts.join(' · ')}.` : '';
  if (toCheck) note += ` Lines marked Check were guessed: compare them with the printed text above each name.`;
  if (!model.installed && count('printed')) note += ' Add a language model in Settings for cleaner names.';
  note += modelNote;
  if (!lines.length) {
    note = ocr.rows.length
      ? 'No product lines were recognised. Add them by hand, or retake the photo closer and flatter.'
      : 'No text was found in the photo. Retake it with more light, or add items by hand.';
  }

  return {
    store: parsed.store,
    storeKey,
    language,
    purchasedAt: parsed.purchasedAt ?? Date.now(),
    imageUri,
    rawText: ocr.text,
    ocrJson: JSON.stringify(ocr.lines),
    lines: draftLines,
    note: note.trim(),
  };
}
