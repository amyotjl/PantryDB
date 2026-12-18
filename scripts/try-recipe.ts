/**
 * Tries the recipe prompt on a computer, against a local llama-server, with
 * exactly the cleaning, prompt, example and answer checks the app uses.
 *
 *   1. llama-server -m models/qwen2.5-1.5b-instruct-q4_k_m.gguf --jinja -c 4096
 *   2. npm run try-recipe -- [options] <caption files or folders...>
 *
 * Options:
 *   --system <file>   use this system prompt instead of the app's, to try wording changes
 *   --show-prompt     print every message sent to the model
 *   --url <url>       llama-server address (default http://127.0.0.1:8080)
 *
 * Every .txt file in a folder is one caption, in name order.
 * Default input: scripts/prompts/recipe/posts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cleanCaption, looksLikeRecipe } from '../src/recipe/caption';
import {
  buildRecipeMessages,
  noRecipeDraft,
  RecipeIngredient,
  readRecipeAnswer,
  RECIPE_SCHEMA,
  RECIPE_SYSTEM_PROMPT,
  recipeMaxTokens,
} from '../src/recipe/recipePrompt';

function parseArgs(argv: string[]) {
  const opts = { system: '', showPrompt: false, url: 'http://127.0.0.1:8080', inputs: [] as string[] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} needs a value`);
      return v;
    };
    if (arg === '--system') opts.system = value();
    else if (arg === '--show-prompt') opts.showPrompt = true;
    else if (arg === '--url') opts.url = value().replace(/\/$/, '');
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else opts.inputs.push(arg);
  }
  if (!opts.inputs.length) opts.inputs.push('scripts/prompts/recipe/posts');
  return opts;
}

function inputFiles(paths: string[]): string[] {
  return paths.flatMap((p) =>
    statSync(p).isDirectory()
      ? readdirSync(p)
          .filter((f) => f.endsWith('.txt'))
          .sort()
          .map((f) => join(p, f))
      : [p],
  );
}

async function complete(url: string, body: object) {
  const response = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch((error) => {
    throw new Error(`Could not reach llama-server at ${url} (${error.cause?.code ?? error.message}). Is it running?`);
  });
  if (!response.ok) throw new Error(`llama-server answered ${response.status}: ${await response.text()}`);
  const data: any = await response.json();
  return {
    text: String(data.choices?.[0]?.message?.content ?? ''),
    promptTokens: Number(data.usage?.prompt_tokens ?? 0),
    answerTokens: Number(data.usage?.completion_tokens ?? 0),
    cutOff: data.choices?.[0]?.finish_reason === 'length',
  };
}

function amount(i: RecipeIngredient): string {
  if (i.quantity === null) return '';
  const q = i.quantityMax !== null ? `${i.quantity}-${i.quantityMax}` : `${i.quantity}`;
  return `${q}${i.unit ? ` ${i.unit}` : ''}`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const system = opts.system ? readFileSync(opts.system, 'utf8').trim() : RECIPE_SYSTEM_PROMPT;

  for (const file of inputFiles(opts.inputs)) {
    const caption = cleanCaption(readFileSync(file, 'utf8'));
    if (!looksLikeRecipe(caption)) {
      const r = noRecipeDraft(caption);
      console.log(`=== ${basename(file)} ===`);
      console.log(`No amounts in the caption: model not asked.${r.elsewhere ? ' The caption points elsewhere (bio, comment, DM).' : ''}\n`);
      continue;
    }
    const messages = buildRecipeMessages(caption, system);
    if (opts.showPrompt) for (const m of messages) console.log(`--- ${m.role} ---\n${m.content}\n`);

    const started = Date.now();
    const result = await complete(opts.url, {
      messages,
      response_format: { type: 'json_schema', json_schema: { strict: true, schema: RECIPE_SCHEMA } },
      temperature: 0,
      max_tokens: recipeMaxTokens(caption),
    });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    console.log(`=== ${basename(file)} ===`);
    console.log(`Raw answer:\n${result.text}\n`);
    try {
      const r = readRecipeAnswer(result.text, caption);
      console.log('Recipe as the app would see it:');
      console.log(`  Title: ${r.title || '(none)'}   language: ${r.language}`);
      console.log(`  Servings: ${r.servings ?? '-'}   prep: ${r.prepMinutes ?? '-'} min   cook: ${r.cookMinutes ?? '-'} min`);
      if (r.empty) console.log(r.elsewhere ? '  No recipe: the caption points elsewhere (bio, comment, DM).' : '  No recipe found.');
      let section = '';
      const width = Math.max(0, ...r.ingredients.map((i) => amount(i).length));
      for (const i of r.ingredients) {
        if (i.section !== section) {
          section = i.section;
          console.log(`  [${section}]`);
        }
        console.log(
          `  ${amount(i).padEnd(width)}  ${i.name}${i.note ? `  (${i.note})` : ''}${i.needsCheck ? '   CHECK' : ''}`,
        );
      }
      r.steps.forEach((s, n) => console.log(`  ${n + 1}. ${s.text}${s.needsCheck ? '   CHECK' : ''}`));
      for (const d of r.dropped) console.log(`  dropped (not in caption): ${d}`);
    } catch (error) {
      console.log(`  Could not read the answer: ${error instanceof Error ? error.message : error}`);
    }
    console.log(
      `\n${result.promptTokens} prompt tokens, ${result.answerTokens} answer tokens, ${seconds} s` +
        (result.cutOff ? '  (CUT OFF by the token limit)' : '') +
        '\n',
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
