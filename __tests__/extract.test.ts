import { findDate, looksAbbreviated, parseReceiptRows } from '../src/extract/heuristics';
import { groupRows } from '../src/extract/rows';
import { guessLocation, normName } from '../src/extract/text';

describe('groupRows', () => {
  it('joins a name and its price that sit at the same height', () => {
    const rows = groupRows([
      { text: '4.59', left: 300, top: 101, width: 40, height: 20 },
      { text: 'WHL MLK 2L', left: 10, top: 100, width: 120, height: 20 },
      { text: 'LRG EGGS DZ', left: 10, top: 130, width: 120, height: 20 },
      { text: '3.99', left: 300, top: 132, width: 40, height: 20 },
    ]);
    expect(rows).toEqual(['WHL MLK 2L  4.59', 'LRG EGGS DZ  3.99']);
  });

  it('returns nothing for no input', () => {
    expect(groupRows([])).toEqual([]);
  });
});

describe('parseReceiptRows', () => {
  const rows = [
    'FRESH MARKET',
    '123 Main Street',
    '2026-11-14 16:42',
    'WHL MLK 2L  4.59',
    '06038312345 CHDR 400G  6.49 F',
    'BANANAS  1.12',
    '0.540 kg @ $2.07/kg',
    'SPAGHETTI 900G  2.29',
    '2 @ 2.29',
    'COUPON  -1.00',
    'SUBTOTAL  16.78',
    'TPS  0.00',
    'TOTAL  16.78',
    'VISA  16.78',
  ];
  const parsed = parseReceiptRows(rows);

  it('keeps products and drops totals, taxes, payments and discounts', () => {
    expect(parsed.lines.map((l) => l.name)).toEqual(['Whl mlk', 'Chdr', 'Bananas', 'Spaghetti']);
  });

  it('reads the store and the date', () => {
    expect(parsed.store).toBe('Fresh market');
    expect(new Date(parsed.purchasedAt as number).getDate()).toBe(14);
    expect(new Date(parsed.purchasedAt as number).getMonth()).toBe(10);
  });

  it('pulls sizes out of names', () => {
    expect(parsed.lines[0].unit).toBe('2 L');
    expect(parsed.lines[1].unit).toBe('400 g');
  });

  it('attaches weight and multiple lines to the item above', () => {
    expect(parsed.lines[2].unit).toBe('0.540 kg');
    expect(parsed.lines[3].quantity).toBe(2);
  });

  it('flags abbreviations for review and leaves plain names alone', () => {
    expect(parsed.lines[0].needsCheck).toBe(true);
    expect(parsed.lines[2].needsCheck).toBe(false);
  });

  it('handles French receipts with comma decimals', () => {
    const fr = parseReceiptRows(['EPICERIE DU COIN', 'LAIT 2%  4,59', 'SOUS-TOTAL  4,59', 'TVQ  0,00']);
    expect(fr.lines.map((l) => l.name)).toEqual(['Lait 2%']);
  });

  it('returns no lines for text without prices', () => {
    expect(parseReceiptRows(['hello', 'world']).lines).toEqual([]);
  });
});

describe('findDate', () => {
  it('reads day-first numeric dates and month names', () => {
    expect(new Date(findDate(['14/11/2026']) as number).getMonth()).toBe(10);
    expect(new Date(findDate(['Nov 14, 2026']) as number).getDate()).toBe(14);
    expect(findDate(['no date here'])).toBeNull();
  });
});

describe('text helpers', () => {
  it('treats spelling variants as the same product', () => {
    expect(normName('Eggs, Large')).toBe(normName('eggs large'));
    expect(normName('Crème fraîche')).toBe('creme fraiche');
  });

  it('guesses a storage place', () => {
    expect(guessLocation('Whole milk')).toBe('fridge');
    expect(guessLocation('Ice cream')).toBe('freezer');
    expect(guessLocation('Spaghetti')).toBe('cupboard');
  });

  it('spots abbreviations', () => {
    expect(looksAbbreviated('Whl mlk')).toBe(true);
    expect(looksAbbreviated('Olive oil')).toBe(false);
  });
});
