// Uruchamia wszystkie testy po kolei: node tests/run-all.mjs  (albo jeden plik: node tests/run-all.mjs tests512.mjs)
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
execFileSync(process.execPath, [path.join(HERE, "build.mjs")], { stdio: "inherit" });
// v6.55: lista z katalogu (tests<wersja>.mjs, t_<temat>.mjs) — wcześniej wpisywana ręcznie i 7 plików (v6.47–v6.54) nigdy się nie uruchamiało
const ALL = fs.readdirSync(HERE).filter(f => /^(tests\d+b?|t_\w+)\.mjs$/.test(f)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
const files = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(HERE, f)], { encoding: "utf8", timeout: 15 * 60 * 1000 });
  const out = (r.stdout || "") + (r.stderr || "");
  const lines = out.split("\n").filter(l => /^(✅|❌)|OK$|Error|assert/i.test(l) && !/^PAGEERROR/.test(l));
  const bad = r.status !== 0 || lines.some(l => l.startsWith("❌"));
  if (bad) failed++;
  console.log(`${bad ? "❌" : "✅"} ${f}`);
  for (const l of lines) if (bad || l.startsWith("❌")) console.log("   " + l);
}
console.log(failed ? `\n${failed} plik(ów) z błędami` : "\nWszystkie testy przeszły");
process.exit(failed ? 1 : 0);
