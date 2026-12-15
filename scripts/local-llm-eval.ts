/*
 * Local LLM evaluation: runs the same donation-extraction cases against each model in LOCAL_MODELS
 * on a local runtime (Ollama, llama.cpp server or GPT4All) and reports field accuracy, valid-JSON
 * rate and latency, so the team can pick a model for offline/private use.
 *
 *   ollama pull llama3.2:3b && ollama pull qwen2.5:7b …
 *   LOCAL_LLM_RUNTIME=ollama npm run llm:eval                 # every model in LOCAL_MODELS
 *   LOCAL_LLM_RUNTIME=ollama npm run llm:eval -- qwen2.5 gemma2
 *
 * Models that aren't installed are reported as "unavailable"; nothing is downloaded.
 */
import { createRequire } from "node:module";

const nodeRequire = createRequire(__filename);
const serverOnly = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;

type Expected = { foodType: RegExp; category: string; quantity: number; unit: string };
const CASES: { text: string; expected: Expected }[] = [
  { text: "We have 40 plates of chicken biryani left from a wedding in Gulshan, good for about 4 hours.", expected: { foodType: /biryani/i, category: "cooked", quantity: 40, unit: "plates" } },
  { text: "Bakery surplus: 25 loaves of bread and buns, best before tomorrow morning.", expected: { foodType: /bread|loaves|bun/i, category: "bakery", quantity: 25, unit: "pieces" } },
  { text: "আমাদের দোকানে ১২ কেজি কলা আছে, আজকের মধ্যে খেতে হবে", expected: { foodType: /banana|কলা/i, category: "fruits_veg", quantity: 12, unit: "kg" } },
  { text: "10 litres of milk (doi and dudh), packed, expires in 2 days", expected: { foodType: /milk|doi|dudh/i, category: "dairy", quantity: 10, unit: "litres" } },
  { text: "Leftover: 6 boxes of packaged noodles and biscuits, long shelf life", expected: { foodType: /noodle|biscuit/i, category: "packaged", quantity: 6, unit: "boxes" } },
];

const SYSTEM = `Extract the donated food from the message. Reply with JSON only:
{"foodType": string, "category": "cooked"|"bakery"|"packaged"|"raw"|"fruits_veg"|"dairy"|"other", "quantity": number, "unit": "plates"|"kg"|"packets"|"boxes"|"litres"|"pieces", "bestBeforeInHours": number|null}`;

function score(reply: string, expected: Expected) {
  const json = reply.replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/)?.[0];
  if (!json) return { valid: false, correct: 0 };
  try {
    const r = JSON.parse(json) as Record<string, unknown>;
    const checks = [expected.foodType.test(String(r.foodType ?? "")), r.category === expected.category, Number(r.quantity) === expected.quantity, r.unit === expected.unit];
    return { valid: true, correct: checks.filter(Boolean).length / checks.length };
  } catch {
    return { valid: false, correct: 0 };
  }
}

async function main() {
  const { LOCAL_MODELS, localChat, localRuntime, resolveLocalModel } = await import("../src/lib/ai/llm/local");
  const wanted = process.argv.slice(2);
  const keys = (Object.keys(LOCAL_MODELS) as (keyof typeof LOCAL_MODELS)[]).filter((k) => !wanted.length || wanted.includes(k));
  console.log(`Runtime: ${localRuntime()} · ${CASES.length} cases per model\n`);
  const results = [];
  for (const key of keys) {
    const model = resolveLocalModel(key);
    let valid = 0, correct = 0, ms = 0, error: string | null = null;
    for (const c of CASES) {
      const started = Date.now();
      try {
        const reply = await localChat([{ role: "system", content: SYSTEM }, { role: "user", content: c.text }], model);
        ms += Date.now() - started;
        const s = score(reply, c.expected);
        valid += s.valid ? 1 : 0;
        correct += s.correct;
      } catch (e) {
        error = e instanceof Error ? e.message.slice(0, 80) : String(e);
        break;
      }
    }
    const row = error
      ? { model: key, family: LOCAL_MODELS[key].family, status: `unavailable (${error})` }
      : { model: key, family: LOCAL_MODELS[key].family, validJson: `${valid}/${CASES.length}`, fieldAccuracy: `${Math.round((correct / CASES.length) * 100)}%`, avgLatencyMs: Math.round(ms / CASES.length) };
    results.push(row);
    console.log(row);
  }
  console.table(results);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
