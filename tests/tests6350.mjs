import { openApp, closeBrowser } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.35: nowe wpisy w logu nie przewijają ani strony, ani okna logu
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }

await test("Nowe wpisy w logu nie przewijają strony ani logu", async () => {
  const app = await openApp({ world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.setViewportSize({ width: 1200, height: 500 });
    await app.page.evaluate(() => window.scrollTo(0, 0));
    await app.start();
    await app.waitLog(/Cykl #1 zakończony/);
    await app.page.waitForTimeout(800);
    assert.equal(await app.page.evaluate(() => window.scrollY), 0, "strona przewinięta");
    const logTop = await app.page.evaluate(() => [...document.querySelectorAll("div")].find(d => d.style.height === "520px")?.scrollTop ?? -1);
    assert.equal(logTop, 0, "okno logu przewinięte");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
