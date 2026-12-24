import { openApp, closeBrowser, geminiResp } from "./harness.mjs";
import zlib from "node:zlib";
import assert from "node:assert/strict";
// v6.81: próba pytania o zdjęcia kilkoma modelami z katalogu CheapDev naraz, z wycinkami powiększonymi w przeglądarce. Dane w testach są zmyślone.
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
// obraz 120 × 160: góra czerwona, dół niebieski
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
const chunk = (t, d) => { const n = Buffer.alloc(4), x = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc(x)); return Buffer.concat([n, x, c]); };
const PNG = (() => { const h = Buffer.alloc(13); h.writeUInt32BE(120, 0); h.writeUInt32BE(160, 4); h[8] = 8; h[9] = 2; const row = (r, g, b) => Buffer.concat([Buffer.from([0]), ...Array.from({ length: 120 }, () => Buffer.from([r, g, b]))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", h), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: 160 }, (_, y) => y < 80 ? row(255, 0, 0) : row(0, 0, 255))))), chunk("IEND", Buffer.alloc(0))]); })();
const BOT = { on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: "123456789012345670" };
const IMGS = [1, 2, 3].map(n => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/0${n}/0${n}aa?rule=$_57.JPG`);
const JOB = (n, proby) => ({ id: `1111111${n}-2222-3333-4444-555555555555`, lease: "66666666-7777-8888-9999-000000000000", kind: "zdjecia", proby });

await test("kilka modeli naraz: każdy dostaje swój format, błąd jednego nie psuje reszty, koszt idzie do licznika", async () => {
  let ready = false; const base = { images: IMGS, tekst: "Gdzie jest łuk?", poziom: "medium" }, bridge = (b) => b.action === "config" ? { ok: true, channels: { near: true, uncertain: true }, connected: true } : { ok: true, status: 200 };
  const jobs = [JOB(1, [{ ...base, model: "gemini-4-hydrogen" }, { ...base, model: "claude-opus-5-5" }, { ...base, model: "claude-opus-5-5", format: "openai" }, { ...base, model: "grok-4.7" }]),
    JOB(2, [{ ...base, model: "qwen4-max", kadry: [[2, 0, 0, 0.5, 0.5], [3, 0.25, 0.5, 0.5, 0.25]], szer: 400 }, { ...base, model: "qwen4-max", kadry: [[1, 0, 0, 1, 0.5], [2, 0, 0.5, 1, 0.5], [3, 0, 0, 1, 1]], szer: 300, kolaz: true }])];
  const app = await openApp({ cfg: { discordBot: BOT, cheapdevKey: "cd-test" }, world: { search: () => [], discord: bridge, replyJob: () => ready ? jobs.shift() || null : null,
    ai: (b) => b.model === "grok-4.7" ? { __status: 500, __json: { error: { message: "CheapDev HTTP 500 : awaria" } } } : geminiResp('```json\n{"luk":"tyl"}\n```', { imagesAttached: b.imageUrls?.length || 0 }) } });
  try {
    await app.page.route("https://img.kleinanzeigen.de/**", r => r.fulfill({ body: PNG, contentType: "image/png", headers: { "access-control-allow-origin": "*" } })); ready = true;
    const done = () => app.st.discord.filter(b => b.action === "reply-done"); await app.waitUntil(() => done().length === 2, 30000, "oba wyniki");
    const [a, b] = done().map(x => x.reply.proby);
    assert.deepEqual(a.map(p => p.error ? "błąd" : p.ans.luk), ["tyl", "tyl", "tyl", "błąd"]); assert.match(a[3].error, /awaria/); assert.deepEqual([a[0].zdjec, a[0].wejscie, a[0].wyjscie], [3, 9000, 800]);
    const q = app.st.aiReqs; assert.equal(q.length, 6);
    assert.deepEqual(q.slice(0, 3).map(x => [x.provider, x.relay || null, x.model, x.apiKey]), [["cheapdev-openai", null, "gemini-4-hydrogen", "cd-test"], ["anthropic", "cheapdev", "claude-opus-5-5", "cd-test"], ["cheapdev-openai", null, "claude-opus-5-5", "cd-test"]]);
    assert.deepEqual(q[0].imageUrls, IMGS); assert.equal(q[0].generationConfig.reasoningEffort, "medium"); assert.equal(q[1].generationConfig.claudeEffort, "medium");
    assert.deepEqual(b.map(p => p.zdjec), [2, 1]);
    const parts = q.slice(4).map(x => x.messages[0].parts); assert.ok(q.slice(4).every(x => !x.imageUrls)); assert.deepEqual(parts.map(p => p.length), [3, 2]); assert.equal(parts[0].at(-1).text, "Gdzie jest łuk?");
    const look = await app.page.evaluate(async (list) => { const out = []; for (const d of list) { const bm = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${d}`)).blob()), c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height; const g = c.getContext("2d"); g.drawImage(bm, 0, 0); const at = (x, y) => { const p = g.getImageData(x, y, 1, 1).data; return p[0] > 150 && p[2] < 90 ? "czerwony" : p[2] > 150 && p[0] < 90 ? "niebieski" : "inny"; }; out.push([bm.width, bm.height, at(bm.width >> 1, bm.height >> 1), at(200, 110), at(500, 110)]); } return out; }, parts.flat().filter(p => p.inlineData).map(p => p.inlineData.data));
    assert.deepEqual(look[0].slice(0, 3), [300, 400, "czerwony"]); assert.deepEqual(look[1].slice(0, 3), [400, 267, "niebieski"], "wycinek powiększony do 400 px dłuższego boku");
    assert.deepEqual([look[2][0], look[2][1], look[2][3], look[2][4]], [600, 600, "czerwony", "niebieski"], "kolaż 2 × 2: pierwszy wycinek z góry, drugi z dołu zdjęcia");
    await app.waitLog(/🧪 Próby zdjęć: 3 z 4 z odpowiedzią \(gemini-4-hydrogen, claude-opus-5-5, grok-4\.7\)/);
    const sp = JSON.parse(await app.ls("ddf_ai_spend")); assert.ok(sp.usd > 0 && sp.byStage?.["próba"], JSON.stringify(sp).slice(0, 200)); assert.equal(await app.ls("ddf_results"), null, "nic nie trafia do wyników"); assert.deepEqual(app.st.errors, []);
  } finally { await app.close(); }
});

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
