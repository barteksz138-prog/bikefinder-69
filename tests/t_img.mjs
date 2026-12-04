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
console.log("IMAGE LIMIT TESTS OK");
