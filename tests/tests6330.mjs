import { openApp, closeBrowser } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.34: Ustawienia uproszczone (bez Gemini, klucze w tabelce dostawców, Zaawansowane zwinięte), Status w grupach.
// v6.33: przebudowa wyglądu — Ustawienia w sekcjach z menu, Skaner: Start i log na górze, wybór wyszukiwań z licznikiem.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const CFG = { provider: "gemini", geminiModel: "relays", strongModel: "relays", claudeKey: "sk-ant-test" };

await test("Ustawienia: menu sekcji, każda sekcja istnieje i ma swoje pola", async () => {
  const app = await openApp({ cfg: CFG, world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.getByRole("button", { name: "⚙️ Ustawienia" }).click();
    for (const id of ["s-ai", "s-filters", "s-money", "s-discord", "s-adv", "s-how"]) assert.equal(await app.page.locator(`#${id}`).count(), 1, id);
    assert.equal(await app.page.locator(".settings-nav button").count(), 6);
    for (const ph of ["klucz z panelu ApiDuck", "cd-...", "sk-ant-...", "sk-myapi_..."]) assert.equal(await app.page.locator(`#s-ai [data-testid="relay-table"] input[placeholder="${ph}"]`).count(), 1, `klucz ${ph} w tabelce`);
    const txt = await app.text();
    assert.ok(!/Klucz API Gemini|Dostawca AI\n|Kontekst \(opcjonalne\)|Model weryfikacji okazji i trudnych/.test(txt), "bez Gemini, wyboru dostawcy, kontekstu i starych pól modelu");
    assert.ok(!(await app.page.locator("#s-adv").evaluate(e => e.open)), "Zaawansowane zwinięte");
    await app.page.getByRole("button", { name: "⚙️ Zaawansowane" }).click();
    await app.waitUntil(async () => app.page.locator("#s-adv").evaluate(e => e.open), 3000, "menu rozwija Zaawansowane");
    assert.equal(await app.page.locator("#s-filters input[type=range]").count() >= 2, true, "maks. cena zakupu i min. cena niepewnych w filtrach");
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

await test("Status: grupy Skaner / AI / Discord, dostawcy z kropką i modelami", async () => {
  const app = await openApp({ cfg: { ...CFG, apiduckKey: "d", relayModels: { apiduck: { an: "gpt-6.1-terra", ver: "claude-sonnet-5-5" }, cheapdev: { an: "", ver: "" }, anthropic: { an: "claude-haiku-5-5", ver: "claude-sonnet-5-5" }, freemodel: { an: "gpt-6.1-terra", ver: "claude-sonnet-5-5" } } }, world: { search: () => [], ai: () => ({}) } });
  try {
    const t = await app.page.getByTestId("status-card").innerText();
    for (const x of ["SKANER", "AI", "DISCORD", "🟢 ApiDuck", "Terra / Sonnet", "🟢 Klucz Anthropic", "Haiku / Sonnet", "⚪ Freemodel", "bez klucza", "Wydatki w miesiącu", "Okazje"]) assert.ok(t.includes(x), `brak „${x}” w Statusie:\n${t}`);
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
