/**
 * Tries the receipt-naming prompt on a computer, against a local llama-server,
 * with exactly the prompt, examples and answer checks the app uses.
 *
 *   1. llama-server -m models/qwen2.5-1.5b-instruct-q4_k_m.gguf --jinja -c 4096
 *   2. npm run try-model -- [options]
 *
 * Options:
 *   --lines <file>    receipt lines, one per row: "PRINTED TEXT" or "PRINTED TEXT = database name"
 *                     (default scripts/model-lines.txt; rows starting with # are skipped)
 *   --lang fr|en      language of the answers (default fr)
 *   --store <name>    store name put in the prompt (default Maxi)
 *   --system <file>   use this system prompt instead of the app's, to try wording changes
 *   --show-prompt     print every message sent to the model
 *   --url <url>       llama-server address (default http://127.0.0.1:8080)
 */
import { readFileSync } from 'node:fs';
import type { Lang } from '../src/extract/heuristics';
import {
  BATCH_SIZE,
  buildMessages,
  markDoubtful,
  maxTokensFor,
  ModelAnswer,
  readBatchAnswer,
  RESPONSE_SCHEMA,
  systemPrompt,
} from '../src/extract/modelPrompt';
import type { ModelLine } from '../src/extract/modelText';

function parseArgs(argv: string[]) {
  const opts = {
    lines: 'scripts/model-lines.txt',
    lang: 'fr' as Lang,
    store: 'Maxi',
    system: '',
    showPrompt: false,
    url: 'http://127.0.0.1:8080',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} needs a value`);
      return v;
    };
    if (arg === '--lines') opts.lines = value();
    else if (arg === '--lang') {
      const v = value();
      if (v !== 'fr' && v !== 'en') throw new Error('--lang must be fr or en');
      opts.lang = v;
    } else if (arg === '--store') opts.store = value();
    else if (arg === '--system') opts.system = value();
    else if (arg === '--show-prompt') opts.showPrompt = true;
    else if (arg === '--url') opts.url = value().replace(/\/$/, '');
    else throw new Error(`Unknown option ${arg}`);
  }
  return opts;
}

function readLines(file: string): ModelLine[] {
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter((row) => row && !row.startsWith('#'))
    .map((row) => {
      const at = row.indexOf(' = ');
      return at < 0 ? { raw: row } : { raw: row.slice(0, at).trim(), hint: row.slice(at + 3).trim() };
    });
}

async function complete(url: string, batch: ModelLine[], messages: ReturnType<typeof buildMessages>) {
  const response = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages,
      response_format: { type: 'json_schema', json_schema: { strict: true, schema: RESPONSE_SCHEMA } },
      temperature: 0,
      max_tokens: maxTokensFor(batch),
    }),
  }).catch((error) => {
    throw new Error(`Could not reach llama-server at ${url} (${error.cause?.code ?? error.message}). Is it running?`);
  });
  if (!response.ok) throw new Error(`llama-server answered ${response.status}: ${await response.text()}`);
  const body: any = await response.json();
  return {
    text: String(body.choices?.[0]?.message?.content ?? ''),
    tokens: Number(body.usage?.completion_tokens ?? 0),
  };
}

function describe(answer: ModelAnswer | null): string {
  if (!answer) return '(rejected: "?", missing or out of place)';
  const flags = [answer.echoed && 'echoed', answer.doubtful && 'doubtful'].filter(Boolean);
  return `${answer.name} [${answer.location}]${flags.length ? `  (${flags.join(', ')})` : ''}`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const lines = readLines(opts.lines);
  if (!lines.length) throw new Error(`No lines in ${opts.lines}`);
  const system = opts.system ? readFileSync(opts.system, 'utf8').trim() : systemPrompt(opts.lang, opts.store);
  const prompt = { lang: opts.lang, store: opts.store, examples: [] };

  const started = Date.now();
  let tokens = 0;
  const answers: (ModelAnswer | null)[] = [];
  for (let start = 0; start < lines.length; start += BATCH_SIZE) {
    const batch = lines.slice(start, start + BATCH_SIZE);
    const messages = buildMessages(batch, prompt, system);
    if (opts.showPrompt) {
      for (const m of messages) console.log(`--- ${m.role} ---\n${m.content}\n`);
    }
    const result = await complete(opts.url, batch, messages);
    tokens += result.tokens;
    console.log(`Batch ${start / BATCH_SIZE + 1} raw answer:\n${result.text}\n`);
    answers.push(...readBatchAnswer(result.text, batch));
  }

  const final = markDoubtful(answers, lines);
  const width = Math.max(...lines.map((l) => l.raw.length));
  console.log('Result as the app would see it:');
  lines.forEach((line, i) => {
    console.log(`  ${line.raw.padEnd(width)}  ->  ${describe(final[i])}${line.hint ? `   hint: ${line.hint}` : ''}`);
  });
  const seconds = (Date.now() - started) / 1000;
  console.log(`\n${lines.length} lines, ${tokens} tokens, ${seconds.toFixed(1)} s`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
