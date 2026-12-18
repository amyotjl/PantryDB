// The prompt, examples and answer checks for the language model. Nothing here
// touches native code, so the same prompt runs in the app (llama.rn) and on a
// computer (scripts/try-model.ts against llama-server).
import type { Loc } from '../theme';
import type { Lang } from './heuristics';
import type { Example } from './knowledge';
import { cleanModelName, looksShifted, ModelLine } from './modelText';
import { normName } from './text';

export interface ModelAnswer {
  name: string;
  location: Loc;
  /** The model only repeated the printed text: right for plain names, no help for abbreviations. */
  echoed: boolean;
  /** The model gave the same name to a different line of the receipt, a sign it lost its place. */
  doubtful?: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface PromptOptions {
  lang: Lang;
  store: string;
  examples: Example[];
}

const LANGUAGE_NAME: Record<Lang, string> = { fr: 'French', en: 'English' };

export function systemPrompt(lang: Lang, store: string): string {
  return [
    `You name the products on a grocery receipt${store ? ` from ${store}` : ''}.`,
    'Each input line is "number: printed text", sometimes followed by "= database name" when a product database knows the barcode.',
    'The printed text is abbreviated and may contain reading errors. The database name is reliable but long.',
    `For every line, write the simplest everyday name of the product, one to three words, in ${LANGUAGE_NAME[lang]}, as a shopper would write it on a list: salt, fusilli, butter, eggs, pasta sauce, cheddar.`,
    "Never include a brand or store brand (PC, Sans Nom, Classico, Saputo, Kellogg's), a variety, a size, a weight, a price, a category or anything in brackets.",
    'When you cannot tell what the product is, answer "?" as the name. A wrong guess is worse than "?".',
    'Choose where it is stored at home: fridge, freezer or cupboard. Use not_food for anything that is not food or drink, such as bags, stamps, cleaning products or fees.',
    'Return one entry per input line, with the same line numbers, in order.',
  ].join(' ');
}

export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          line: { type: 'integer' },
          name: { type: 'string' },
          category: { type: 'string', enum: ['fridge', 'freezer', 'cupboard', 'not_food'] },
        },
        required: ['line', 'name', 'category'],
      },
    },
  },
  required: ['items'],
};

const CATEGORY_TO_LOC: Record<string, Loc> = {
  fridge: 'fridge',
  freezer: 'freezer',
  cupboard: 'cupboard',
  not_food: 'none',
};
const LOC_TO_CATEGORY: Record<Loc, string> = {
  fridge: 'fridge',
  freezer: 'freezer',
  cupboard: 'cupboard',
  none: 'not_food',
};

type ExampleRow = { raw: string; hint?: string; name: string; category: string };

// Built-in worked examples, used until the knowledge bank has enough of the user's own.
const BUILT_IN: Record<Lang, ExampleRow[]> = {
  fr: [
    { raw: 'PC SELS MAR MEDI', hint: 'Sel marins', name: 'Sel', category: 'cupboard' },
    { raw: 'SN FUSILLI', hint: 'rotini', name: 'Fusilli', category: 'cupboard' },
    { raw: 'CLSO ITL PEP ONI', hint: 'Italian Sausage, Peppers & Onions', name: 'Sauce pour pâtes', category: 'cupboard' },
    { raw: 'PC CHED SS LACT', hint: 'Cheddar fort - sans lactose', name: 'Cheddar', category: 'fridge' },
    { raw: 'STRAWBERRIES', hint: "Driscoll's strawberries", name: 'Fraises', category: 'fridge' },
    { raw: 'PC JUS ORANGE SP', name: "Jus d'orange", category: 'fridge' },
    { raw: 'TIMBRE PHY GAGNE', name: 'Timbres', category: 'not_food' },
    { raw: 'XQ BRT 4K', name: '?', category: 'cupboard' },
  ],
  en: [
    { raw: 'PC SEA SALT MED', hint: 'Mediterranean sea salt', name: 'Salt', category: 'cupboard' },
    { raw: 'SN FUSILLI', hint: 'rotini', name: 'Fusilli', category: 'cupboard' },
    { raw: 'CLSO ITL PEP ONI', hint: 'Italian Sausage, Peppers & Onions', name: 'Pasta sauce', category: 'cupboard' },
    { raw: 'PC CHED LACT FREE', hint: 'Old cheddar - lactose free', name: 'Cheddar', category: 'fridge' },
    { raw: 'FRAMBOISES', hint: "Driscoll's raspberries", name: 'Raspberries', category: 'fridge' },
    { raw: '2% MLK 4L', name: 'Milk', category: 'fridge' },
    { raw: 'PAPR TWL 6RL', name: 'Paper towels', category: 'not_food' },
    { raw: 'XQ BRT 4K', name: '?', category: 'cupboard' },
  ],
};

export function formatLines(rows: { raw: string; hint?: string }[]): string {
  return rows.map((l, i) => `${i + 1}: ${l.raw}${l.hint ? ` = ${l.hint}` : ''}`).join('\n');
}

/** Reads JSON, tolerating text around the object, which small models sometimes add. */
export function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('The model did not return JSON');
  }
}

// Small models lose their place in long lists, so lines are sent a few at a time.
export const BATCH_SIZE = 6;

/** The token budget for one batch's answer. */
export function maxTokensFor(batch: ModelLine[]): number {
  return 80 + batch.length * 40;
}

/**
 * The conversation sent for every batch: the instructions, one worked example
 * (the user's own confirmed lines first, then the built-in ones) and the batch.
 */
export function buildMessages(batch: ModelLine[], opts: PromptOptions, system = systemPrompt(opts.lang, opts.store)): ChatMessage[] {
  const own: ExampleRow[] = opts.examples.map((e) => ({
    raw: e.raw,
    name: e.name,
    category: LOC_TO_CATEGORY[e.location],
  }));
  const examples = [...own.slice(0, 4), ...BUILT_IN[opts.lang]].slice(0, 10);
  const exampleOutput = JSON.stringify({
    items: examples.map((e, i) => ({ line: i + 1, name: e.name, category: e.category })),
  });
  return [
    { role: 'system', content: system },
    { role: 'user', content: formatLines(examples) },
    { role: 'assistant', content: exampleOutput },
    { role: 'user', content: formatLines(batch) },
  ];
}

/**
 * Reads the model's reply for one batch. Returns null for a line when the model
 * was unsure, skipped it or answered out of place.
 */
export function readBatchAnswer(text: string, batch: ModelLine[]): (ModelAnswer | null)[] {
  let parsed: any = null;
  try {
    parsed = parseJson(text);
  } catch {
    parsed = null;
  }
  const byLine = new Map<number, { name: string; category: string }>();
  for (const item of Array.isArray(parsed?.items) ? parsed.items : []) {
    if (typeof item?.line === 'number' && typeof item?.name === 'string') byLine.set(item.line, item);
  }
  return batch.map((line, i) => {
    const hit = byLine.get(i + 1);
    const name = hit ? cleanModelName(hit.name) : '';
    if (!hit || name.length < 2 || hit.name.includes('?') || looksShifted(name, i, batch)) return null;
    return {
      name,
      location: CATEGORY_TO_LOC[hit.category] ?? 'cupboard',
      echoed: normName(name) === normName(line.raw),
    };
  });
}

/** The same name for two lines with different printed text means the model mixed them up. */
export function markDoubtful(answers: (ModelAnswer | null)[], lines: ModelLine[]): (ModelAnswer | null)[] {
  const byName = new Map<string, Set<string>>();
  answers.forEach((a, i) => {
    if (!a) return;
    const key = normName(a.name);
    const raws = byName.get(key) ?? new Set<string>();
    raws.add(normName(lines[i].raw));
    byName.set(key, raws);
  });
  return answers.map((a) => (a && (byName.get(normName(a.name))?.size ?? 0) > 1 ? { ...a, doubtful: true } : a));
}
