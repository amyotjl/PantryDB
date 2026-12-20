import { Model } from '@nozbe/watermelondb';
import type { RecipeDraft, RecipeIngredient, RecipeStep } from '../recipe/recipePrompt';
import { database } from './index';
import { Journal } from './journal';
import { Recipe } from './models';

const recipes = () => database.get<Recipe>('recipes');

function setRaw(record: Model, values: Record<string, string | number | boolean | null>): void {
  for (const key of Object.keys(values)) {
    (record as any)._setRaw(key, values[key]);
  }
}

export interface RecipeSource {
  url: string;
  caption: string;
  readBy: 'model' | 'rules';
}

/** Saves a recipe read from a post. A post shared again replaces its earlier copy. */
export async function saveRecipe(draft: RecipeDraft, source: RecipeSource): Promise<Recipe> {
  const values = {
    title: draft.title,
    source_url: source.url,
    caption: source.caption,
    language: draft.language,
    servings: draft.servings,
    prep_minutes: draft.prepMinutes,
    cook_minutes: draft.cookMinutes,
    ingredients_json: JSON.stringify(draft.ingredients),
    steps_json: JSON.stringify(draft.steps),
    read_by: source.readBy,
  };
  return database.write(async () => {
    const all = source.url ? await recipes().query().fetch() : [];
    const existing = all.find((r) => r.sourceUrl === source.url);
    if (existing) {
      await existing.update((r) => setRaw(r, values));
      return existing;
    }
    return recipes().create((r) => setRaw(r, values));
  });
}

/** Returns a journal that Undo can use to bring the recipe back. */
export async function deleteRecipe(recipe: Recipe): Promise<Journal> {
  const journal = new Journal();
  await database.write(async () => {
    journal.keep(recipe);
    await recipe.destroyPermanently();
  });
  return journal;
}

function parseList<T>(json: string): T[] {
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function recipeIngredients(recipe: Recipe): RecipeIngredient[] {
  return parseList<RecipeIngredient>(recipe.ingredientsJson);
}

export function recipeSteps(recipe: Recipe): RecipeStep[] {
  return parseList<RecipeStep>(recipe.stepsJson);
}
