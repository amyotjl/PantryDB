// Which pantry item, if any, a recipe ingredient is. Names are compared word by
// word: "lean beef strips" is the pantry's "beef", and "rice" is its
// "basmati rice". Nothing is guessed beyond the words both names share.
import { normName } from '../extract/text';

/** A pantry item, or anything else named the same way (a to-buy list entry). */
export interface PantryEntry {
  normName: string;
}

// Words that describe an ingredient without changing what you buy.
const DESCRIBING = new Set([
  'lean', 'extra', 'fresh', 'freshly', 'ground', 'large', 'small', 'medium', 'chopped', 'diced', 'sliced',
  'minced', 'grated', 'shredded', 'cooked', 'raw', 'whole', 'low', 'fat', 'reduced', 'light', 'organic',
  'boneless', 'skinless', 'strip', 'piece', 'cube', 'frai', 'fraiche', 'hache', 'hachee', 'rape', 'tranche', 'cuit',
  'gros', 'grosse', 'petit', 'petite', 'moyen', 'moyenne', 'of', 'the', 'a', 'de', 'du', 'des', 'la', 'le', 'les',
]);

// Never bought: no reason to suggest them for the list.
const ALWAYS_HAVE = new Set(['water', 'eau', 'hot water', 'cold water', 'eau chaude', 'eau froide', 'ice', 'ice cube']);

function words(norm: string): string[] {
  return norm.split(' ').filter(Boolean);
}

function core(norm: string): string[] {
  const all = words(norm);
  const kept = all.filter((w) => !DESCRIBING.has(w));
  return kept.length ? kept : all;
}

/** True for water and ice: they are in every kitchen. */
export function isAlwaysAtHand(ingredientName: string): boolean {
  return ALWAYS_HAVE.has(normName(ingredientName));
}

/**
 * The pantry item an ingredient is, or null. An item matches when all of its
 * own words are in the ingredient ("beef" in "lean beef strips"), or all the
 * ingredient's main words are in the item ("rice" in "basmati rice"). When
 * several match, the one sharing the most words wins.
 */
export function matchPantry<T extends PantryEntry>(ingredientName: string, pantry: T[]): T | null {
  const ingNorm = normName(ingredientName);
  if (!ingNorm) return null;
  const ing = new Set(words(ingNorm));
  const ingCore = core(ingNorm);

  let best: T | null = null;
  let bestScore = 0;
  for (const item of pantry) {
    if (!item.normName) continue;
    if (item.normName === ingNorm) return item;
    const itemWords = words(item.normName);
    const itemSet = new Set(itemWords);
    const itemCore = core(item.normName);
    const itemInIng = itemCore.every((w) => ing.has(w));
    // "rice" is "basmati rice", but "pepper" is not "green bell pepper".
    const ingInItem = ingCore.every((w) => itemSet.has(w)) && itemCore.length - ingCore.length <= 1;
    if (!itemInIng && !ingInItem) continue;
    const shared = itemWords.filter((w) => ing.has(w)).length;
    if (shared > bestScore) {
      best = item;
      bestScore = shared;
    }
  }
  return best;
}
