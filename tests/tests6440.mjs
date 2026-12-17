import { openApp, closeBrowser } from "./harness.mjs";
import assert from "node:assert/strict";
// v6.44: komunikat „działa znowu” po problemie + znak życia karty skanera dla serwera
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }
const STATUS_HOOK = "https://discord.com/api/webhooks/9/status";
const okAi = () => () => ({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });

await test("Nieczytelne ceny → komunikat o problemie, kolejny cykl z cenami → „działa znowu” (raz); znak życia dla serwera", async () => {
  const bad = [1, 2, 3, 4, 5].map(i => ({ id: `610000000${i}`, title: `Canyon Torque ${i}`, price: "VB" }));
  const good = [{ id: "6100000009", title: "Canyon Torque CF", price: 1500 }];
  const app = await openApp({ cfg: { statusWebhook: STATUS_HOOK }, ls: { ddf_scan_state: { searches: { canyon_torque: { baselineAt: Date.now(), lastScanAt: Date.now() } } } },
    world: { search: (k, n) => n === 1 ? bad : good, ai: okAi() } });
  try {
    await app.start();
    await app.waitLog(/nie odczytano cen większości ogłoszeń/, 30000);
    await app.waitLog(/✅ Problem minął: odczyt cen na liście wyników/, 90000);
    await app.waitLog(/Cykl #3 zakończony/, 90000);
    const msgs = app.st.discord.filter(d => d.webhookUrl === STATUS_HOOK).map(d => d.payload.content);
    assert.ok(msgs.some(m => m.includes("nie odczytuje cen")), "problem");
    const ok = msgs.filter(m => m.includes("działa znowu"));
    assert.equal(ok.length, 1, "jeden komunikat „działa znowu”");
    assert.match(ok[0], /odczyt cen na liście wyników — problem trwał/);
    assert.deepEqual(JSON.parse(await app.ls("ddf_open_problems")), {});
    const hb = app.st.heartbeats || [];
    assert.ok(hb.some(h => h.running === true && h.webhook === STATUS_HOOK && h.activityAt > 0), "znak życia z adresem webhooka problemów");
    await app.stop(); await app.waitStopped();
    await app.waitUntil(() => (app.st.heartbeats || []).at(-1)?.running === false, 10000, "po Stop: running false");
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
