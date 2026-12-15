/*
 * Generates docs/FEATURE_MAP.md from src/lib/docs/capabilities.ts (the same data as the /docs
 * "Capability map"), and fails if any referenced code path is missing from the repository.
 *
 *   npm run docs:features
 */
import { existsSync, writeFileSync } from "node:fs";
import { CAPABILITIES, CAPABILITY_MODE_LABEL } from "../src/lib/docs/capabilities";

const missing: string[] = [];
const lines = [
  "# FoodBridge feature map",
  "",
  "This file maps every AI, data and integration capability to the code that implements it. It is generated from [`src/lib/docs/capabilities.ts`](../src/lib/docs/capabilities.ts) by `npm run docs:features`; the same data is shown live on `/docs` under “Capability map”.",
  "",
  "**Modes:**",
  "- **Always on**: runs in the app.",
  "- **On with a key**: built in, switched on by an environment variable, with a fallback otherwise.",
  "- **Runnable service**: a separate program in this repo.",
  "- **Config in repo**: configuration shipped in this repo.",
  "- **Process only**: how the team worked; it can't be shown in code.",
  "",
];
for (const group of CAPABILITIES) {
  lines.push(`## ${group.title}`, "", "| Capability | Mode | How | Code | Enable |", "|---|---|---|---|---|");
  for (const item of group.items) {
    const code = item.code
      .map((path) => {
        const file = path.replace(/#.*$/, "").replace(/ \(.*\)$/, "");
        if (!existsSync(file)) missing.push(`${group.title} → ${item.name}: ${file}`);
        return `[\`${path}\`](../${file})`;
      })
      .join("<br>");
    lines.push(`| ${item.name} | ${CAPABILITY_MODE_LABEL[item.mode]} | ${item.how.replace(/\|/g, "\\|")} | ${code} | ${item.enable ?? ""} |`);
  }
  lines.push("");
}
writeFileSync("docs/FEATURE_MAP.md", lines.join("\n"));
if (missing.length) {
  console.error(`Missing paths:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
console.log(`docs/FEATURE_MAP.md written (${CAPABILITIES.reduce((n, g) => n + g.items.length, 0)} capabilities, all paths exist)`);
