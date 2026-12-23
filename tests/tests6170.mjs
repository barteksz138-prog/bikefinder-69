import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// v6.17: wiadomość do sprzedawcy („na granicy”) brzmi jak od zwykłego kupującego — bez „Mein Preisvorschlag berücksichtigt:”,
// najwyżej 2 konkretne rzeczy do zrobienia przy rowerze; rocznik, porównania z rynkiem, ceny i cytaty ze sprzedawcy odpadają
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const blk = src.match(/  const NEGOTIATION_BAD = [\s\S]*?\n  const sendNearToDiscord/);
assert.ok(blk, "blok wiadomości do sprzedawcy w index.html");
// v6.61: zdanie o odbiorze i płatności oraz podpis biorą się z ustawień (ddf_cfg.buyer)
// v6.63: teksty i pytanie o rower w bloku SELLER, powody z listy napraw w bloku REPAIRS
const pay = [src.match(/\/\/ ==REPAIRS_START==[\s\S]*?\/\/ ==REPAIRS_END==/)?.[0], src.match(/\/\/ ==SELLER_START==[\s\S]*?\/\/ ==SELLER_END==/)?.[0]].filter(Boolean);
assert.equal(pay.length, 2, "blok napraw i blok wiadomości w index.html");
const make = (b) => new Function("b", `${pay.join("\n")}\nconst buyer = cleanBuyer(b);\n${blk[0].replace(/\n  const sendNearToDiscord$/, "")}\nreturn { negotiationReasons, sellerMessage: (near, args, naprawy) => sellerMessage(near, { argumenty_negocjacji: args, naprawy }), deal: dealMessage(buyer), kinds: Object.keys(SELLER_PAY) };`)(b);
const M = make({});
const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e.message).replace(/\s+/g, " ").slice(0, 400)}`); } }

await test("bez powodów → krótkie pytanie o cenę; odbiór i płatność z ustawień (domyślnie przelew, gdy kierowca jest u sprzedawcy)", async () => {
  const msg = M.sellerMessage({ offer: 1070 }, null);
  assert.equal(msg, "Hallo,\nist das Rad noch zu haben? Ich hätte Interesse.\nDa für mich noch der Transport nach Polen dazukommt, könnte ich Ihnen 1070 € anbieten.\nEin Fahrer würde das Rad für mich abholen. Ich zahle bei der Abholung per Echtzeitüberweisung, und er nimmt es erst mit, wenn das Geld auf Ihrem Konto ist.\nWäre das für Sie in Ordnung?\nViele Grüße");
  assert.ok(make({ pay: "self", name: " Jan " }).sellerMessage({ offer: 1070 }, null).endsWith("Wären 1070 € für Sie in Ordnung?\nIch würde es selbst abholen und bar bezahlen.\nViele Grüße\nJan"));
});

await test("v6.61: każdy sposób płatności mówi sprzedawcy, kiedy dostanie pieniądze — w okazji i „na granicy”; mieści się w polu Discorda", async () => {
  assert.deepEqual(M.kinds, ["instant", "prepay", "cash", "self"]);
  for (const k of M.kinds) {
    const m = make({ pay: k, name: "x".repeat(200) }), near = m.sellerMessage({ offer: 1390 }, "Absenkbare Sattelstütze ist leider komplett defekt, geht nicht; Hintere Bremsscheibe und Bremsbeläge müssen bald neu");
    for (const t of [m.deal, near]) { assert.ok(/überweis|bar/.test(t), `${k}: ${t}`); assert.ok(t.length < 1000, `${k}: ${t.length} znaków`); if (k !== "self") assert.ok(/(?:in|nach) Polen/.test(t) && /Fahrer/.test(t), k); assert.ok(!/angegebenen Preis|keine Kosten|vorstrecken/.test(t), "bez zwrotów jak z oszustwa"); }
  }
});

await test("powody → jedno naturalne zdanie, najwyżej 2 rzeczy", async () => {
  const msg = M.sellerMessage({ offer: 390 }, "Absenkbare Sattelstütze defekt; Kette rostig; viele Kratzer und Gebrauchsspuren; vergleichbare Stereo 120 werden günstiger angeboten.");
  assert.ok(msg.includes("Es ist allerdings noch etwas zu machen (Absenkbare Sattelstütze defekt, Kette rostig), und der Transport nach Polen kommt noch dazu. Deshalb könnte ich Ihnen 390 € anbieten."), msg);
  assert.ok(!msg.includes("Preisvorschlag") && !msg.includes("vergleichbar") && !msg.includes("Kratzer"), msg);
});

await test("filtr: rocznik, porównania z rynkiem, ceny, cytaty o cenie i nazwy osprzętu odpadają", async () => {
  assert.deepEqual(M.negotiationReasons("Baujahr ca. 2016-2018; X9 10-fach Antrieb und Kette bald verschlissen; Kratzer am Rahmen; vergleichbare Downhill-Räder werden günstiger angeboten"), ["Kratzer am Rahmen"]);
  assert.deepEqual(M.negotiationReasons("Industrie-Lager in den Laufrädern müssen gewechselt werden; Preis für 750 € bei sofortigem Kauf ist bereits ein Sonderpreis; Dirtbikes dieser Art werden oft für 800 € angeboten"), ["Industrie-Lager in den Laufrädern müssen gewechselt werden"]);
  assert.deepEqual(M.negotiationReasons("- Bremsbeläge fällig.\nKette verschlissen;"), ["Bremsbeläge fällig", "Kette verschlissen"]);
  assert.deepEqual(M.negotiationReasons(null), []);
  // nic sensownego nie zostało → wiadomość bez nawiasu
  assert.ok(M.sellerMessage({ offer: 550 }, "Baujahr 2017; vergleichbare Räder günstiger").includes("dazukommt, könnte ich Ihnen 550 € anbieten."));
});

await test("polecenia AI: nowe zasady argumentów, bez dawnego przykładu z rocznikiem i porównaniem", async () => {
  assert.ok(!src.includes("Preisvorschlag berücksichtigt"));
  assert.ok(!src.includes("Baujahr 2018; Kette und Bremsbeläge bald fällig; vergleichbare Räder"));
  assert.equal((src.match(/"argumenty_negocjacji": "TYLKO gdy decyzja .{0,6}nie.{0,6} z powodu za małego zysku: 1–2 konkretne rzeczy do naprawy \/ wymiany w TYM rowerze/g) || []).length, 2, "oba polecenia (MTB i szosy)");
});

console.log(results.join("\n"));
if (results.some(r => r.startsWith("❌"))) process.exit(1);
