// Reads one ingredient line ("1 1/2 tasse de bleuets frais (ou congelés)") into
// quantity, unit, name and note. Plain rules, French and English, so quantities
// are never left to the language model.

export type Unit =
  | 'g' | 'kg' | 'mg' | 'ml' | 'cl' | 'l' | 'oz' | 'lb'
  | 'tsp' | 'tbsp' | 'cup'
  | 'clove' | 'pinch' | 'handful' | 'can' | 'slice' | 'bunch' | 'sprig' | 'package' | 'stick'
  | '';

export interface ParsedIngredient {
  /** The line as written in the caption. */
  text: string;
  quantity: number | null;
  /** The upper end of a range ("2-3 cloves"), else null. */
  quantityMax: number | null;
  unit: Unit;
  name: string;
  /** Preparation and details: "minced", "to taste", "or frozen". */
  note: string;
}

const UNICODE_FRACTIONS: Record<string, string> = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5',
  '⅙': '1/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
};

// Longest spellings first, so "tablespoons" wins over "t".
const UNIT_WORDS: [Unit, string][] = [
  ['tbsp', String.raw`tablespoons?|tbsps?|tbs|c\.?\s?(?:à|a)\s?(?:s\.|soupe)|cuill?(?:è|e)res?\s(?:à|a)\s?soupe|cuil\.\s?(?:à|a)\s?soupe|c\.s\.?`],
  ['tsp', String.raw`teaspoons?|tsps?|c\.?\s?(?:à|a)\s?(?:t\.|thé|the|café|cafe)|cuill?(?:è|e)res?\s(?:à|a)\s?(?:thé|the|café|cafe)|cuil\.\s?(?:à|a)\s?(?:thé|the|café|cafe)|c\.t\.?`],
  ['cup', String.raw`cups?|tasses?`],
  ['kg', String.raw`kilograms?|kilogrammes?|kilos?|kg`],
  ['mg', String.raw`milligrams?|milligrammes?|mg`],
  ['g', String.raw`grams?|grammes?|gr|g`],
  ['ml', String.raw`millilit(?:er|re)s?|ml`],
  ['cl', String.raw`centilit(?:er|re)s?|cl`],
  ['l', String.raw`lit(?:er|re)s?|l`],
  ['oz', String.raw`ounces?|oz`],
  ['lb', String.raw`pounds?|lbs?|livres?`],
  ['clove', String.raw`cloves?|gousses?`],
  ['pinch', String.raw`pinch(?:es)?|pinc(?:é|e)es?`],
  ['handful', String.raw`handfuls?|poign(?:é|e)es?`],
  ['can', String.raw`cans?|tins?|bo(?:î|i)tes?|conserves?`],
  ['slice', String.raw`slices?|tranches?`],
  ['bunch', String.raw`bunch(?:es)?|bottes?`],
  ['sprig', String.raw`sprigs?|brins?|branches?`],
  ['package', String.raw`packages?|packets?|pkgs?|paquets?|sachets?`],
  ['stick', String.raw`sticks?|b(?:â|a)tons?`],
];

// A unit ends at a space, punctuation or the end, never inside a word ("2 large eggs").
const UNIT_END = String.raw`(?=[\s.,;:()]|$)`;
const UNITS = UNIT_WORDS.map(([unit, words]) => ({ unit, re: new RegExp(`^(?:${words})${UNIT_END}\\.?\\s*`, 'i') }));

// Mixed numbers and fractions first, or "1/2" would be read as 1.
const NUMBER = String.raw`\d+\s+\d+/\d+|\d+/\d+|\d+(?:[.,]\d+)?`;
const QUANTITY = new RegExp(
  `^(${NUMBER})(?:\\s*(?:-|–|to|à|a|ou|or)\\s*(${NUMBER}))?\\s*`,
  'i',
);

function toNumber(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(/\s+/);
  let total = 0;
  for (const part of parts) {
    const frac = /^(\d+)\/(\d+)$/.exec(part);
    const value = frac ? Number(frac[1]) / Number(frac[2]) : Number(part);
    if (!Number.isFinite(value)) return null;
    total += value;
  }
  return Math.round(total * 1000) / 1000;
}

/** "1½" -> "1 1/2", "½" -> "1/2". */
export function normalizeFractions(text: string): string {
  return text
    .replace(/⁄/g, '/')
    .replace(/(\d?)([ \t]?)([½⅓⅔¼¾⅕⅙⅛⅜⅝⅞])/g, (_, whole: string, space: string, f: string) =>
      whole ? `${whole} ${UNICODE_FRACTIONS[f]}` : `${space}${UNICODE_FRACTIONS[f]}`,
    );
}

const TRAILING_NOTES = [
  /\s+(to taste|as needed|for (?:garnish|garnishing|serving|topping|frying|the pan)|optional|au go(?:û|u)t|au besoin|pour (?:garnir|servir|la garniture|d(?:é|e)corer)|facultatif|(?:en )?option(?:nel)?)\s*$/i,
];

function splitNameAndNote(rest: string): { name: string; note: string } {
  const notes: string[] = [];
  let name = rest.replace(/\(([^)]*)\)/g, (_, inside: string) => {
    if (inside.trim()) notes.push(inside.trim());
    return ' ';
  });
  const comma = name.indexOf(',');
  if (comma >= 0) {
    notes.unshift(name.slice(comma + 1).trim());
    name = name.slice(0, comma);
  }
  for (const re of TRAILING_NOTES) {
    const m = re.exec(name);
    if (m) {
      notes.unshift(m[1]);
      name = name.slice(0, m.index);
    }
  }
  return {
    name: name.replace(/\s+/g, ' ').replace(/[\s.:;-]+$/, '').trim(),
    note: notes.filter(Boolean).join(', '),
  };
}

/** "de farine" -> "farine", "d'huile" -> "huile", "of flour" -> "flour". */
function dropLinkWord(text: string): string {
  return text.replace(/^(?:of|de|du|des|d['’])\s*/i, '');
}

function parseOne(text: string): ParsedIngredient {
  const line = normalizeFractions(text).replace(/^[-–—•*·]\s*/, '').trim();
  let quantity: number | null = null;
  let quantityMax: number | null = null;
  let unit: Unit = '';
  let rest = line;

  const q = QUANTITY.exec(rest);
  if (q) {
    quantity = toNumber(q[1]);
    quantityMax = q[2] ? toNumber(q[2]) : null;
    rest = rest.slice(q[0].length);
    // A size in brackets before or after the unit: "1 (400 ml) can", "1 boîte (398 ml) de lait de coco".
    const sizes: string[] = [];
    const takeSize = () => {
      const size = /^\(([^)]*)\)\s*/.exec(rest);
      if (size) {
        if (size[1].trim()) sizes.push(size[1].trim());
        rest = rest.slice(size[0].length);
      }
    };
    takeSize();
    for (const u of UNITS) {
      const m = u.re.exec(rest);
      if (m) {
        unit = u.unit;
        rest = rest.slice(m[0].length);
        break;
      }
    }
    takeSize();
    rest = dropLinkWord(rest);
    const parts = splitNameAndNote(rest);
    return { text, quantity, quantityMax, unit, name: parts.name, note: [...sizes, parts.note].filter(Boolean).join(', ') };
  }

  // "Zest + juice of 1 lemon", "Le jus de 1 citron": the amount is in the middle.
  const inner = /^(.+?)\s+(?:of|de|d['’])\s*(\d+\s+\d+\/\d+|\d+\/\d+|\d+)\s+(.+)$/i.exec(line);
  if (inner) {
    const parts = splitNameAndNote(inner[3]);
    return {
      text,
      quantity: toNumber(inner[2]),
      quantityMax: null,
      unit: '',
      name: parts.name,
      note: [inner[1].trim(), parts.note].filter(Boolean).join(', '),
    };
  }

  const parts = splitNameAndNote(rest);
  return { text, quantity, quantityMax, unit, name: parts.name, note: parts.note };
}

// Salt and pepper are bought and stocked apart, so "salt & pepper" is two
// ingredients. Only this pair: "and" alone would split "mac and cheese".
const SALT_AND_PEPPER = [
  /^(salt)\s*(?:&|\+|,|and)\s*((?:freshly ground |ground |black |white )*pepper)$/i,
  /^(sel)\s*(?:&|\+|,|et)\s*(poivre(?: noir| blanc)?(?: du moulin| moulu)?)$/i,
];

/**
 * Reads an ingredient line. Usually one ingredient; "1/2 tsp each cumin and
 * paprika" gives one per name, with the same amount, and so does "salt & pepper".
 */
export function parseIngredientLine(text: string): ParsedIngredient[] {
  const one = parseOne(text);
  for (const re of SALT_AND_PEPPER) {
    const pair = re.exec(one.name);
    if (pair) return [{ ...one, name: pair[1] }, { ...one, name: pair[2] }];
  }
  const each = /^(?:each|of each)\s+(.+)$/i.exec(one.name) ?? /^(.+?)\s+each$/i.exec(one.name);
  if (!each) return [one];
  const names = each[1]
    .split(/\s*,\s*|\s+(?:and|&)\s+/i)
    .map((n) => n.trim())
    .filter(Boolean);
  if (names.length < 2) return [{ ...one, name: each[1].trim() }];
  return names.map((name) => ({ ...one, name }));
}

/** A heading inside the ingredient list: "For the sauce:", "Pour la garniture :", "Marinade:". */
export function ingredientHeading(text: string): string | null {
  const line = text.replace(/^[-–—•*·]\s*/, '').trim();
  if (/\d/.test(line) || line.length > 40) return null;
  if (/:\s*$/.test(line)) return line.replace(/\s*:\s*$/, '').trim();
  if (/^(?:for (?:the )?|pour (?:le |la |les |l['’])?)\S/i.test(line) && line.split(/\s+/).length <= 5) return line;
  return null;
}
