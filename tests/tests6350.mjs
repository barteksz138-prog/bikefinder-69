import { openApp, closeBrowser } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.35: nowe wpisy w logu nie przewijają strony.
// v6.36: okno logu przewija się samo tylko, gdy jest na samym dole (jak Messenger); przewinięte w górę — stoi.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const box = (app, fn) => app.page.getByTestId("log-box").evaluate(fn);

await test("Log na dole → nowe wpisy przewijają okno logu, strona stoi", async () => {
  const app = await openApp({ world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.setViewportSize({ width: 1200, height: 500 });
    await app.page.evaluate(() => window.scrollTo(0, 0));
    await app.start();
    await app.waitLog(/Cykl #1 zakończony/);
    await app.waitUntil(async () => (await box(app, e => e.scrollHeight > e.clientHeight)), 20000, "log dłuższy niż okno");
    await app.page.waitForTimeout(300);
    assert.equal(await app.page.evaluate(() => window.scrollY), 0, "strona przewinięta");
    assert.ok(await box(app, e => e.scrollHeight - e.scrollTop - e.clientHeight < 40), "okno logu nie jest na dole");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await test("Log przewinięty w górę → nowe wpisy go nie ruszają; powrót na dół włącza przewijanie", async () => {
  const app = await openApp({ world: { search: () => [], ai: () => ({}) } });
  try {
    await app.page.setViewportSize({ width: 1200, height: 500 });
    await app.start();
    await app.waitLog(/Cykl #1 zakończony/);
    await app.waitUntil(async () => (await box(app, e => e.scrollHeight > e.clientHeight + 200)), 20000, "log dłuższy niż okno");
    await box(app, e => { e.scrollTop = 0; e.dispatchEvent(new Event("scroll")); });
    await app.page.waitForTimeout(100);
    const before = await app.countLogs(/./);
    await app.stop(); await app.waitStopped();          // dopisuje wpisy do logu
    await app.waitUntil(async () => (await app.countLogs(/./)) > before, 10000, "nowe wpisy");
    assert.equal(await box(app, e => e.scrollTop), 0, "przewinięty w górę log ruszył się");
    await box(app, e => { e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event("scroll")); });
    const before2 = await app.countLogs(/./);
    await app.start();
    await app.waitUntil(async () => (await app.countLogs(/./)) > before2, 10000, "kolejne wpisy");
    await app.page.waitForTimeout(200);
    assert.ok(await box(app, e => e.scrollHeight - e.scrollTop - e.clientHeight < 40), "po powrocie na dół log nie przewija się");
    await app.stop(); await app.waitStopped();
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
