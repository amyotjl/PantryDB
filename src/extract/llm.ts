import * as FileSystem from 'expo-file-system/legacy';
import { initLlama, LlamaContext } from 'llama.rn';
import {
  BATCH_SIZE,
  buildMessages,
  markDoubtful,
  maxTokensFor,
  ModelAnswer,
  PromptOptions,
  readBatchAnswer,
  RESPONSE_SCHEMA,
} from './modelPrompt';
import type { ModelLine } from './modelText';
import { cleanCaption, looksLikeRecipe } from '../recipe/caption';
import {
  buildRecipeMessages,
  noRecipeDraft,
  readRecipeAnswer,
  RECIPE_SCHEMA,
  RecipeDraft,
  recipeFromRules,
  recipeMaxTokens,
} from '../recipe/recipePrompt';

export const MODEL_DIR = `${FileSystem.documentDirectory}models/`;
export const MODEL_PATH = `${MODEL_DIR}model.gguf`;

let context: LlamaContext | null = null;
let loading: Promise<LlamaContext> | null = null;

export interface ModelStatus {
  installed: boolean;
  sizeMb: number;
}

export async function getModelStatus(): Promise<ModelStatus> {
  const info = await FileSystem.getInfoAsync(MODEL_PATH);
  return {
    installed: info.exists,
    sizeMb: info.exists && 'size' in info && info.size ? Math.round(info.size / (1024 * 1024)) : 0,
  };
}

/** Moves a .gguf file the user picked into the app's private storage. */
export async function installModel(pickedUri: string): Promise<void> {
  await releaseModel();
  await FileSystem.makeDirectoryAsync(MODEL_DIR, { intermediates: true });
  await FileSystem.deleteAsync(MODEL_PATH, { idempotent: true });
  await FileSystem.moveAsync({ from: pickedUri, to: MODEL_PATH });
}

export async function removeModel(): Promise<void> {
  await releaseModel();
  await FileSystem.deleteAsync(MODEL_PATH, { idempotent: true });
}

export async function releaseModel(): Promise<void> {
  if (loading) await loading.catch(() => undefined);
  if (context) {
    const ctx = context;
    context = null;
    await ctx.release();
  }
}

function getContext(): Promise<LlamaContext> {
  if (context) return Promise.resolve(context);
  if (!loading) {
    loading = initLlama({ model: MODEL_PATH, n_ctx: 4096, n_threads: 4, n_gpu_layers: 0 })
      .then((ctx) => {
        context = ctx;
        return ctx;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/**
 * Starts loading the model in the background, so it is ready by the time the
 * photo has been taken and read. Safe to call often; does nothing without a model.
 */
export async function warmUpModel(): Promise<void> {
  if (context || loading) return;
  const status = await getModelStatus().catch(() => null);
  if (!status?.installed) return;
  getContext().catch(() => undefined);
}

export type { ModelLine } from './modelText';
export type { ModelAnswer } from './modelPrompt';

/**
 * Asks the on-device model for the simplest name of each line. It only names
 * and sorts the lines it is given; it cannot add or remove lines.
 * Returns null for a line when the model was unsure or answered out of place.
 */
export async function nameWithModel(
  lines: ModelLine[],
  opts: PromptOptions,
  onProgress: (tokens: number) => void,
): Promise<(ModelAnswer | null)[]> {
  if (!lines.length) return [];
  const ctx = await getContext();

  const answers: (ModelAnswer | null)[] = [];
  let tokens = 0;
  for (let start = 0; start < lines.length; start += BATCH_SIZE) {
    const batch = lines.slice(start, start + BATCH_SIZE);
    const result = await ctx.completion(
      {
        messages: buildMessages(batch, opts),
        response_format: { type: 'json_schema', json_schema: { strict: true, schema: RESPONSE_SCHEMA } },
        temperature: 0,
        n_predict: maxTokensFor(batch),
      },
      () => {
        tokens += 1;
        if (tokens % 8 === 0) onProgress(tokens);
      },
    );
    answers.push(...readBatchAnswer(result.text, batch));
  }
  return markDoubtful(answers, lines);
}

/**
 * Reads the ingredients and steps out of an Instagram caption with the on-device
 * model. The model copies lines; quantities are read by code, and lines that are
 * not in the caption are dropped (see recipePrompt.ts).
 */
export async function extractRecipeWithModel(
  caption: string,
  onProgress: (tokens: number) => void,
): Promise<RecipeDraft> {
  const cleaned = cleanCaption(caption);
  // Given a caption with no amounts at all, a small model invents a recipe.
  if (!looksLikeRecipe(cleaned)) return noRecipeDraft(cleaned);
  const ctx = await getContext();
  let tokens = 0;
  const result = await ctx.completion(
    {
      messages: buildRecipeMessages(cleaned),
      response_format: { type: 'json_schema', json_schema: { strict: true, schema: RECIPE_SCHEMA } },
      temperature: 0,
      n_predict: recipeMaxTokens(cleaned),
    },
    () => {
      tokens += 1;
      if (tokens % 8 === 0) onProgress(tokens);
    },
  );
  return readRecipeAnswer(result.text, cleaned);
}

/**
 * Reads a recipe out of a caption: with the on-device model when one is
 * installed, else by rules alone (every line then marked to check).
 */
export async function extractRecipe(
  caption: string,
  onProgress: (tokens: number) => void,
): Promise<{ draft: RecipeDraft; usedModel: boolean }> {
  const status = await getModelStatus().catch(() => null);
  if (!status?.installed) return { draft: recipeFromRules(cleanCaption(caption)), usedModel: false };
  try {
    return { draft: await extractRecipeWithModel(caption, onProgress), usedModel: true };
  } catch (error) {
    // An answer cut off by the token limit is not JSON; the rules still read the caption.
    console.warn('Recipe model failed, reading by rules', error);
    return { draft: recipeFromRules(cleanCaption(caption)), usedModel: false };
  }
}
