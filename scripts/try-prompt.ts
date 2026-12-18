/**
 * Tries any prompt against a local llama-server: one system prompt, an optional
 * JSON schema the answer must follow, and one or more input files.
 *
 *   1. llama-server -m models/qwen2.5-1.5b-instruct-q4_k_m.gguf --jinja -c 8192
 *   2. npm run try-prompt -- --system <file> [--schema <file>] <input files or folders...>
 *
 * Options:
 *   --system <file>     the system prompt (required)
 *   --schema <file>     a JSON schema; the answer is forced to match it and is pretty-printed
 *   --max-tokens <n>    longest answer allowed (default 1500)
 *   --temp <t>          temperature (default 0, always the same answer)
 *   --show-prompt       print the messages sent to the model
 *   --url <url>         llama-server address (default http://127.0.0.1:8080)
 *
 * Every .txt file in a folder is used as one input, in name order.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

function parseArgs(argv: string[]) {
  const opts = {
    system: '',
    schema: '',
    maxTokens: 1500,
    temperature: 0,
    showPrompt: false,
    url: 'http://127.0.0.1:8080',
    inputs: [] as string[],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} needs a value`);
      return v;
    };
    if (arg === '--system') opts.system = value();
    else if (arg === '--schema') opts.schema = value();
    else if (arg === '--max-tokens') opts.maxTokens = Number(value());
    else if (arg === '--temp') opts.temperature = Number(value());
    else if (arg === '--show-prompt') opts.showPrompt = true;
    else if (arg === '--url') opts.url = value().replace(/\/$/, '');
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else opts.inputs.push(arg);
  }
  if (!opts.system) throw new Error('--system <file> is required');
  if (!opts.inputs.length) throw new Error('Give at least one input file or folder');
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

async function ask(url: string, body: object) {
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

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const system = readFileSync(opts.system, 'utf8').trim();
  const schema = opts.schema ? JSON.parse(readFileSync(opts.schema, 'utf8')) : null;

  for (const file of inputFiles(opts.inputs)) {
    const input = readFileSync(file, 'utf8').trim();
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: input },
    ];
    if (opts.showPrompt) for (const m of messages) console.log(`--- ${m.role} ---\n${m.content}\n`);

    const started = Date.now();
    const result = await ask(opts.url, {
      messages,
      temperature: opts.temperature,
      max_tokens: opts.maxTokens,
      ...(schema && { response_format: { type: 'json_schema', json_schema: { strict: true, schema } } }),
    });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    console.log(`=== ${basename(file)} ===`);
    let shown = result.text;
    if (schema) {
      try {
        shown = JSON.stringify(JSON.parse(result.text), null, 2);
      } catch {
        shown = `(not valid JSON)\n${result.text}`;
      }
    }
    console.log(shown);
    console.log(
      `\n${result.promptTokens} prompt tokens, ${result.answerTokens} answer tokens, ${seconds} s` +
        (result.cutOff ? '  (CUT OFF: raise --max-tokens)' : '') +
        '\n',
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
