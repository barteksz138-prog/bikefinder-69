import { openApp, closeBrowser } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.33: przebudowa wyglądu — Ustawienia w sekcjach z menu, Skaner: Start i log na górze, wybór wyszukiwań z licznikiem.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const CFG = { provider: "gemini", geminiModel: "relays", strongModel: "relays", claudeKey: "sk-ant-test" };

await test("Ustawienia: menu sekcji, każda sekcja istnieje i ma swoje pola", async () => {
  const app = await openApp({ cfg: CFG, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    for (const id of ["s-ai", "s-keys", "s-discord", "s-money", "s-filters", "s-options", "s-how"]) assert.equal(await app.page.locator(`#${id}`).count(), 1, id);
    assert.equal(await app.page.locator(".settings-nav button").count(), 7);
    assert.equal(await app.page.locator('#s-keys input[placeholder="cd-..."]').count(), 1, "klucz CheapDev w sekcji kluczy");
    assert.equal(await app.page.locator('#s-ai [data-testid="relay-table"]').count(), 1, "tabelka dostawców w sekcji modeli");
    await app.page.getByRole("button", { name: "💬 Discord" }).click();
  } finally { await app.close(); }
});

await test("Skaner: licznik wyszukiwań i przyciski wszystkie / żadne", async () => {
  const app = await openApp({ cfg: CFG, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "MTB: odznacz wszystkie" }).click();
    await app.page.getByText(/^0\/\d+ aktywnych$/).waitFor({ timeout: 5000 });
    await app.page.getByRole("button", { name: "MTB: zaznacz wszystkie" }).click();
    const t = await app.page.getByText(/aktywnych$/).textContent();
    const [a, b] = t.match(/(\d+)\/(\d+)/).slice(1).map(Number);
    assert.equal(a, b);
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
