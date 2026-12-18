import type { Loc } from '../theme';

/** Key used to decide that two differently typed names are the same product. */
export function normName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word))
    .join(' ');
}

const FREEZER = [
  'frozen', 'surgele', 'congele', 'ice cream', 'creme glacee', 'glace', 'popsicle', 'sorbet',
  'frz', 'pizza', 'fries', 'frites', 'waffle', 'gaufre',
];
const FRIDGE = [
  'milk', 'lait', 'mlk', 'cream', 'creme', 'yogurt', 'yogourt', 'yaourt', 'cheese', 'fromage',
  'cheddar', 'chdr', 'mozzarella', 'butter', 'beurre', 'egg', 'oeuf', 'ham', 'jambon', 'bacon',
  'chicken', 'poulet', 'beef', 'boeuf', 'pork', 'porc', 'sausage', 'saucisse', 'turkey', 'dinde',
  'fish', 'poisson', 'salmon', 'saumon', 'tofu', 'juice', 'jus', 'lettuce', 'laitue', 'salad',
  'salade', 'spinach', 'epinard', 'carrot', 'carotte', 'celery', 'celeri', 'broccoli', 'brocoli',
  'poivron', 'cucumber', 'concombre', 'mushroom', 'champignon', 'berry', 'berries',
  'fraise', 'bleuet', 'grape', 'margarine', 'hummus', 'houmous', 'steak',
  'hache', 'kefir', 'feta', 'parmesan', 'brie',
];

/** Best guess of where an item is stored, from English and French keywords. */
export function guessLocation(name: string): Loc {
  const n = ` ${normName(name)} `;
  const has = (words: string[]) => words.some((w) => n.includes(` ${w} `));
  if (has(FREEZER)) return 'freezer';
  if (has(FRIDGE)) return 'fridge';
  return 'cupboard';
}

export function sentenceCase(text: string): string {
  const t = text.trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}
