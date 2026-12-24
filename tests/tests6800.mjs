import { openApp, closeBrowser, analysisJson, geminiResp } from "./harness.mjs";
import { astroPage, astroPhoto } from "./strona-astro.mjs";
import { astroAd, parseListingPage, snapshotListing } from "../lib/listing-snapshot.mjs";
import { readAdState } from "../lib/ad-state.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
// v6.80: nowa strona ogłoszenia Kleinanzeigen (Astro). 24.12.2026 dostawały ją przeglądarki z ciasteczkami, skaner jeszcze starą; bez obsługi AI
// widziałaby 1 zdjęcie, a skasowane ogłoszenie wyglądałoby na aktywne. Dane w testach są zmyślone.
const results = [];
const close = async (app) => { await app.stop().catch(() => {}); await app.waitStopped().catch(() => {}); await app.close(); };
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 500)}`); } }
const A = { id: "3000000801", title: "Canyon Torque AL 6 2021", price: 900 };
const DESC = "Verkaufe mein Canyon Torque AL 6, Modell 2021.\nFox 38, SRAM GX & Super Deluxe, Größe L.\n\nRegelmäßig gewartet, technisch top, nur Abholung.";
const ids = (list) => (list || []).map(u => u.replace(/\?.*$/, ""));

await test("dane z nowej strony: tytuł, opis z podziałem linii, cena, zdjęcia po kolei, bez zdjęć polecanych ofert", () => {
  const html = astroPage({ title: "Trek Slash 8 \"2021\" & Fox", desc: DESC, price: 1250, photos: 7 }), a = astroAd(html);
  assert.equal(a.title, "Trek Slash 8 \"2021\" & Fox"); assert.equal(a.desc, DESC); assert.equal(a.price, 1250); assert.equal(a.deleted, false); assert.equal(a.paused, false);
  assert.deepEqual(a.images, [1, 2, 3, 4, 5, 6, 7].map(n => astroPhoto(n)));
  const p = parseListingPage(html); assert.equal(p.desc, DESC); assert.equal(p.price, 1250); assert.equal(p.images.length, 7); assert.equal(p.title, "Trek Slash 8 \"2021\" & Fox");
  assert.equal(parseListingPage(astroPage({ price: 1250, priceTag: false })).price, 1250, "cena z danych, gdy zniknie z nagłówka");
  assert.equal(astroAd("<html><body>stara strona</body></html>"), null); assert.equal(astroAd(astroPage({ brokenData: true })), null, "uszkodzone dane nie wywracają programu");
  const odd = astroPage({ photos: 3, title: "Trek" }).replaceAll('&quot;imageList&quot;:[1,[', '&quot;imageList&quot;:[1,[[0,null],').replaceAll('&quot;tags&quot;:[1,[]]', '&quot;tags&quot;:[1,null]');
  assert.deepEqual([astroAd(odd).title, astroAd(odd).images.length], ["Trek", 3], "nietypowe pole nie psuje reszty");
});

await test("stan ogłoszenia na nowej stronie: wisi, zarezerwowane, skasowane; „paused” polecanej oferty się nie liczy", () => {
  assert.deepEqual(readAdState({ status: 200, text: astroPage({ price: 1100 }) }), { state: "live", price: 1100 });
  assert.equal(readAdState({ status: 200, text: astroPage({ paused: true }) }).state, "paused");
  assert.equal(readAdState({ status: 200, text: astroPage({ deleted: true }) }).state, "gone");
  assert.equal(readAdState({ status: 200, text: astroPage({ brokenData: true, price: 800 }) }).state, "live");
});

await test("zapis ogłoszenia do uwagi: opis i wszystkie zdjęcia z nowej strony", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "uwaga-")), asked = [];
  try {
    const r = await snapshotListing({ url: "https://www.kleinanzeigen.de/s-anzeige/x/3000000801-217-1", dir, fetchImpl: async (u) => { asked.push(u); return u.includes("/s-anzeige/") ? new Response(astroPage({ title: "Testrad", desc: DESC, photos: 4 })) : new Response(Buffer.alloc(900)); } });
    assert.equal(r.desc, DESC); assert.equal(r.title, "Testrad"); assert.equal(r.photos.length, 4); assert.equal(asked.filter(u => /prod-ads/.test(u)).length, 4);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// pierwszy przegląd tylko zapamiętuje stare ogłoszenie, nowe dochodzi w drugim
const OLD = { id: "3000000800", title: "Canyon Torque AL alt", price: 950 };
const run = async (detail, check) => {
  let phase = 1;
  const app = await openApp({ world: { search: (k) => k === "torque" ? (phase >= 2 ? [OLD, A] : [OLD]) : [], detail: (id) => id === A.id ? { astro: true, title: A.title, desc: DESC, price: 900, ...detail } : { desc: DESC, images: 0 },
    ai: (b) => b.action ? {} : geminiResp(analysisJson({ decyzja: "nie", szacowana_sprzedaz_eur: 1000, przewidywany_zysk: 30 }), { imagesAttached: b.imageUrls?.length || 0 }) } });
  try { await app.start(); await app.waitLog(/Cykl #1 zakończony/); phase = 2; await check(app); assert.deepEqual(app.st.errors, []); } finally { await close(app); }
};

await test("skaner na nowej stronie: AI dostaje opis i zdjęcia tego ogłoszenia, log mówi „nowa strona”", () => run({ images: 6 }, async (app) => {
  await app.waitLog(/Pełny opis \(\d+ znaków, zdjęć: 6, nowa strona\)/, 30000); await app.waitQueueEmpty();
  const req = app.st.aiReqs.find(b => b.imageUrls?.length); assert.ok(req, "AI dostała zdjęcia");
  assert.deepEqual(ids(req.imageUrls), [1, 2, 3, 4].map(n => astroPhoto(n)));
  assert.match(JSON.stringify(req.messages), /SRAM GX & Super Deluxe/);
}));

await test("uszkodzone dane na nowej stronie: zostają zdjęcia widoczne w HTML-u", () => run({ brokenData: true, images: 5 }, async (app) => {
  await app.waitLog(/Pełny opis \(\d+ znaków, zdjęć: 2, nowa strona\)/, 30000);
}));

await test("skasowane ogłoszenie na nowej stronie: usunięte bez pytania AI", () => run({ deleted: true, images: 3 }, async (app) => {
  await app.waitUntil(() => app.st.detailCalls.includes(A.id), 30000, "strona ogłoszenia"); await app.waitLog(/[Uu]sunięt|Gelöscht/); await app.waitQueueEmpty();
  assert.equal(app.st.aiReqs.filter(b => !b.action && JSON.stringify(b.messages).includes(A.title)).length, 0);
}));

await closeBrowser();
console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
