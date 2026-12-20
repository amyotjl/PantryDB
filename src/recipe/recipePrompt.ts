// The prompt and answer checks for reading a recipe out of an Instagram caption.
// The model only finds and copies: which lines are ingredients, which sentences
// are steps. Quantities and units are read by code (ingredient.ts), and every
// line the model gives must be found in the caption. Nothing here touches native
// code, so the same prompt runs in the app (llama.rn) and on a computer
// (scripts/try-recipe.ts against llama-server).
import type { Lang } from '../extract/heuristics';
import { ChatMessage, parseJson } from '../extract/modelPrompt';
import { normName, sentenceCase } from '../extract/text';
import { captionLanguage, cleanCaption, pointsElsewhere, stripEmoji } from './caption';
import { ingredientHeading, normalizeFractions, ParsedIngredient, parseIngredientLine } from './ingredient';

export interface RecipeIngredient extends ParsedIngredient {
  /** The heading the ingredient sits under ("For the sauce"), or "". */
  section: string;
  /** The model's line is close to, but not exactly, a line of the caption. */
  needsCheck: boolean;
}

export interface RecipeStep {
  text: string;
  needsCheck: boolean;
}

export interface RecipeDraft {
  title: string;
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  ingredients: RecipeIngredient[];
  steps: RecipeStep[];
  language: Lang;
  /** No ingredient and no step was found. */
  empty: boolean;
  /** Empty, and the caption says the recipe is elsewhere (link in bio, comment a word for a DM). */
  elsewhere: boolean;
  /** Lines the model gave that are not in the caption. Shown nowhere; kept for testing prompts. */
  dropped: string[];
}

export const RECIPE_SYSTEM_PROMPT = [
  'You copy a recipe out of the caption of an Instagram post.',
  'The caption may mix the recipe with a story and with calls to like, save, follow or comment. Ignore those.',
  'ingredients: copy every ingredient line exactly as written, with its quantity and unit, one line per ingredient.',
  'Never change, convert, round or complete a number.',
  'When the ingredient list has headings, such as "For the sauce:", copy each heading as its own line ending with a colon. Leave out the word "Ingredients" itself.',
  'steps: copy the method in order, one action per step. When the method is a paragraph, split it at each sentence.',
  'Copy the words of the caption: do not reword, translate, number or merge them.',
  'title: the name of the dish as the caption gives it.',
  'servings, prep_minutes, cook_minutes: only when the caption states them, otherwise null.',
  'Never add an ingredient, a quantity or a step that is not in the caption.',
  'If the caption has no ingredient list and no method, for example because it says the recipe is in the bio or will be sent by message, set is_recipe to false and leave both lists empty.',
].join(' ');

export const RECIPE_SCHEMA = {
  type: 'object',
  properties: {
    is_recipe: { type: 'boolean' },
    title: { type: 'string' },
    servings: { type: ['integer', 'null'] },
    prep_minutes: { type: ['integer', 'null'] },
    cook_minutes: { type: ['integer', 'null'] },
    ingredients: { type: 'array', items: { type: 'string' } },
    steps: { type: 'array', items: { type: 'string' } },
  },
  required: ['is_recipe', 'title', 'servings', 'prep_minutes', 'cook_minutes', 'ingredients', 'steps'],
};

// One worked example in the caption's language: a story to ignore, headings,
// an "each" line, a method written as a paragraph, a call to follow.
const EXAMPLES: Record<Lang, { caption: string; answer: object }> = {
  en: {
    caption: `Crispy chickpea bowls 🥙 lunch prep done!! You guys loved the last one so here we go
Makes 2 bowls
For the chickpeas:
- 1 can (540 ml) chickpeas, drained
- 1 tbsp olive oil
- 1/2 tsp each cumin and paprika
For the bowl:
- 1 cup cooked rice
- 1 avocado, sliced
Roast the chickpeas with the oil and spices at 425°F for 25 min. Divide the rice between two bowls. Top with chickpeas and avocado.
Save this and follow for more!`,
    answer: {
      is_recipe: true,
      title: 'Crispy chickpea bowls',
      servings: 2,
      prep_minutes: null,
      cook_minutes: null,
      ingredients: [
        'For the chickpeas:',
        '1 can (540 ml) chickpeas, drained',
        '1 tbsp olive oil',
        '1/2 tsp each cumin and paprika',
        'For the bowl:',
        '1 cup cooked rice',
        '1 avocado, sliced',
      ],
      steps: [
        'Roast the chickpeas with the oil and spices at 425°F for 25 min.',
        'Divide the rice between two bowls.',
        'Top with chickpeas and avocado.',
      ],
    },
  },
  fr: {
    caption: `Soupe aux lentilles réconfortante 🍲 parfaite pour les soirées froides!
4 portions
Cuisson 30 min
Ingrédients :
1 oignon, haché
2 c. à soupe d'huile d'olive
1 tasse de lentilles rouges
1 l de bouillon de légumes
1 boîte (398 ml) de lait de coco
Sel et poivre au goût
Faire revenir l'oignon dans l'huile 5 minutes. Ajouter les lentilles, le bouillon et le lait de coco. Laisser mijoter 25 minutes. Saler, poivrer et servir.
Abonnez-vous pour plus de recettes!`,
    answer: {
      is_recipe: true,
      title: 'Soupe aux lentilles réconfortante',
      servings: 4,
      prep_minutes: null,
      cook_minutes: 30,
      ingredients: [
        '1 oignon, haché',
        "2 c. à soupe d'huile d'olive",
        '1 tasse de lentilles rouges',
        '1 l de bouillon de légumes',
        '1 boîte (398 ml) de lait de coco',
        'Sel et poivre au goût',
      ],
      steps: [
        "Faire revenir l'oignon dans l'huile 5 minutes.",
        'Ajouter les lentilles, le bouillon et le lait de coco.',
        'Laisser mijoter 25 minutes.',
        'Saler, poivrer et servir.',
      ],
    },
  },
};

/** The conversation sent for one caption, already cleaned with cleanCaption. */
export function buildRecipeMessages(caption: string, system = RECIPE_SYSTEM_PROMPT): ChatMessage[] {
  const example = EXAMPLES[captionLanguage(caption)];
  return [
    { role: 'system', content: system },
    { role: 'user', content: cleanCaption(example.caption) },
    { role: 'assistant', content: JSON.stringify(example.answer) },
    { role: 'user', content: caption },
  ];
}

/** The answer is mostly copied lines, so it is about as long as the recipe part of the caption. */
export function recipeMaxTokens(caption: string): number {
  return Math.min(1500, Math.round(caption.length / 3) + 150);
}

function compare(text: string): string {
  return normName(normalizeFractions(stripEmoji(text)));
}

function pairs(words: string[]): string[] {
  return words.slice(1).map((w, i) => `${words[i]} ${w}`);
}

/**
 * 1 when the line is in the caption word for word; else the share of its
 * neighbouring word pairs found there. Pairs, not single words: an invented
 * "Serve with garlic bread" shares words with any pasta caption, but not pairs.
 */
function support(line: string, caption: string, captionPairs: Set<string>): number {
  const n = compare(line);
  if (!n) return 0;
  if (` ${caption} `.includes(` ${n} `)) return 1;
  const linePairs = pairs(n.split(' '));
  if (!linePairs.length) return 0;
  return Math.min(0.99, linePairs.filter((p) => captionPairs.has(p)).length / linePairs.length);
}

/** Keeps a number only when the caption has it ("Serves 4"), so the model cannot make one up. */
function statedNumber(value: unknown, caption: string): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return null;
  return new RegExp(`(^|\\D)${value}(\\D|$)`).test(caption) ? value : null;
}

/** Keeps a time only when the caption writes it as one: "15 min", "1 h" (60), "1 hour 30" is not handled. */
function statedMinutes(value: unknown, caption: string): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return null;
  if (new RegExp(`(^|\\D)${value}\\s*(min|mins|minutes?|m\\b)`, 'i').test(caption)) return value;
  if (value % 60 === 0 && new RegExp(`(^|\\D)${value / 60}\\s*(h|hrs?|hours?|heures?)\\b`, 'i').test(caption)) return value;
  return null;
}

function cleanStep(text: string): string {
  return stripEmoji(text)
    .replace(/^(?:[-–—•*·]|\d+[.)]|(?:step|étape|etape)\s*\d+\s*[:.)-]?)\s*/i, '')
    .trim();
}

function cleanTitle(text: string): string {
  const t = stripEmoji(text).replace(/[\s!.:]+$/, '').trim();
  return /[A-Z]/.test(t) && t === t.toUpperCase() ? sentenceCase(t) : t;
}

const INGREDIENTS_WORD = /^ingr[ée]dients?$/i;

/** The result for a caption with no recipe in it, given without asking the model. */
export function noRecipeDraft(caption: string): RecipeDraft {
  return {
    title: '',
    servings: null,
    prepMinutes: null,
    cookMinutes: null,
    ingredients: [],
    steps: [],
    language: captionLanguage(caption),
    empty: true,
    elsewhere: pointsElsewhere(caption),
    dropped: [],
  };
}

const NUMBERED = /^\s*(?:\d+[.)]|(?:step|étape|etape)\s*\d+\s*[:.)-]?)\s+/i;
const LIST_LINE = /^\s*-\s+/;
const STARTS_WITH_QUANTITY = /^\s*(?:-\s*)?(?:\d|[½⅓⅔¼¾⅕⅙⅛⅜⅝⅞])/;

/**
 * A recipe read by rules alone, for when no language model is installed:
 * lines that start with a quantity are ingredients, numbered lines are steps.
 * Every line is marked to check. Takes a caption cleaned with cleanCaption.
 */
export function recipeFromRules(caption: string): RecipeDraft {
  const lines = caption.split('\n').map((l) => l.trim());
  const ingredients: RecipeIngredient[] = [];
  const steps: RecipeStep[] = [];
  let section = '';
  lines.forEach((line, i) => {
    if (!line) return;
    if (NUMBERED.test(line)) {
      const step = cleanStep(line);
      if (step) steps.push({ text: step, needsCheck: true });
      return;
    }
    // "Sauce:", or "Sauce" right above a line that starts with a quantity.
    const next = lines[i + 1] ?? '';
    const heading =
      /:\s*$/.test(line) && line.length < 40
        ? ingredientHeading(line)
        : !/\d/.test(line) && !LIST_LINE.test(line) && line.split(/\s+/).length <= 4 && i > 0 && STARTS_WITH_QUANTITY.test(next)
          ? line.replace(/[\s:]+$/, '')
          : null;
    if (heading !== null) {
      section = INGREDIENTS_WORD.test(heading) || /^(?:directions|instructions|method|steps|pr[ée]paration|[ée]tapes)$/i.test(heading) ? '' : heading;
      return;
    }
    if (!STARTS_WITH_QUANTITY.test(line) && !LIST_LINE.test(line)) return;
    for (const parsed of parseIngredientLine(stripEmoji(line))) {
      // A quantity and a name, or a listed name of a few words ("- salt").
      if (parsed.name && (parsed.quantity !== null || parsed.name.split(' ').length <= 4)) {
        ingredients.push({ ...parsed, section, needsCheck: true });
      }
    }
  });
  const firstLine = lines.find(Boolean) ?? '';
  const empty = !ingredients.length && !steps.length;
  return {
    title: cleanTitle(firstLine.length <= 60 ? firstLine : firstLine.split(/[.!?]/)[0].slice(0, 60)),
    servings: null,
    prepMinutes: null,
    cookMinutes: null,
    ingredients,
    steps,
    language: captionLanguage(caption),
    empty,
    elsewhere: empty && pointsElsewhere(caption),
    dropped: [],
  };
}

/**
 * Turns the model's answer into a recipe draft. Lines that are not in the
 * caption are dropped; lines that are close but not exact are marked to check.
 * Throws when the answer is not JSON (usually: cut off by the token limit).
 */
export function readRecipeAnswer(text: string, caption: string): RecipeDraft {
  const parsed = parseJson(text);
  const captionNorm = compare(caption);
  const captionPairs = new Set(pairs(captionNorm.split(' ')));
  const dropped: string[] = [];
  const lines = (v: unknown): string[] =>
    Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean))] : [];

  const ingredients: RecipeIngredient[] = [];
  let section = '';
  for (const line of lines(parsed?.ingredients)) {
    const heading = ingredientHeading(line);
    if (heading !== null) {
      section = INGREDIENTS_WORD.test(heading) ? '' : heading;
      continue;
    }
    const score = support(line, captionNorm, captionPairs);
    if (score < 0.6) {
      dropped.push(line);
      continue;
    }
    for (const parsedLine of parseIngredientLine(stripEmoji(line))) {
      if (parsedLine.name) ingredients.push({ ...parsedLine, section, needsCheck: score < 1 });
    }
  }

  const steps: RecipeStep[] = [];
  for (const line of lines(parsed?.steps)) {
    const step = cleanStep(line);
    const score = support(step, captionNorm, captionPairs);
    if (!step || score < 0.5) {
      if (step) dropped.push(line);
      continue;
    }
    steps.push({ text: step, needsCheck: score < 1 });
  }

  const empty = !ingredients.length && !steps.length;
  return {
    title: typeof parsed?.title === 'string' ? cleanTitle(parsed.title) : '',
    servings: statedNumber(parsed?.servings, caption),
    prepMinutes: statedMinutes(parsed?.prep_minutes, caption),
    cookMinutes: statedMinutes(parsed?.cook_minutes, caption),
    ingredients,
    steps,
    language: captionLanguage(caption),
    empty,
    elsewhere: empty && pointsElsewhere(caption),
    dropped,
  };
}
