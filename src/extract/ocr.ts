import TextRecognition from '@react-native-ml-kit/text-recognition';
import { groupRows, OcrLine } from './rows';

export interface OcrResult {
  rows: string[];
  text: string;
  /** The raw OCR fragments with positions, kept for test data. */
  lines: OcrLine[];
}

/** Runs Google ML Kit text recognition on the phone and returns the receipt as rows of text. */
export async function readReceiptText(imageUri: string): Promise<OcrResult> {
  const result = await TextRecognition.recognize(imageUri);
  const lines: OcrLine[] = [];
  let missingFrames = false;

  for (const block of result.blocks ?? []) {
    for (const line of block.lines ?? []) {
      const frame = line.frame;
      if (!frame) {
        missingFrames = true;
        continue;
      }
      lines.push({
        text: line.text,
        left: frame.left,
        top: frame.top,
        width: frame.width,
        height: frame.height,
      });
    }
  }

  const rows =
    lines.length && !missingFrames
      ? groupRows(lines)
      : (result.text ?? '').split('\n').map((r) => r.trim()).filter(Boolean);

  return { rows, text: rows.join('\n'), lines };
}
