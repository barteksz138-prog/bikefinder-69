// v6.65: ściąga usterek po stronie bota — treść, przycisk pod okazją, prywatna odpowiedź i pytanie do skopiowania.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FAULTS, faultMessage, faultQuestion, faultsOf } from "../lib/faults.mjs";
import { componentsFor, createDeals } from "../lib/deals.mjs";
import { dealInteraction } from "../lib/deal-interactions.mjs";
import { createCarriers } from "../lib/carriers.mjs";
import { createDiscordService } from "../lib/discord-service.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 500)}`); } }
const src = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const block = src.match(/\/\/ ==REPAIRS_START==[\s\S]*?\/\/ ==REPAIRS_END==/)[0];
const { REPAIRS } = new Function(`${block}\nreturn { REPAIRS };`)();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ddf-usterki-"));
const LID = "3210000001", URL_ = `https://www.kleinanzeigen.de/s-anzeige/x/${LID}-217-1`;
const say = (custom_id, extra = {}) => ({ id: "1", token: "t", type: 3, guild_id: "123456789012345678", member: { user: { id: "111111111111111111", username: "jan" }, permissions: "0" }, data: { custom_id }, message: { id: "9" }, ...extra });

await test("Ściąga: każda usterka ma od 2 do 5 przyczyn, koszt, sposób rozpoznania i jedno krótkie pytanie po niemiecku", () => {
  for (const [id, f] of Object.entries(FAULTS)) {
    assert.ok(f.name.length <= 60 && f.causes.length >= 2 && f.causes.length <= 5, id);
    for (const c of f.causes) { assert.equal(c.length, 3, id); assert.ok(c.every((x) => typeof x === "string" && x.length), id); assert.match(c[1], /zł|nowy hamulec|nowa obręcz|wymiana korony/, `${id}: koszt`); assert.match(c[2], /\.$/, `${id}: pełne zdanie`); }
    assert.match(f.ask, /^[A-ZÄÖÜ].*\?$/, id); assert.ok(f.ask.length <= 125, `${id}: ${f.ask.length}`); assert.ok(!/[ąćęłńśźż]/.test(f.ask), `${id}: polskie litery w niemieckim pytaniu`);
  }
});
await test("Każda naprawa z listy skanera, którą da się rozłożyć na przyczyny, trafia do ściągi; opony i brak hamulca nie", () => {
  const without = REPAIRS.map((r) => r[0]).filter((id) => !faultsOf([id]).length);
  assert.deepEqual(without, ["hamulec_brak", "opony"]); // v6.87: hamulca, którego nie ma, nie rozkładamy na przyczyny
  assert.deepEqual(faultsOf(["lancuch", "naped", "silnik_nie_dziala", "silnik_yamaha", "wlasna_1", null, "__proto__", "constructor"]), ["silnik", "halas", "naped"], "najdroższe pierwsze");
  assert.deepEqual(faultsOf(["silnik", "damper"]), ["silnik", "damper"], "zapisane hasła przechodzą drugi raz bez zmian");
  for (const x of [undefined, null, "silnik", {}, [1, {}]]) assert.deepEqual(faultsOf(x), []);
  const all = faultsOf(REPAIRS.map((r) => r[0]).reverse()); assert.equal(all.length, 8, "najwyżej osiem, żeby zmieścić się w wiadomości"); assert.deepEqual(all.slice(0, 3), ["silnik", "halas", "bateria"], "silnik i bateria nie wypadają");
});
await test("Wiadomość: mieści się w limitach Discorda, widzi ją tylko klikający; pytanie najwyżej o dwie rzeczy", () => {
  const rec = { lid: LID, title: "Cube Stereo Hybrid 140 ".repeat(20), url: URL_, faults: Object.keys(FAULTS) };
  const m = faultMessage(rec), e = m.embeds[0], size = e.title.length + e.footer.text.length + e.fields.reduce((n, f) => n + f.name.length + f.value.length, 0);
  assert.ok(size < 5900 && e.title.length <= 256 && e.fields.length === 8 && e.fields.every((f) => f.value.length < 1024), String(size));
  assert.equal(m.flags, 64); assert.deepEqual(m.allowed_mentions, { parse: [] }); assert.equal(m.components[0].components[0].custom_id, `fix:ask:${LID}`);
  assert.match(e.fields[0].value, /^\*\*1\. Noga na pedale przy włączaniu\*\* · 0 zł\n[\s\S]*\*\*2\. Magnes albo czujnik prędkości\*\* · 30–230 zł\nBosch 503/);
  const q = faultQuestion(rec, "Jan"); assert.equal(q.split("?").length - 1, 2); assert.match(q, /^Hallo,\nich hätte noch ein paar Fragen zum Rad: Sitzt der Magnet/); assert.match(faultQuestion({ faults: ["naped"] }), /^Hallo,\nnoch eine Frage zum Rad: Springt/); assert.match(q, /\nViele Grüße\nJan$/); assert.ok(q.length < 450, String(q.length));
  assert.match(faultQuestion({ faults: ["naped"] }), /Viele Grüße$/);
});
await test("Przycisk „Usterki” tylko przy znanej usterce; szósty przycisk idzie do następnego rzędu", () => {
  const ids = (rec, n = 0) => componentsFor(rec, n).map((r) => r.components.map((c) => c.custom_id));
  assert.ok(!ids({ lid: LID }).flat().some((x) => /^fix:/.test(x))); assert.ok(!ids({ lid: LID, faults: ["opony"] }).flat().some((x) => /^fix:/.test(x)));
  assert.ok(ids({ lid: LID, faults: ["silnik_nie_dziala"] })[1].includes(`fix:show:${LID}`)); assert.ok(!ids({ lid: LID, faults: ["silnik"], status: "lost" }).flat().some((x) => /^fix:/.test(x)));
  const full = ids({ lid: LID, evaluationId: "11111111-2222-3333-4444-555555555555", status: "bought", faults: ["damper"], transport: { who: "x" } }, 2);
  assert.deepEqual(full.map((r) => r.length), [5, 5, 2]); assert.deepEqual(full[1], [`say:open:${LID}`, `fix:show:${LID}`, `mag:open:${LID}`, `tr:open:${LID}:0`, `tr:here:${LID}`]);
  assert.equal(new Set(full.flat()).size, 12, "każdy przycisk raz (od v6.67 także „Magazyn” przy kupionym)");
});
await test("Kliknięcia: ściąga dla każdego z kanału, sam niemiecki tekst do skopiowania, spokojna odpowiedź przy starej okazji", () => {
  const dataDir = tmp(), deals = createDeals({ dataDir, rest: async () => ({ ok: true, status: 200, json: async () => ({}) }) }), carriers = createCarriers({ dataDir });
  deals.track({ lid: LID, messageId: "9", channelId: "123456789012345679", url: URL_, title: "Cube Stereo Hybrid", price: 700, faults: ["silnik_nie_dziala", "damper_maly"] });
  assert.deepEqual(deals.get(LID).faults, ["silnik", "damper"]); deals.setBuyer({ name: "Jan" });
  const click = (id) => dealInteraction(say(id), { deals, carriers, manager: false });
  const show = click(`fix:show:${LID}`); assert.equal(show.type, 4); assert.equal(show.data.flags, 64); assert.deepEqual(show.data.embeds[0].fields.map((f) => f.name), ["Silnik albo elektryka nie działa", "Damper traci powietrze albo olej"]);
  const ask = click(`fix:ask:${LID}`); assert.equal(ask.data.content, faultQuestion({ faults: ["silnik", "damper"] }, "Jan")); assert.equal(ask.data.flags, 68); assert.ok(!ask.data.embeds);
  assert.match(click("fix:show:3999999999").data.content, /Nie mam już zapisanych usterek/); assert.equal(click("fix:zle:1"), null);
  deals.track({ lid: LID, messageId: "10", channelId: "123456789012345679", url: URL_, title: "Cube Stereo Hybrid", price: 650 });
  assert.deepEqual(deals.get(LID).faults, [], "nowa ocena bez usterek zdejmuje przycisk");
});
await test("Od karty skanera do wiadomości: przycisk jest od razu, a zapis okazji pamięta usterki", async () => {
  const dataDir = tmp(), calls = [], CH = "123456789012345670";
  const fetchImpl = async (url, o) => { calls.push({ url: String(url), body: JSON.parse(o.body) }); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ id: "223456789012345678", channel_id: CH }) }; };
  const svc = createDiscordService({ dataDir, fetchImpl, WebSocketImpl: class { close() {} send() {} }, statsTickMs: 0 });
  try {
    svc.applyConfig({ on: true, token: "x".repeat(60), guild: "123456789012345678", deal: "123456789012345679", near: CH });
    const [code, r] = await svc.bridge({ action: "publish", category: "near", payload: { embeds: [{ title: "🎲 USTERKA DO WYJAŚNIENIA: Cube", fields: [] }] }, evaluation: { url: URL_, title: "Cube", category: "elektryk_gorski", verdict: "near", model: "x", reason: "y", priceEur: 700 }, deal: { location: "", ebike: true, faults: ["silnik_nie_dziala", "zle"] } });
    assert.equal(code, 200); assert.equal(r.ok, true);
    assert.ok(calls.at(-1).body.components.flatMap((x) => x.components).some((c) => c.custom_id === `fix:show:${LID}`));
    const rec = svc.deals.get(LID); assert.deepEqual(rec.faults, ["silnik"]); assert.equal(rec.near, null, "bez kwot do negocjacji nie wraca po kilku dniach jako „do negocjacji”");
  } finally { svc.stop(); }
});

console.log(results.join("\n"));
if (results.some((r) => r.startsWith("❌"))) process.exit(1);
