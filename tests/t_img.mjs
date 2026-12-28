import handler, { __clearImageCache, __imageCacheStats } from "./.build/gem.mjs";
import assert from "node:assert/strict";
const MiB = 1024 * 1024;
const U = (n) => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/ab/1234567${n}-1234-1234-1234-123456789abc?rule=$_59.JPG`;
let sizes = {}; let lastBody; let imgFetches = 0;
global.fetch = async (url, opts = {}) => {
  if (url.startsWith("https://img.")) {
    imgFetches++;
    const n = Number(url.match(/1234567(\d)-/)[1]); const size = sizes[n];
    return { ok: true, headers: new Map([["content-type", "image/jpeg"], ["content-length", String(size)]]), arrayBuffer: async () => new Uint8Array(size).buffer };
  }
  lastBody = JSON.parse(opts.body);
  if (url.includes("openai") || url.includes("chat/completions")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }], usage: {} }) };
  if (url.includes("anthropic") || url.includes("cheapdev") || url.includes("apiduck")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: {} }) };
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }) };
};
const mkRes = () => { const r = {}; r.setHeader = () => {}; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; r.end = () => r; return r; };
// Łączny limit: 3×3 MiB (12 MiB base64) + 4 MiB (ponad 5 MB po zakodowaniu — pominięte) + 100 B (wchodzi)
sizes = { 1: 3 * MiB, 2: 3 * MiB, 3: 3 * MiB, 4: 4 * MiB, 5: 100 };
let res = mkRes();
await handler({ method: "POST", body: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k", imageUrls: [1, 2, 3, 4, 5].map(U), messages: [{ role: "user", parts: [{ text: "x" }] }] } }, res);
assert.equal(res.body.imagesAttached, 4, "3 duże + mały");
// Claude: 3×4,5 MiB (ponad 5 MB po zakodowaniu — pominięte) + 100 B (wchodzi)
// (v6.3: inne adresy niż wyżej — te same byłyby wzięte z cache zdjęć)
sizes = { 6: 4.5 * MiB, 7: 4.5 * MiB, 8: 4.5 * MiB, 9: 100 };
res = mkRes();
await handler({ method: "POST", body: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k", imageUrls: [6, 7, 8, 9].map(U), messages: [{ role: "user", parts: [{ text: "x" }] }] } }, res);
assert.equal(res.body.imagesAttached, 1, "Claude: mały wchodzi");
assert.equal(lastBody.messages[0].content.filter(b => b.type === "image").length, 1);
// v6.3: cache zdjęć — analiza z 4 zdjęciami, potem weryfikacja z 8 → 8 pobrań zamiast 12; równoczesne pobrania łączone
__clearImageCache(); imgFetches = 0;
sizes = { 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 100, 7: 100, 8: 100 };
const call = (ns) => handler({ method: "POST", body: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k", imageUrls: ns.map(U), messages: [{ role: "user", parts: [{ text: "x" }] }] } }, mkRes());
await call([1, 2, 3, 4]);
await call([1, 2, 3, 4, 5, 6, 7, 8]);
assert.equal(imgFetches, 8, "8 różnych adresów = 8 pobrań");
assert.equal(__imageCacheStats.hits, 4);
__clearImageCache(); imgFetches = 0;
await Promise.all([call([1, 2]), call([1, 2])]);
assert.equal(imgFetches, 2, "równoczesne zapytania o te same zdjęcia — jedno pobranie każdego");
// v6.31: CheapDev — najwyżej 8 zdjęć: 7 pierwszych + ostatnie (format Anthropic i OpenAI); inni pośrednicy bez zmian
__clearImageCache();
sizes = { 0: 100, 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 100, 7: 100, 8: 100, 9: 100 };
const ten = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(U);
const imgUrlsSent = () => JSON.stringify(lastBody);
for (const body of [
  { provider: "anthropic", relay: "cheapdev", model: "claude-sonnet-5-5" },
  { provider: "cheapdev-openai", model: "gpt-6.1-terra" },
]) {
  res = mkRes(); imgFetches = 0; __clearImageCache();
  await handler({ method: "POST", body: { ...body, apiKey: "cd-k", imageUrls: ten, messages: [{ role: "user", parts: [{ text: "x" }] }] } }, res);
  assert.equal(res.body.imagesAttached, 8, `${body.provider}: 8 zdjęć`);
  assert.equal(imgFetches, 8, "pobrane tylko wybrane zdjęcia");
  assert.ok(imgUrlsSent().length > 0);
}
res = mkRes(); __clearImageCache();
await handler({ method: "POST", body: { provider: "anthropic", relay: "apiduck", model: "claude-sonnet-5-5", apiKey: "k", imageUrls: ten, messages: [{ role: "user", parts: [{ text: "x" }] }] } }, res);
assert.equal(res.body.imagesAttached, 10, `ApiDuck: bez limitu 8 (${JSON.stringify(res.body).slice(0,300)})`);
// v6.90: zdjęcie, które nie przyszło, pobieramy jeszcze raz w mniejszym rozmiarze; { provider: "photos" } pobiera je do pamięci przed pytaniem do AI i mówi, ile jest
{
  const big = (n) => U(n).replace("$_59", "$_57"), plain = global.fetch, asked = []; let broken = new Set();
  global.fetch = async (url, opts) => { if (url.startsWith("https://img.")) { asked.push(url); const n = Number(url.match(/1234567(\d)-/)[1]); if (broken.has(`${n}${/\$_57/.test(url) ? "duże" : "małe"}`)) throw new Error("aborted"); } return plain(url, opts); };
  const ask = async (provider, ns) => { const r = mkRes(); await handler({ method: "POST", body: { provider, imageUrls: ns.map(big), ...(provider === "photos" ? {} : { relay: "cheapdev", model: "claude-sonnet-5-5", apiKey: "cd-k", messages: [{ role: "user", parts: [{ text: "x" }] }] }) } }, r); return r; };
  __clearImageCache(); broken = new Set(["2duże"]);
  let r = await ask("photos", [1, 2, 3]); assert.equal(r.code, 200); assert.deepEqual(r.body, { wanted: 3, got: 3 }); assert.deepEqual(asked.filter(u => /12345672-/.test(u)).map(u => u.slice(-9)), ["=$_57.JPG", "=$_59.JPG"], "drugi raz mniejsze");
  asked.length = 0; r = await ask("anthropic", [1, 2, 3]); assert.equal(r.body.imagesAttached, 3); assert.equal(asked.length, 0, "AI dostaje zdjęcia z pamięci");
  __clearImageCache(); asked.length = 0; r = await ask("photos", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]); assert.deepEqual(r.body, { wanted: 8, got: 8 }); assert.ok(asked.some(u => /12345679-/.test(u)) && !asked.some(u => /1234567[78]-/.test(u)), "te same 8, które dostanie AI: siedem pierwszych i ostatnie");
  __clearImageCache(); broken = new Set(["1duże", "1małe", "2duże", "2małe"]); r = await ask("photos", [1, 2, 3]); assert.deepEqual(r.body, { wanted: 3, got: 1 });
  asked.length = 0; r = await ask("anthropic", [1, 2, 3]); assert.equal(r.body.imagesAttached, 1); assert.equal(asked.length, 0, "przed chwilą się nie udało, więc pytanie do AI nie czeka drugi raz na to samo");
  broken.clear(); r = await ask("photos", [1, 2, 3]); assert.deepEqual(r.body, { wanted: 3, got: 3 }, "a skaner próbuje jeszcze raz"); assert.equal((await ask("anthropic", [1, 2, 3])).body.imagesAttached, 3);
  for (const x of [undefined, null, "x", [], ["https://example.com/a.jpg"]]) { r = mkRes(); await handler({ method: "POST", body: { provider: "photos", imageUrls: x } }, r); assert.deepEqual(r.body, { wanted: 0, got: 0 }); }
  global.fetch = plain;
}
console.log("IMAGE LIMIT TESTS OK");
