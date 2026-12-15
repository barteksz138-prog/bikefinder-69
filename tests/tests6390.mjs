import { openApp, closeBrowser } from "./harness.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// v6.39: kopia pamięci skanera — zapis do pliku i wczytanie z pliku (Ustawienia → Zaawansowane)
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }

await test("Kopia pamięci: zapis do pliku zawiera klucze ddf_*, wczytanie zastępuje pamięć po potwierdzeniu", async () => {
  const app = await openApp({ cfg: { maxBuyPrice: 1234 }, ls: { ddf_seen: [{ id: "77", price: 500 }], inny_klucz: "x" }, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    await app.page.getByRole("button", { name: "⚙️ Zaawansowane" }).click();
    const [dl] = await Promise.all([app.page.waitForEvent("download"), app.page.getByRole("button", { name: /Zapisz kopię do pliku/ }).click()]);
    const file = path.join(os.tmpdir(), `ddf-kopia-${Date.now()}.json`);
    await dl.saveAs(file);
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(JSON.parse(data.ddf_cfg).maxBuyPrice, 1234);
    assert.ok(data.ddf_seen.includes("\"77\""));
    assert.ok(!("inny_klucz" in data), "tylko klucze skanera");
    // zmieniona kopia → wczytanie
    data.ddf_cfg = JSON.stringify({ ...JSON.parse(data.ddf_cfg), maxBuyPrice: 999 });
    fs.writeFileSync(file, JSON.stringify(data));
    await app.page.locator('[data-testid="backup"] input[type=file]').setInputFiles(file);
    await app.page.getByText(/Kopia: \d+ pozycji/).waitFor({ timeout: 5000 });
    await Promise.all([app.page.waitForEvent("load"), app.page.getByRole("button", { name: /Wczytaj \(zastąpi obecną pamięć\)/ }).click()]);
    await app.waitUntil(async () => JSON.parse(await app.page.evaluate(() => localStorage.getItem("ddf_cfg"))).maxBuyPrice === 999, 8000, "wczytana kopia");
    // plik bez ustawień — odrzucony
    fs.writeFileSync(file, JSON.stringify({ ddf_seen: "[]" }));
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    await app.page.getByRole("button", { name: "⚙️ Zaawansowane" }).click();
    await app.page.locator('[data-testid="backup"] input[type=file]').setInputFiles(file);
    await app.page.getByText(/To nie jest kopia pamięci skanera/).waitFor({ timeout: 5000 });
    fs.rmSync(file, { force: true });
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
