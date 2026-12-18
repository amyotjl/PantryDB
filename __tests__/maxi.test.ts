import { classifyCode, gtinCheckDigit, repairDigits } from '../src/extract/codes';
import { detectLanguage, detectStore, findDate, parseReceiptRows } from '../src/extract/heuristics';
import { isSimilar, rawKey } from '../src/extract/match';
import { productLocation, productName, ProductInfo } from '../src/extract/productInfo';
import { resolveLine } from '../src/extract/resolve';

// The two Maxi receipts in testPhotos/, transcribed row by row as ML Kit
// should return them when names and prices are grouped correctly.
const NOW = new Date(2026, 10, 26, 20, 0).getTime();

const RECEIPT_1 = [
  'maxi &cie',
  'MAXI&CIE GATINEAU DU PLATEAU (#7566)',
  '1 BOUL DU PLATEAU, GATINEAU, 819-777-2747',
  'Bienvenue #',
  '22-PRODUITS LAITIERS',
  '06038309091 PC JUS ORANGE SP RJ  4.49',
  'CONSIGNE 1  0.10',
  '06038309197 SN JUS DE POMME FPRJ  3.50',
  '(2)06038368500 SN BEURRE RJ',
  '2 @ $6.00  12.00',
  '85645100093 OUTAOU LAIT 2 % RQ  4.54',
  'CONSIGNE 1  0.10',
  '27-FRUITS ET LEGUMES',
  '4011 BANANES RJ',
  '1.470 kg @ $1.74/kg  2.56',
  '71575610001 FRAMBOISES RJ  4.00',
  '71575620002 STRAWBERRIES RJ  5.99',
  '81588701026 BLEUETS RJ  4.99',
  'BANANES  200 Pts',
  'SOUS-TOTAL  42.27',
  'F=T.P.S 5%  3.50 @ 5.000%  0.18',
  'P=TVQ 9.975% 3.50 @ 9.975%  0.35',
  'TOTAL  42.80',
  "NOMBRE D'ARTICLES: 9",
  'Type de Trans.: ACHAT',
  'Compte: VISA  42,80 CAD$',
  'DateTime: 26/11/15 08:41:46',
  'CREDIT  42.80',
];

const RECEIPT_2 = [
  'MAXI&CIE GATINEAU DU PLATEAU (#7566)',
  '1 BOUL DU PLATEAU, GATINEAU, 819-777-2747',
  '21-EPICERIE',
  '05700001247 CLSO ITL PEP ONI RJ  3.00',
  '06038378184 SN FUSILLI RJ  2.00',
  '06038397655 PC SELS MAR MEDI RJ  7.29',
  '06038397657 PC GRAINS POIVRE RJ  8.00',
  '06410014223 KLGS MW BSGR RJ  5.50',
  '(4)19489900001 ARBELLA ORZO RJ',
  '4 @ $1.50  6.00',
  '67277411607 BD CARI THAI RJ  4.50',
  '22-PRODUITS LAITIERS',
  '05587276055 QUEBON CRM 15 % RJ  3.75',
  '06038313752 PC CHED SS LACT RJ  6.00',
  '06038366414 OEUFS GROS RJ',
  '$2.99 lmt 6, $4.17 ch',
  '1 @ $2.99 ch  2.99',
  '85645100092 OUTAOU LAIT 2 % RQ  2.31',
  'CONSIGNE 1  0.10',
  '27-FRUITS ET LEGUMES',
  '06038309589 PC TOMATE SWEET RJ  7.00',
  '06038385893 DM POIVRONS 4 UN RJ  4.77',
  '06038399157 PCBIO J EPINARDS RJ  5.99',
  '4011 BANANES RJ',
  '1.195 kg @ $1.74/kg  2.08',
  '35-CHARCUTERIE',
  '05582301915 SRDO PSTO BASILC RJ  4.99',
  '06354933120 SAPUTO FROMAGE RJ  7.99',
  '06354999384 SAPU FROMAG FETA RJ  6.79',
  '07981300011 BRSN AIL FIN HRB RJ  7.49',
  '41-MAISON',
  '(4)24632 TIMBRE PHY GAGNE Q',
  '4 @ $0.00  0.00',
  'SOUS-TOTAL  98.54',
  'TOTAL  98.54',
  "NOMBRE D'ARTICLES: 22",
  'DateTime: 26/11/09 18:01:21',
];

describe('Maxi receipt 1', () => {
  const parsed = parseReceiptRows(RECEIPT_1, NOW);

  it('finds every product and nothing else', () => {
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
  });

  it('reads item numbers, quantities and weights', () => {
    const beurre = parsed.lines[2];
    expect(beurre.itemCode?.gtin).toBe('0060383685003');
    expect(beurre.quantity).toBe(2);
    expect(parsed.lines[1].quantity).toBe(1);
    const bananes = parsed.lines[4];
    expect(bananes.itemCode).toEqual({ code: '4011', kind: 'plu', gtin: '' });
    expect(bananes.unit).toBe('1.470 kg');
  });

  it('reads store, language and the year-first date', () => {
    expect(parsed.store).toBe('Maxi');
    expect(parsed.storeKey).toBe('maxi');
    expect(parsed.language).toBe('fr');
    const d = new Date(parsed.purchasedAt as number);
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 11, 15]);
  });
});

describe('Maxi receipt 2', () => {
  const parsed = parseReceiptRows(RECEIPT_2, NOW);

  it('finds all 20 product lines, including the unpriced and the not-food one', () => {
    expect(parsed.lines).toHaveLength(20);
    expect(parsed.lines.map((l) => l.raw)).toContain('OEUFS GROS');
    expect(parsed.lines[parsed.lines.length - 1].raw).toBe('TIMBRE PHY GAGNE');
  });

  it('keeps quantity prefixes on the right line', () => {
    const orzo = parsed.lines.find((l) => l.raw === 'ARBELLA ORZO');
    expect(orzo?.quantity).toBe(4);
    const eggs = parsed.lines.find((l) => l.raw === 'OEUFS GROS');
    expect(eggs?.quantity).toBe(1);
    const pesto = parsed.lines.find((l) => l.raw === 'SRDO PSTO BASILC');
    expect(pesto?.quantity).toBe(1);
  });

  it('flags shorthand for review and leaves plain names alone', () => {
    const check = (raw: string) => parsed.lines.find((l) => l.raw === raw)?.needsCheck;
    expect(check('CLSO ITL PEP ONI')).toBe(true);
    expect(check('KLGS MW BSGR')).toBe(true);
    expect(check('SRDO PSTO BASILC')).toBe(true);
    expect(check('OEUFS GROS')).toBe(false);
    expect(check('BANANES')).toBe(false);
    expect(check('SAPUTO FROMAGE')).toBe(false);
  });

  it('turns the printed number into the product barcode', () => {
    const sauce = parsed.lines[0];
    expect(sauce.raw).toBe('CLSO ITL PEP ONI');
    expect(sauce.itemCode?.gtin).toBe('0057000012472');
    expect(sauce.needsCheck).toBe(true);
  });

  it('reads 9 Nov 2026', () => {
    const d = new Date(parsed.purchasedAt as number);
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([2026, 11, 9]);
  });
});

describe('item numbers', () => {
  it('computes UPC and EAN check digits', () => {
    expect(gtinCheckDigit('05700001247')).toBe(2);
    expect(gtinCheckDigit('06038368500')).toBe(3);
    expect(gtinCheckDigit('400638133393')).toBe(1);
  });

  it('classifies codes by length', () => {
    expect(classifyCode('4011')?.kind).toBe('plu');
    expect(classifyCode('05700001247')?.gtin).toBe('0057000012472');
    expect(classifyCode('4006381333931')?.gtin).toBe('4006381333931');
    expect(classifyCode('1234567')?.kind).toBe('store');
  });

  it('repairs digits misread as letters', () => {
    expect(repairDigits('0603830909l')).toBe('06038309091');
    expect(repairDigits('O60383O9091')).toBe('06038309091');
    expect(repairDigits('BANANES')).toBeNull();
  });
});

describe('dates, store and language', () => {
  it('prefers the reading closest to today, never in the future', () => {
    const at = (rows: string[]) => {
      const d = new Date(findDate(rows, NOW) as number);
      return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
    };
    expect(at(['26/11/15 08:41'])).toEqual([2026, 11, 15]);
    expect(at(['14/11/2026'])).toEqual([2026, 11, 14]);
    expect(at(['11/14/2026'])).toEqual([2026, 11, 14]);
    expect(at(['Nov 14, 2026'])).toEqual([2026, 11, 14]);
  });

  it('detects English receipts', () => {
    expect(detectLanguage(['SUBTOTAL 12.00', 'HST 1.56', 'TOTAL 13.56', 'THANK YOU', 'MILK 2L 4.59'])).toBe('en');
    expect(detectLanguage(RECEIPT_2)).toBe('fr');
  });

  it('recognises chains and falls back to the first header line', () => {
    expect(detectStore(['IGA EXTRA', 'TOTAL 1.00']).store).toBe('IGA');
    expect(detectStore(['FRESH MARKET', '123 MAIN']).store).toBe('Fresh market');
  });
});

describe('knowledge-bank matching', () => {
  it('treats OCR look-alikes as the same text', () => {
    expect(rawKey('PC JUS ORANGE SP')).toBe(rawKey('PC JUS 0RANGE SP'));
    expect(isSimilar(rawKey('SAPU FROMAG FETA'), rawKey('SAPU FROMAC FETA'))).toBe(true);
    expect(isSimilar(rawKey('SN BEURRE'), rawKey('SN FUSILLI'))).toBe(false);
  });
});

describe('choosing a name for a line', () => {
  const line = parseReceiptRows(RECEIPT_2, NOW).lines[0];
  const sauce: ProductInfo = {
    gtin: '0057000012472',
    name: 'Italian Sausage, Peppers & Onions',
    nameFr: '',
    nameEn: 'Italian Sausage, Peppers & Onions',
    brands: 'Classico',
    categories: ['plant-based-foods', 'sauces', 'pasta-sauces'],
  };

  it('uses what was remembered first', () => {
    const r = resolveLine(line, { name: 'Sauce pour pâtes', location: 'cupboard', how: 'barcode' }, sauce, null, 'fr');
    expect(r).toMatchObject({ name: 'Sauce pour pâtes', source: 'remembered', needsCheck: false });
  });

  it('uses the model when it gives an answer, placed by the database categories', () => {
    const r = resolveLine(line, null, sauce, { name: 'Sauce pour pâtes', location: 'fridge', echoed: false }, 'fr');
    expect(r).toMatchObject({ name: 'Sauce pour pâtes', location: 'cupboard', source: 'model', needsCheck: false });
  });

  it('flags a name the model gave to two lines', () => {
    const r = resolveLine(line, null, sauce, { name: 'Pesto', location: 'fridge', echoed: false, doubtful: true }, 'fr');
    expect(r.needsCheck).toBe(true);
  });

  it('rejects an echo of an abbreviation and falls back to the database', () => {
    const r = resolveLine(line, null, sauce, { name: 'Clso itl pep oni', location: 'fridge', echoed: true }, 'fr');
    expect(r).toMatchObject({ name: 'Italian sausage', source: 'database' });
  });

  it('flags a model guess made without a barcode hint', () => {
    const r = resolveLine(line, null, null, { name: 'Chorizo', location: 'fridge', echoed: false }, 'fr');
    expect(r.needsCheck).toBe(true);
  });

  it('keeps the printed text when nothing else is known', () => {
    expect(resolveLine(line, null, null, null, 'fr')).toMatchObject({ source: 'printed', needsCheck: true });
  });
});

describe('barcode database names', () => {
  const berries: ProductInfo = {
    gtin: '0715756200023',
    name: 'Strawberries',
    nameFr: "Driscoll's strawberries",
    nameEn: 'Strawberries',
    brands: "Driscoll's",
    categories: ['fruits', 'berries', 'strawberries'],
  };

  it('picks the receipt language and removes the brand', () => {
    expect(productName(berries, 'fr')).toBe('Strawberries');
    expect(productName(berries, 'en')).toBe('Strawberries');
  });

  it('keeps only the simple part of a long database name', () => {
    const cheddar = { ...berries, name: '', nameFr: 'Cheddar fort - sans lactose', brands: 'OLD FORT' };
    expect(productName(cheddar, 'fr')).toBe('Cheddar fort');
    const juice = { ...berries, nameFr: '', name: 'Pulp-Free 100% Orange Juice', brands: "President's Choice" };
    expect(productName(juice, 'fr')).toBe('Pulp-free 100% orange juice');
  });

  it('places products from their categories', () => {
    expect(productLocation(berries, 'Strawberries')).toBe('fridge');
    expect(productLocation({ ...berries, categories: ['frozen-foods'] }, 'Peas')).toBe('freezer');
  });
});
