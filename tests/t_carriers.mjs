// v6.61: przewoźnicy — regiony pocztowe, czytanie wklejonych ogłoszeń, dobór, wiadomość „Transport”, magazyn w data/przewoznicy.json.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REGIONS, findPlaces, parseLocation, regionDistance } from "../lib/plz.mjs";
import { PAGE, SEED, createCarriers, facebookPost, findDays, findPhones, fmtPhone, inquiryText, parseAd, rankCarriers, reach, transportMessage, waLink, waText } from "../lib/carriers.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 500)}`); } }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ddf-car-"));
const sizeOf = (e) => (e.title || "").length + (e.description || "").length + (e.footer?.text || "").length + (e.fields || []).reduce((n, f) => n + f.name.length + f.value.length, 0);

await test("Regiony pocztowe: 95 kodów w Niemczech, odległości i miejscowość z karty ogłoszenia", () => {
  assert.equal(Object.keys(REGIONS).length, 95);
  for (const [k, r] of Object.entries(REGIONS)) assert.ok(r.lat > 47 && r.lat < 55.1 && r.lon > 5.8 && r.lon < 15.1 && r.city, `region ${k}`);
  const near = (a, b, km) => assert.ok(Math.abs(regionDistance(a, b) - km) <= 25, `${a}–${b}: ${regionDistance(a, b)} km`);
  near("70", "80", 190); near("10", "20", 255); near("50", "01", 475); near("60", "68", 70);
  assert.equal(regionDistance("70", "99x"), null);
  assert.deepEqual(parseLocation("74906 Baden-Württemberg - Bad Rappenau"), { plz: "74906", region: "74", place: "Bad Rappenau", city: "Heilbronn", text: "74906 Bad Rappenau" });
  assert.equal(parseLocation("51570 Windeck (120 km)").text, "51570 Windeck");
  assert.equal(parseLocation("25999 Kampen (Sylt)").place, "Kampen (Sylt)");
  assert.deepEqual(parseLocation(null), { plz: null, region: null, place: null, city: null, text: "" });
});

await test("Miasta po polsku i niemiecku, odmienione; landy, całe Niemcy i zakresy kodów; bez pomyłek", () => {
  const f = (t) => findPlaces(t);
  assert.deepEqual(f("Jadę do Stuttgartu i Monachium, wracam przez Norymbergę").regions, ["70", "80", "90"]);
  assert.deepEqual(f("Köln, Düsseldorf, Essen").labels.sort(), ["Düsseldorf", "Essen", "Kolonia"]);
  assert.ok(f("Bawaria").regions.includes("85")); assert.ok(!f("Bawaria").regions.includes("70"));
  assert.ok(!f("Dolna Saksonia").regions.includes("01"), "Dolna Saksonia to nie Saksonia");
  assert.deepEqual(f("Frankfurt nad Odrą").regions, [], "to nie Frankfurt nad Menem");
  assert.equal(f("jeździmy po całych Niemczech").whole, true); assert.equal(f("Polska – Niemcy – Polska").whole, false);
  assert.deepEqual(f("PLZ 70-72 i 89").regions, ["70", "71", "72", "89"]);
  assert.deepEqual(f("kod pocztowy 74906, hofer essential jenkins, zapraszam").regions, []);
});

await test("Telefony: polskie i niemieckie, bez pomyłek z datą, ceną i godziną", () => {
  assert.deepEqual(findPhones("tel. 600 123 456"), ["+48600123456"]);
  assert.deepEqual(findPhones("+48 600-123-456, 0048 600123456"), ["+48600123456"], "bez powtórek");
  assert.deepEqual(findPhones("+49 (0) 178 2346 142 / 0178 2346142"), ["+491782346142"]);
  assert.deepEqual(findPhones("Jadę 27.12.2026 08:00, 2 rowery 200 zł, 1200 km"), []);
  assert.equal(fmtPhone("+48600123456"), "+48 600 123 456");
  assert.equal(waLink("+48600123456", "Cześć (test)!"), "https://wa.me/48600123456?text=Cze%C5%9B%C4%87%20%28test%29%21", "nawiasy zakodowane, bo psują link w Discordzie");
});

await test("Dni: liczy się powrót z Niemiec", () => {
  assert.equal(findDays("Wyjazdy z Polski: wtorek i sobota, powroty z Niemiec: środa i niedziela"), "środa, niedziela");
  assert.equal(findDays("Jadę w sobotę do Monachium, wracam w niedzielę"), "niedziela");
  assert.equal(findDays("Kursy pn, śr, pt"), "poniedziałek, środa, piątek");
  assert.equal(findDays("kursujemy codziennie"), "codziennie");
  assert.equal(findDays("w sobotę jadę do Niemiec"), "do Niemiec jedzie: sobota");
  assert.equal(findDays("paczki, cena do uzgodnienia"), null);
});

await test("Wklejone ogłoszenie z Facebooka → nazwa, telefon, trasa, dni, cena, rowery", () => {
  const a = parseAd("🚐 Jan-Trans\nWyjazdy z Polski: wtorek, powroty z Niemiec: czwartek\nTrasa: Drezno, Norymberga, Stuttgart\nPaczki od 20 euro, rowery od 40 euro\nTel. +48 600 123 456, małopolskie i podkarpackie");
  assert.equal(a.name, "Jan-Trans"); assert.deepEqual(a.phones, ["+48600123456"]); assert.equal(a.back, "czwartek");
  assert.deepEqual(a.de.sort(), ["01", "70", "90"]); assert.equal(a.price, "od 40 euro", "cena roweru, nie paczki"); assert.equal(a.bikes, true); assert.equal(a.pl, "podkarpackie, małopolskie");
  const b = parseAd("Witam, wracam pustym busem z Kolonii w piątek, mogę coś zabrać. 512 345 678");
  assert.equal(b.name, "Przewoźnik 512 345 678", "zdanie to nie nazwa"); assert.equal(b.back, "piątek"); assert.equal(b.bikes, null);
  assert.equal(parseAd("512 345 678", "Kuzyn Marka").name, "Kuzyn Marka");
});

await test("Ogłoszenia pisane jak na Facebooku: ozdobne litery i cyfry, kierunek po mieście, jednorazowy kurs, nazwa tylko wtedy, gdy jest", () => {
  const fancy = parseAd("🚐 𝗣𝗥𝗭𝗘𝗪𝗢𝗭𝗬 𝗜 𝗣𝗔𝗖𝗭𝗞𝗜 🇵🇱 𝗣𝗢𝗟𝗦𝗞𝗔 - 𝗡𝗜𝗘𝗠𝗖𝗬 🇩🇪\nWyjazdy z Polski: czwartek, niedziela\nPowroty z Niemiec: piątek, poniedziałek\n📞 6️⃣0️⃣0️⃣ 1️⃣2️⃣3️⃣ 4️⃣5️⃣6️⃣\nStuttgart, Mannheim, Karlsruhe, Heilbronn, Ulm");
  assert.deepEqual(fancy.phones, ["+48600123456"]); assert.equal(fancy.back, "poniedziałek, piątek"); assert.equal(fancy.name, "Przewoźnik 600 123 456", "„Wyjazdy z Polski” to nie nazwa"); assert.deepEqual([...fancy.de].sort(), ["68", "70", "74", "76", "89"]);
  const once = parseAd("Witam serdecznie. W dniu 28.12.2026 (poniedziałek) jadę z okolic Monachium do Polski. Mam miejsce na paczki, rowery. Kontakt 𝟱𝟭𝟮 𝟯𝟰𝟱 𝟲𝟳𝟴 lub pw");
  assert.deepEqual(once.phones, ["+48512345678"]); assert.equal(once.back, "poniedziałek, kurs 28.12"); assert.equal(once.bikes, true);
  assert.equal(parseAd("Wolne miejsce na trasie Dortmund-Rzeszów 27.12! Zabiorę paczki, rower. tel 0049 151 23456789").back, "kurs 27.12");
  assert.equal(parseAd("jade w srode pusty z hamburga przez hanower i berlin do lodzi, kto cos ma? 600 123 456").back, "środa", "z Hamburga = powrót z Niemiec");
  assert.equal(parseAd("Jadę w środę do Hamburga, 600 123 456").back, "do Niemiec jedzie: środa");
  const firm = parseAd("PRZEPROWADZKI / TRANSPORT DE-PL\nTestTrans Bis\nCała Polska, całe Niemcy, co tydzień\nRowery od 150 zł, motocykle od 600zł\n+48 600-123-456 / +48 601-123-456");
  assert.equal(firm.name, "TestTrans Bis"); assert.equal(firm.phones.length, 2); assert.equal(firm.whole, true); assert.equal(firm.back, "co tydzień"); assert.equal(firm.price, "od 150 zł"); assert.equal(firm.pl, "cała Polska");
  assert.equal(parseAd("Codzienne wyjazdy, przesyłki od 15€, 600123456").back, "codziennie");
  assert.equal(parseAd("Dzwonić od 8.00 do 20.00, waga do 25.5 kg, 600123456").back, null, "godziny i waga to nie data");
});

await test("Dobór: najpierw sprawdzeni, potem jeżdżący w okolicy i wożący rowery; „nie polecam” na końcu", () => {
  assert.equal(reach(SEED.find((c) => c.id === "bolobus"), "74").kind, "near");
  assert.equal(reach(SEED.find((c) => c.id === "bolobus"), "10").kind, "far");
  assert.equal(reach(SEED.find((c) => c.id === "frozex"), "10").kind, "whole");
  assert.equal(reach(SEED.find((c) => c.id === "onebus"), "10").kind, "unknown");
  const top = rankCarriers(SEED, "10").map((c) => c.id);
  assert.ok(top.indexOf("polonia-bus") < top.indexOf("bolobus"), "BoloBus nie jeździ do Berlina");
  const trips = [{ carrierId: "waldiibus", ok: true, price: "200 zł", days: 3 }, { carrierId: "polonia-bus", ok: false }];
  const r = rankCarriers(SEED, "70", trips).map((c) => c.id);
  assert.equal(r[0], "waldiibus"); assert.equal(r.at(-1), "polonia-bus");
});

await test("Lista startowa: każdy ma telefon, stronę i poprawne regiony, a w danych nie ma miejscowości właściciela", () => {
  assert.equal(new Set(SEED.map((c) => c.id)).size, SEED.length);
  for (const c of SEED) { assert.ok(c.phones.length && c.phones.every((p) => /^\+48\d{9}$/.test(p)), c.name); assert.match(c.www, /^https:\/\//); for (const d of c.de) assert.ok(REGIONS[d], `${c.name} ${d}`); }
});

await test("Wiadomość „Transport”: mieści się w limitach Discorda, linki WhatsApp z treścią, wyszukiwanie na Facebooku, następna strona", () => {
  const m = transportMessage({ list: SEED, from: "74906 Bad Rappenau", region: "74", city: "Heilbronn", to: "Testowo", title: "Specialized Enduro " + "x".repeat(300), id: "3600933629", name: "Jan", ebike: true });
  const e = m.embeds[0];
  assert.ok(sizeOf(e) <= 6000 && e.title.length <= 256 && e.description.length <= 4096); assert.ok(e.fields.length === PAGE && e.fields.every((f) => f.value.length <= 1024));
  assert.match(e.description, /Odbiór: 74906 Bad Rappenau\nDostawa: Testowo\nRower: 1 sztuka, bez kartonu, ok\. 25 kg, elektryczny\nNie trzeba nic płacić sprzedawcy/);
  assert.match(e.fields[0].value, /\[WhatsApp \(jeśli ma\)\]\(https:\/\/wa\.me\/48\d{9}\?text=Dzie%C5%84%20dobry/);
  assert.ok(m.components.length <= 5 && m.components.every((r) => r.components.length <= 5));
  for (const b of m.components.flatMap((r) => r.components)) { if (b.style === 5) { assert.ok(b.url.length <= 512); assert.match(b.url, /^https:\/\//); } else assert.ok(b.custom_id.length <= 100); assert.ok(b.label.length <= 80); }
  assert.match(m.components[0].components[0].url, /facebook\.com\/search\/posts\/\?q=transport%20Niemcy%20Polska%20Heilbronn/);
  const next = m.components[1].components.find((b) => /^tr:open:3600933629:\d+$/.test(b.custom_id));
  const second = transportMessage({ list: SEED, region: "74", id: "3600933629", offset: Number(next.custom_id.split(":").at(-1)) });
  assert.match(second.embeds[0].fields[0].name, new RegExp(`^${PAGE + 1}\\. `)); assert.ok(!/```/.test(second.embeds[0].description), "zapytanie tylko na pierwszej stronie");
  const huge = transportMessage({ list: SEED.map((c) => ({ ...c, cities: "x".repeat(200), pl: "y".repeat(120), back: "z".repeat(120), price: "9".repeat(60) })), region: null, id: "1" });
  assert.ok(sizeOf(huge.embeds[0]) <= 6000, "długie wpisy też się mieszczą");
});

await test("Teksty: sposób płatności w zapytaniu, brak danych zostaje w nawiasach do wpisania", () => {
  assert.match(inquiryText({}), /Odbiór: \[kod pocztowy i miasto\]\nDostawa: \[Twoja miejscowość\]/);
  assert.match(inquiryText({ pay: "cash" }), /Czy kierowca może zapłacić sprzedawcy gotówką/);
  assert.match(waText({ from: "10115 Berlin", to: "Testowo", pay: "prepay" }), /już opłacony/);
  assert.match(inquiryText({ pay: "self" }), /Nie trzeba nic płacić sprzedawcy/, "„odbieram sam” i tak pyta o transport jak przy przelewie");
  assert.match(facebookPost({ from: "10115 Berlin", to: "Testowo" }), /kierowca nic nie wykłada/);
});

await test("Magazyn: dodawanie, uzupełnianie po tym samym numerze, poprawki listy startowej, ukrywanie, książka, trwałość", () => {
  const dir = tmp(), c = createCarriers({ dataDir: dir });
  assert.equal(c.list().length, SEED.length);
  assert.equal(c.add(parseAd("zapraszam na paczki")).ok, false, "bez telefonu i e-maila nie zapisujemy");
  const a = c.add(parseAd("Jan-Trans\nStuttgart, wracam w środę\n600 123 456"));
  assert.ok(a.ok && !a.merged); assert.equal(c.list()[0].name, "Jan-Trans", "własne na początku"); assert.equal(c.list()[0].own, true);
  const b = c.add(parseAd("teraz też Monachium, rowery, tel +48600123456"));
  assert.ok(b.merged); assert.equal(c.list().length, SEED.length + 1); assert.deepEqual(b.carrier.de.sort(), ["70", "80"]); assert.equal(b.carrier.back, "środa"); assert.equal(b.carrier.name, "Jan-Trans");
  assert.equal(c.findByName("jan trans").id, a.carrier.id); assert.equal(c.findByName("600123456").id, a.carrier.id); assert.equal(c.findByName("Polonia").id, "polonia-bus"); assert.equal(c.findByName("Nieznany"), null);
  assert.ok(c.update("polonia-bus", { price: "300 zł", back: "sobota" })); assert.equal(c.get("polonia-bus").price, "300 zł"); assert.deepEqual(c.get("polonia-bus").phones, ["+48889541888"]);
  assert.ok(c.remove("tacconi")); assert.equal(c.get("tacconi"), null); assert.equal(c.remove("tacconi-x"), false);
  c.addTrip({ carrierId: a.carrier.id, who: "Jan-Trans", price: "250 zł", days: 4, ok: true });
  const again = createCarriers({ dataDir: dir });
  assert.equal(again.list().length, SEED.length); assert.equal(again.get("polonia-bus").price, "300 zł"); assert.equal(again.trips().length, 1);
  assert.match(transportMessage({ list: again.list(), trips: again.trips(), region: "70", id: "1" }).embeds[0].fields[0].value, /✅ Przywiózł już 1 rower, ostatnio za 250 zł, 4 dni/);
  assert.ok(again.remove(a.carrier.id)); assert.equal(again.list().some((x) => x.own), false);
});

console.log(results.join("\n"));
if (results.some((r) => r.startsWith("❌"))) process.exit(1);
