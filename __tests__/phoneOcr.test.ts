import { readFileSync } from 'fs';
import { join } from 'path';
import { parseReceiptRows } from '../src/extract/heuristics';
import { cleanModelName, looksShifted } from '../src/extract/modelText';
import { groupRows, OcrLine } from '../src/extract/rows';

// OCR fragments exactly as ML Kit returned them on a Pixel 7 for the two
// receipts in testPhotos/, taken from a database export.
function load(n: number): OcrLine[] {
  return JSON.parse(readFileSync(join(__dirname, 'fixtures', `maxi-ocr-${n}.json`), 'utf8')).ocrLines;
}

const NOW = new Date(2026, 10, 28).getTime();

describe('real phone OCR, receipt of 9 Nov', () => {
  const parsed = parseReceiptRows(groupRows(load(1)), NOW);

  it('finds the 20 products and no price notes', () => {
    expect(parsed.lines.map((l) => l.raw)).toEqual([
      'CLSO ITL PEP ONI',
      'SN FUSILLI',
      'PC SELS MAR MEDI',
      'PC GRAINS POIVRE',
      'KLGS MW BSGR',
      'ARBELLA ORZO',
      'BD CARI THAI',
      'QUEBON CRM 15 %',
      'PC CHED SS LACT',
      'OEUFS GROS',
      '0UTAOU LAIT 2 %',
      'PC TOMATE SWEET',
      'DM POIVRONS 4 UN',
      'PCBIO J EPINARDS',
      'BANANES',
      'SRDO PSTO BASILC',
      'SAPUTO FROMAGE',
      'SAPU FROMAG FETA',
      'BRSN AIL FIN HRB',
      'TIMBRE PHY GAGNEQ',
    ]);
  });

  it('reads quantities and weights despite OCR spacing', () => {
    const by = (raw: string) => parsed.lines.find((l) => l.raw === raw)!;
    expect(by('ARBELLA ORZO').quantity).toBe(4);
    expect(by('OEUFS GROS').quantity).toBe(1);
    expect(by('BANANES').unit).toBe('1.195 kg');
  });

  it('reads store and date', () => {
    expect(parsed.storeKey).toBe('maxi');
    const d = new Date(parsed.purchasedAt as number);
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 11, 9]);
  });
});

describe('real phone OCR, receipt of 15 Nov', () => {
  const parsed = parseReceiptRows(groupRows(load(2)), NOW);

  it('finds the 8 products with prices like "4. 49" removed', () => {
    expect(parsed.lines.map((l) => l.raw)).toEqual([
      'PC JUS ORANGE SP',
      'SN JUS DE POMME',
      'SN BEURRE',
      'OUTAOU LAIT 2 %',
      'BANANES',
      'FRAMBOISES',
      'STRAWBERRIES',
      'BLEUETS',
    ]);
    expect(parsed.lines[2].quantity).toBe(2);
    expect(parsed.lines[4].unit).toBe('1.470 kg');
  });

  it('repairs item numbers read with letters', () => {
    expect(parsed.lines[1].itemCode?.code).toBe('06038309197');
    expect(parsed.lines[7].itemCode?.gtin).toBe('0815887010260');
  });
});

describe('language model answers', () => {
  it('keeps only the name', () => {
    expect(cleanModelName('Italienne de saucisson (category: sauces)')).toBe('Italienne de saucisson');
    expect(cleanModelName('Sel; category: salt')).toBe('Sel');
    expect(cleanModelName('Beurre 454 g')).toBe('Beurre');
  });

  it('spots answers that belong to a neighbouring line', () => {
    const batch = [
      { raw: 'SRDO PSTO BASILC', hint: 'Basil Pesto de basilic' },
      { raw: 'SAPUTO FROMAGE', hint: 'Fromage Parmesan Rapé' },
      { raw: 'SAPU FROMAG FETA', hint: 'Feta origan' },
    ];
    expect(looksShifted('Pesto', 0, batch)).toBe(false);
    expect(looksShifted('Basil pesto', 1, batch)).toBe(true);
    expect(looksShifted('Parmesan', 1, batch)).toBe(false);
    expect(looksShifted('Fraises', 2, batch)).toBe(false);
  });
});
