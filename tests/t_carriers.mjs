// v6.61: przewoźnicy — regiony pocztowe, czytanie wklejonych ogłoszeń, dobór, wiadomość „Transport”, magazyn w data/przewoznicy.json.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REGIONS, findPlaces, parseLocation, regionDistance } from "../lib/plz.mjs";
import { CASH_PAGE, PAGE, SEED, carriesMoney, cashMessage, cashMoney, cashPost, cashQuestion, createCarriers, daysOf, facebookPost, findDays, findPhones, fmtPhone, inquiryText, parseAd, paysCash, rankCarriers, reach, receiptText, transportMessage, waLink, waText } from "../lib/carriers.mjs";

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
  const going = parseAd("Jadę w środę do Hamburga, 600 123 456"); assert.equal(going.back, null); assert.equal(going.out, "środa", "v6.74: wyjazd to nie powrót");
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

// v6.74: gotówka u kierowcy
const FIRMS = [
  { id: "duza", name: "Duża Linia", phones: ["+48600000001"], email: null, de: ["70"], cities: "Stuttgart", back: "codziennie", pl: "świętokrzyskie", bikes: true },
  { id: "mala", name: "Mała & Syn", phones: ["+48600000002"], email: "mala@example.pl", de: ["70"], cities: "Stuttgart", back: "środa", pl: "świętokrzyskie", bikes: null, small: true },
  { id: "bez", name: "Bez Rowerów", phones: ["+48600000003"], email: null, de: ["70"], cities: "Stuttgart", back: null, pl: "świętokrzyskie", bikes: false, small: true },
  { id: "moto", name: "Moto Laweta", phones: ["+48600000004"], email: null, de: [], cities: "całe Niemcy", whole: true, back: null, pl: "cała Polska", bikes: null, small: true, cash: "mine" },
];
await test("„Kto zapłaci gotówką?”: małe firmy na początku, te z odpowiedzią osobno, linki i pola w limitach Discorda", () => {
  const m = cashMessage({ list: FIRMS, to: "Testowo", name: "Jan" }), e = m.embeds[0];
  assert.deepEqual(e.fields.map((f) => f.name), ["1. Mała & Syn · mała firma", "2. Duża Linia · wozi rowery", "3. Bez Rowerów · mała firma"], "kto płaci albo nie, tego już nie pytamy");
  assert.match(e.description, /Płacą: 💵 \*\*Moto Laweta\*\*/); assert.match(e.description, /„gotówka od kierowcy”/); assert.ok(!/„gotówka od kierowcy”/.test(cashMessage({ list: FIRMS, pay: "cash" }).embeds[0].description), "już ustawione");
  assert.match(e.description, /szukam stałego przewoźnika \(dostawa: Testowo\)/); assert.match(e.description, /Jan\n```/); assert.match(cashQuestion(), /do woj\. świętokrzyskiego/);
  assert.deepEqual(m.components[0].components[0].options.map((o) => o.value), ["mala", "duza", "bez"]); assert.equal(m.components[1].components[0].max_values, 3, "można zaznaczyć kilka zapytanych naraz");
  let seen = [], offset = 0;
  for (let i = 0; i < 20; i++) {
    const p = cashMessage({ list: SEED, to: "T".repeat(60), name: "J".repeat(40), offset }), x = p.embeds[0];
    assert.ok(sizeOf(x) <= 6000 && x.fields.length >= 1 && x.fields.length <= CASH_PAGE && x.fields.every((f) => f.value.length < 1024 && /\[WhatsApp[^\]]*\]\(https:\/\/wa\.me\/\d+\?text=[^)\s]+\)/.test(f.value)), `strona od ${offset}`);
    assert.ok(p.components.length <= 5 && p.components.every((r) => r.components.length <= 5)); seen.push(...p.components[0].components[0].options.map((o) => o.value));
    assert.ok(p.components.at(-1).components.every((b) => b.label.length <= 80));
    const next = p.components.at(-1).components.find((b) => /^tr:cash-page:[1-9]/.test(b.custom_id)); if (!next) break; offset = Number(next.custom_id.split(":")[2]);
  }
  assert.deepEqual([...seen].sort(), SEED.filter((c) => !paysCash(c) && c.cash !== "no").map((c) => c.id).sort(), "każda firma dokładnie raz");
  assert.match(cashMessage({ list: [FIRMS[3]] }).embeds[0].description, /już odpowiedziały/);
  assert.ok(cashPost({ to: "Testowo" }).length < 2000 && /Dostawa: Testowo/.test(cashPost({ to: "Testowo" })));
});

await test("Odpowiedź firmy: trwała, nie zamraża danych z listy startowej, znika razem z firmą", () => {
  const dir = tmp(), c = createCarriers({ dataDir: dir, seed: FIRMS, now: () => 1000 });
  assert.equal(c.get("moto").cash, "mine", "ze strony firmy"); assert.ok(c.setCash("mala", "wait")); assert.equal(c.get("mala").cash, null); assert.equal(c.get("mala").askedAt, 1000);
  const m = cashMessage({ list: c.list() }); assert.ok(!m.components[0].components[0].options.some((o) => o.value === "mala"), "zapytany nie wraca na listę do pytania"); assert.ok(m.components.at(-1).components.some((b) => b.custom_id === "tr:cash-wait:0" && /\(1\)/.test(b.label)));
  const wait = cashMessage({ list: c.list(), wait: true }); assert.deepEqual(wait.embeds[0].fields.map((f) => f.name), ["1. Mała & Syn · mała firma"]); assert.match(wait.embeds[0].fields[0].value, /📨 zapytany <t:1:R>/); assert.equal(wait.components.length, 2); assert.match(cashMessage({ list: FIRMS, wait: true }).embeds[0].description, /Żadna firma nie czeka/);
  assert.match(cashMessage({ list: c.list().filter((x) => x.id === "mala") }).embeds[0].description, /są już zapytane/);
  assert.ok(c.setCash("mala", "front")); assert.ok(c.setCash("moto", "wait")); assert.equal(c.get("moto").cash, "mine", "pytanie nie kasuje tego, co pisze strona");
  assert.equal(c.setCash("brak", "front"), false); assert.equal(c.setCash("mala", "cokolwiek"), false);
  const again = createCarriers({ dataDir: dir, seed: FIRMS.map((x) => (x.id === "mala" ? { ...x, phones: ["+48600000099"] } : x)) });
  assert.equal(again.get("mala").cash, "front"); assert.deepEqual(again.get("mala").phones, ["+48600000099"], "nowy numer z nowej wersji nie ginie pod starą kopią");
  assert.ok(again.update("mala", { price: "200 zł" })); assert.equal(again.get("mala").cash, "front", "poprawka wpisu nie gubi odpowiedzi"); assert.equal(again.get("mala").small, true);
  assert.ok(again.setCash("mala", "clear")); assert.equal(again.get("mala").cash ?? null, null);
  const own = again.add(parseAd("Jan-Trans\nStuttgart, wracam w środę\n600 123 456")).carrier.id; again.setCash(own, "front"); assert.equal(again.get(own).cash, "front"); again.remove(own);
  assert.ok(!fs.readFileSync(path.join(dir, "przewoznicy.json"), "utf8").includes(own), "po usunięciu nic nie zostaje");
});

await test("Transport z gotówką: kto płaci, jest wyżej, a WhatsApp dostaje ustalone zdanie z kwotą", () => {
  const list = FIRMS.map((c) => (c.id === "mala" ? { ...c, cash: "front" } : c.id === "duza" ? { ...c, cash: "no" } : c)), order = (pay) => rankCarriers(list, "70", [], pay).map((c) => c.id);
  assert.equal(order("cash")[0], "mala"); assert.equal(order("cash").at(-1), "duza", "przy gotówce ten, kto nie płaci, na koniec"); assert.equal(order("instant")[0], "mala");
  const m = transportMessage({ list, from: "70173 Stuttgart", region: "70", to: "Testowo", id: "3600933629", price: 650 }), of = (name) => decodeURIComponent(m.embeds[0].fields.find((f) => f.name.includes(name)).value);
  assert.match(of("Mała"), /💶 wykłada gotówkę sprzedawcy/); assert.match(of("Mała"), /Proszę zapłacić sprzedawcy gotówką, ok\. 650 € \(kwotę potwierdzę\)\. Oddam od razu BLIKIEM/);
  assert.match(of("Moto"), /Pieniądze przekażę wcześniej/); assert.match(of("Duża"), /🚫 nie płaci sprzedawcy/); assert.match(of("Duża"), /Sprzedawcy płacę sam przelewem/); assert.match(of("Bez"), /kierowca nic nie wykłada/);
  assert.match(m.embeds[0].description, /Der Fahrer bezahlt bei der Übergabe bar/, "domyślna wiadomość obiecuje przelew"); assert.ok(!/Der Fahrer/.test(transportMessage({ list, region: "70", id: "1", pay: "cash" }).embeds[0].description)); assert.ok(!/Der Fahrer/.test(transportMessage({ list: FIRMS.slice(0, 3), region: "70", id: "1" }).embeds[0].description));
  assert.deepEqual(m.components[2].components.map((b) => b.custom_id), ["tr:cash", "tr:receipt:3600933629"]);
  const two = waText({ from: "a", to: "b", cash: "front", price: 650, others: [{ from: "c", km: 5 }] }); assert.match(two, /zapłacić sprzedawcom gotówką\. Oddam/); assert.ok(!two.includes("650"), "kwota dotyczy jednego roweru");
  assert.match(receiptText({ title: "Cube Stereo", price: 650, name: "Jan" }), /^Quittung\nFahrrad: Cube Stereo\nRahmennummer: _+\nPreis: 650 €, in bar erhalten\n/); assert.match(receiptText(), /Preis: _+ €, in bar erhalten/);
});

await test("Firma z przewozem gotówki w ofercie: wyżej, z ceną i własnym pytaniem; rozpoznana też we wklejonym ogłoszeniu", () => {
  const cash = { id: "kasa", name: "Kasa Bus", phones: ["+48600000005"], email: null, de: ["70"], cities: "Stuttgart", out: "wtorek, piątek", back: "środa, sobota", pl: "świętokrzyskie", bikes: true, price: "rower od 150 zł", money: "od 120 zł albo 30 €" }, list = [...FIRMS, cash];
  const m = cashMessage({ list }), f = m.embeds[0].fields[0]; assert.match(f.name, /Kasa Bus/); assert.match(m.embeds[0].description, /te z 💰/); assert.match(f.value, /💰 wozi też gotówkę: od 120 zł albo 30 €\ncena: rower od 150 zł/); assert.match(f.value, /do Niemiec: wtorek, piątek · z Niemiec: środa, sobota/);
  assert.match(decodeURIComponent(f.value), /przewóz rowerów i gotówki\. Czy kierowca może zawieźć pieniądze sprzedawcy/); assert.ok(!/przewóz rowerów i gotówki/.test(decodeURIComponent(m.embeds[0].fields[1].value)), "inne firmy dostają zwykłe pytanie"); assert.match(cashMoney({ bikes: null }), /przewóz gotówki\. Czy/);
  assert.equal(rankCarriers(list, "70", [], "cash").map((c) => c.id).slice(0, 2).join(), "kasa,moto"); assert.equal(rankCarriers(list, "70")[0].id, "kasa");
  const t = (pay, c = cash) => transportMessage({ list: [c, FIRMS[0]], from: "70173 Stuttgart", region: "70", id: "1", pay }).embeds[0]; assert.match(t("instant").description, /💰 to firmy, które mają w ofercie przewóz gotówki/); assert.match(decodeURIComponent(t("instant").fields[0].value), /kierowca nic nie wykłada/, "domyślnie płaci właściciel");
  assert.match(decodeURIComponent(t("cash").fields[0].value), /Czy kierowca może oddać ją sprzedawcy i od razu zabrać rower\?/); assert.ok(!/💰/.test(JSON.stringify(t("cash", { ...cash, cash: "no" }))), "odmówiła, więc nie kusi"); assert.ok(!/💰 to firmy/.test(t("cash", { ...cash, cash: "mine" }).description));
  const yes = ["Przewóz osób, paczek, pieniędzy i rowerów, Stuttgart, tel. 600 100 200", "Przekazy pieniężne, paczki, Berlin 600100200", "Wozimy paczki i gotówkę z Niemiec 600100200", "Transport: osoby, paczki, pieniądze. Kolonia 600100200"], no = ["Przewóz osób, płatność gotówką u kierowcy, 600100200 Berlin", "Oszczędzasz pieniądze, przewóz osób Berlin 600100200", "Przewóz osób Berlin. Przyjmujemy gotówkę i BLIK 600100200", "Przewóz osób i paczek, gotówka u kierowcy, Berlin 600100200"];
  for (const a of yes) assert.equal(parseAd(a).money, "zapytaj o cenę", a); for (const a of no) assert.equal(parseAd(a).money, null, a);
  const c = createCarriers({ dataDir: tmp(), seed: [cash] }), r = c.add(parseAd("Kasa Bus, przewóz osób, paczek i pieniędzy, wracam w niedzielę 600 000 005")); assert.equal(r.merged, true); assert.equal(c.get("kasa").money, "od 120 zł albo 30 €", "cena ze strony nie ginie"); assert.equal(c.get("kasa").out, "wtorek, piątek"); assert.ok(c.update("kasa", { price: "200 zł" })); assert.equal(c.get("kasa").money, "od 120 zł albo 30 €");
});

await test("Przewóz gotówki w ogłoszeniu: 23 oferty i 23 zwykłe zdania o pieniądzach bez pomyłki; jego cena nie udaje ceny roweru", () => {
  const yes = ["Przewóz osób, paczek, pieniędzy i rowerów, Stuttgart", "Przekazy pieniężne, paczki, Berlin", "Wozimy paczki i gotówkę z Niemiec", "Transport: osoby, paczki, pieniądze. Kolonia", "Jutro jadę z Berlina do Kielc. Zabiorę paczki i pieniądze dla rodziny.", "Busy PL–DE. Przewieziemy gotówkę do rąk własnych odbiorcy.",
    "Wozimy paczki, leki i pieniądze na trasie Köln–Opole.", "Monachium → Kraków. Gotówkę przewozimy w zamkniętych kopertach.", "Przewóz osób i paczek bez przesiadek, także pieniędzy", "Paczki, przekazy, zakupy. Wyjazdy co tydzień", "Biorę paczki, listy, koperty z pieniędzmi", "Możliwość przewozu gotówki, rowerów i motorów",
    "Zawiozę pieniądze i dokumenty do Niemiec", "Przewozimy również pieniądze", "Przekaz gotówki od 100 zł", "przewoz osob paczek pieniedzy busko stuttgart",
    "Przewozimy pieniądze, ale nie przewozimy zwierząt. Trasa Essen–Opole.", "Nie zabieramy pasażerów, przewozimy paczki i pieniądze.", "Zawiozę gotówkę za 30 euro z Hamburga do Poznania.", "Kraków–Berlin. Gotówka w kopertach – dowozimy ją do rąk własnych.", "Zabieramy na trasie do Niemiec:\n– dokumenty\n– pieniądze dla rodziny.", "W niedzielę z Bonn mogę zabrać pieniądze do Polski. Kontakt priv.", "Oferujemy:\n✅ przewóz osób\n✅ przewóz paczek i pieniędzy"];
  const no = ["Przewóz osób, płatność gotówką u kierowcy, Berlin", "Oszczędzasz pieniądze, przewóz osób Berlin", "Przewóz osób Berlin. Przyjmujemy gotówkę i BLIK", "Przewóz osób i paczek, gotówka u kierowcy, Berlin", "Przewóz osób, pieniądze za bilet proszę dać kierowcy przy wsiadaniu.", "Transport paczek, gotówkę za kurs przyjmujemy przy odbiorze.",
    "Nie wozimy gotówki. Tylko osoby i mały bagaż. Berlin–Łódź.", "Kielce–Essen. Nie realizujemy przekazów pieniężnych. Zapłata kartą.", "Przewóz osób za rozsądne pieniądze", "Przewozimy paczki, przyjmujemy gotówkę lub przelew", "Transport rowerów, płatne z góry, gotówkę odbiera kierowca", "Udostępnij i przekaż dalej, przewóz osób Kielce",
    "Nie trać pieniędzy na kuriera, wozimy paczki taniej", "Przewóz osób i paczek, zwrot pieniędzy przy odwołaniu kursu", "Wożę paczki, bez przewozu gotówki", "Przewóz osób, gotówkę lub BLIK bierze kierowca",
    "Transport rowerów do Polski, prosimy mieć odliczoną gotówkę na kurs.", "Bus do Berlina. Przekazanie pieniędzy kierowcy przy wsiadaniu za bilet.", "Przewóz osób z Niemiec, nie trzeba mieć gotówki, terminal na pokładzie.", "Przekazy pieniężne wykluczone. Jeździmy tylko z pasażerami.", "Przewozimy wszystko oprócz pieniędzy", "Nie przewozimy osób, zwierząt ani pieniędzy", "Oferujemy:\n- przewóz osób\n- płatność: gotówkę lub kartę"];
  for (const a of yes) assert.equal(carriesMoney(a), true, a); for (const a of no) assert.equal(carriesMoney(a), false, a);
  const both = parseAd("Przekaz pieniężny od 120 zł, rower 150 zł, paczka 100 zł, 600 100 200"); assert.equal(both.price, "150 zł"); assert.equal(both.money, "od 120 zł");
  const only = parseAd("Przewóz osób i paczek Berlin 607 055 043. Przekaz pieniężny 120 zł"); assert.equal(only.price, null); assert.equal(only.money, "120 zł"); assert.equal(parseAd("wozimy gotówkę 5% kwoty, rower 40 euro 600 100 200").money, "5%");
  for (const [t, price, money] of [["Przewóz gotówki 5%, minimum 120 zł, 607 055 043", null, "5%"], ["Przekaz pieniężny od 120 zł / 30 €, 607 055 043", null, "od 120 zł"], ["Przewóz gotówki 5% nie mniej niż 100 zł, rower 200 zł 607 055 043", "200 zł", "5%"]]) { const a = parseAd(t); assert.equal(a.price, price, t); assert.equal(a.money, money, t); }
  for (const [t, out, back] of [["Do Niemiec we wtorek i piątek, z Niemiec w środę i sobotę", "wtorek, piątek", "środa, sobota"], ["do Niemiec jadę we wtorek", "wtorek", null], ["We wtorek do Niemiec, w środę do Polski. 518 371 072", "wtorek", "środa"], ["Codziennie do Niemiec, Stuttgart, 518 371 072", "codziennie", null], ["kursujemy codziennie", null, "codziennie"],
    ["Codzienne wyjazdy, przesyłki od 15€", "codziennie", "codziennie"], ["Codziennie do Niemiec i z powrotem", "codziennie", "codziennie"], ["jeździmy codziennie z Niemiec do Polski", null, "codziennie"], ["W poniedziałek i czwartek do Niemiec, wracamy wtorek i piątek", "poniedziałek, czwartek", "wtorek, piątek"], ["Wyjazdy z Polski: wtorek, sobota, powroty: środa, niedziela", "wtorek, sobota", "środa, niedziela"]]) assert.deepEqual(daysOf(t), { out, back }, t);
  // to samo ogłoszenie dopisane do znanej firmy nie psuje ceny roweru ani dnia powrotu
  const c = createCarriers({ dataDir: tmp() }); c.add(parseAd("Przewóz osób Berlin 607 055 043. Przekaz pieniężny 120 zł, osoba 400 zł")); assert.equal(c.get("gptrans").price, "rower od 150 zł albo 35 €"); assert.equal(c.get("gptrans").money, "120 zł");
  c.add(parseAd("Rad-Speed, do Niemiec jadę we wtorek 518 371 072")); assert.equal(c.get("rad-speed").back, "środa, sobota"); assert.equal(c.get("rad-speed").out, "wtorek");
});

await test("Zapis: nieudany nic nie zmienia także w pamięci, uszkodzony plik nie ginie, 300 dopisanych firm to granica, ta sama firma nie dubluje się po aktualizacji", () => {
  const dir = tmp(), file = path.join(dir, "przewoznicy.json"), c = createCarriers({ dataDir: dir }); assert.ok(c.setCash("bolobus", "front"));
  fs.mkdirSync(file + ".nowy"); assert.equal(c.setCash("bolobus", "no"), false); assert.equal(c.get("bolobus").cash, "front", "w pamięci zostaje to, co na dysku"); assert.equal(c.remove("vico"), false); assert.ok(c.get("vico")); assert.equal(c.update("vico", { price: "1 zł" }), false); assert.equal(c.add(parseAd("Nowy Bus, Berlin 600 700 800")).ok, false);
  fs.rmdirSync(file + ".nowy"); assert.ok(c.setCash("gptrans", "mine")); const again = createCarriers({ dataDir: dir }); assert.equal(again.get("bolobus").cash, "front"); assert.equal(again.get("gptrans").cash, "mine"); assert.ok(again.get("vico"));
  const good = fs.readFileSync(file, "utf8"); fs.writeFileSync(file, good.slice(0, -1)); const broken = createCarriers({ dataDir: dir }); assert.ok(broken.setCash("rad-speed", "no"));
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith("przewoznicy.json.uszkodzony-")), "stary plik leży obok"); assert.equal(broken.get("bolobus").cash, "front", "odpowiedzi wracają z dziennej kopii");
  // plik uszkodzony, a folder kopii chwilowo niedostępny: żadnego pustego startu; po odblokowaniu wszystko wraca
  const blocked = tmp(), bf = path.join(blocked, "przewoznicy.json"), kopie = path.join(blocked, "kopie"), day1 = createCarriers({ dataDir: blocked }); day1.setCash("wr-logistic", "no"); day1.setCash("vico", "front"); fs.renameSync(kopie, kopie + "-obok"); fs.writeFileSync(kopie, "zajęte"); fs.writeFileSync(bf, "{");
  const stuck = createCarriers({ dataDir: blocked }); assert.match(stuck.warning(), /Nie mogę teraz odczytać/); assert.equal(stuck.get("wr-logistic").cash, null, "nie obiecuje płacenia, gdy nie zna odpowiedzi"); assert.equal(stuck.setCash("vico", "no"), false, "nie zapisuje na pustym"); fs.rmSync(kopie); fs.renameSync(kopie + "-obok", kopie); assert.equal(stuck.warning(), null); assert.equal(stuck.get("wr-logistic").cash, "no", "odmowa wróciła z kopii");
  const many = createCarriers({ dataDir: tmp(), seed: [] }); for (let i = 0; i < 300; i++) assert.ok(many.add({ name: `Firma ${i}`, phones: [`+48600${String(i).padStart(6, "0")}`] }).ok); const first = many.list()[0].id; assert.ok(many.setCash(first, "front"));
  const over = many.add({ name: "Za dużo", phones: ["+48700000000"] }); assert.equal(over.ok, false); assert.match(over.error, /300 dopisanych/); assert.equal(many.get(first).cash, "front", "najstarsza nie wypada");
  // firma dopisana ręcznie w starej wersji, zanim trafiła na listę startową
  const old = tmp(), before = createCarriers({ dataDir: old, seed: [] }), id = before.add({ ...parseAd("607 055 043, Berlin"), name: "Mój GPTrans" }).carrier.id; before.setCash(id, "no");
  const after = createCarriers({ dataDir: old }), mine = after.list().filter((x) => x.phones.includes("+48607055043")); assert.equal(mine.length, 1); assert.equal(mine[0].id, id); assert.equal(mine[0].name, "Mój GPTrans"); assert.equal(mine[0].cash, "no"); assert.equal(mine[0].money, "od 120 zł albo 30 €", "reszta danych z listy startowej");
  // odpowiedź i przejazdy zapisane przy firmie z listy startowej nie giną, gdy połączy się z dopisaną później
  const late = createCarriers({ dataDir: tmp() }); late.setCash("gptrans", "no"); late.addTrip({ carrierId: "gptrans", who: "GPTrans", ok: true, days: 2 }); const other = late.add({ name: "Mój GPT", phones: ["+48600111999"] }).carrier.id; assert.ok(late.update(other, { phones: ["+48600111999", "+48607055043"] }));
  const joined = late.list().filter((x) => x.phones.includes("+48607055043")); assert.deepEqual(joined.map((x) => [x.id, x.cash]), [[other, "no"]]); assert.equal(late.trips()[0].carrierId, other); assert.ok(late.setCash(other, "front")); assert.equal(late.get(other).cash, "front"); assert.ok(late.setCash(other, "clear")); assert.equal(late.get(other).cash ?? null, null, "stara odpowiedź nie wraca");
  // poprawka połączonej firmy liczy się dokładnie tak, jak ją wpisano: bez starej trasy i bez skasowanego e-maila
  assert.ok(after.update(id, { cities: "Monachium", de: ["80"], whole: false, email: null })); const fixed = createCarriers({ dataDir: old }).get(id); assert.equal(fixed.email, null); assert.deepEqual(fixed.de, ["80"]); assert.equal(reach(fixed, "10").kind, "far"); assert.equal(fixed.money, "od 120 zł albo 30 €"); assert.equal(fixed.cash, "no");
  const nb = tmp(), nob = createCarriers({ dataDir: nb, seed: [] }); const nid = nob.add({ name: "Bez rowerów", phones: ["+48607055043"] }).carrier.id; nob.update(nid, { bikes: false }); assert.equal(createCarriers({ dataDir: nb }).get(nid).bikes, false, "„nie wozi rowerów” od właściciela zostaje");
  // poprawny JSON o złej budowie też wraca z kopii
  const odd = tmp(), of = path.join(odd, "przewoznicy.json"), o1 = createCarriers({ dataDir: odd }); o1.setCash("bolobus", "front"); o1.setCash("vico", "no"); for (const bad of ['{"cash":[],"own":{}}', '{"own":[null]}', "[]"]) { fs.writeFileSync(of, bad); const o2 = createCarriers({ dataDir: odd }); assert.equal(o2.get("bolobus").cash, "front", bad); assert.ok(o2.list().length > 40); }
  assert.ok(after.remove(id)); assert.ok(!after.list().some((x) => x.phones.includes("+48607055043")), "usunięta nie wraca z listy startowej");
});

await test("Osoba bez prawa poprawiania tylko uzupełnia braki; opłacony rower nie każe kierowcy płacić; deklaracja ze strony i czekanie na odpowiedź to dwie rzeczy", () => {
  const c = createCarriers({ dataDir: tmp() }), was = c.get("polonia-bus"), r = c.add(parseAd("889 541 888, przewóz gotówki, wracam w piątek, rower 999 zł, test@example.org"), { fill: true }), now = c.get("polonia-bus");
  assert.equal(r.merged, true); assert.equal(now.email, was.email); assert.equal(now.back, was.back); assert.equal(now.price, "999 zł", "ceny nie było"); assert.equal(now.money, "zapytaj o cenę");
  const mine = c.add(parseAd("Bus A, Berlin 600 000 001")).carrier.id; c.add(parseAd("600 000 001, 600 000 002 całe Niemcy, Monachium"), { fill: true }); assert.equal(c.get(mine).whole, false); assert.deepEqual(c.get(mine).de, c.get(mine).de.filter((r) => /^1/.test(r))); assert.deepEqual(c.get(mine).phones, ["+48600000001"], "trasy i numerów znanej firmy obcy nie zmienia");
  c.add(parseAd("889 541 888, rower 111 zł"), { fill: true }); assert.equal(c.get("polonia-bus").price, "999 zł"); c.add(parseAd("889 541 888, rower 222 zł")); assert.equal(c.get("polonia-bus").price, "222 zł", "uprawniony poprawia");
  assert.match(waText({ from: "a", to: "b", cash: "front", price: 650, pay: "prepay" }), /Rower będzie już opłacony, kierowca nic nie płaci/);
  assert.ok(c.setCash("wr-logistic", "wait")); const wait = cashMessage({ list: c.list(), wait: true }); assert.match(wait.embeds[0].fields[0].name, /WR Logistic/); assert.match(cashMessage({ list: c.list() }).embeds[0].description, /Płacą: 💵 \*\*WR Logistic/);
  assert.ok(c.setCash("wr-logistic", "front")); assert.equal(cashMessage({ list: c.list(), wait: true }).embeds[0].fields.length, 0);
});

await test("Długie dane: link WhatsApp nigdy nie jest ucięty, a opis mieści się w limicie 4096 znaków", () => {
  const long = { id: "dluga", name: "Długa Nazwa", phones: ["+48600000001", "+48600000002"], email: "a".repeat(100) + "@example.pl", de: ["10"], cities: "ż".repeat(200), out: "ś".repeat(120), back: "ś".repeat(120), pl: "ł".repeat(120), price: "ó".repeat(60), money: "ą".repeat(80), bikes: true };
  for (const m of [transportMessage({ list: [long], from: "ż".repeat(60), to: "ś".repeat(60), region: "10", id: "1", pay: "cash", others: [1, 2, 3].map((km) => ({ from: "ż".repeat(60), km })) }), cashMessage({ list: [long] })]) {
    const v = m.embeds[0].fields[0].value; assert.ok(v.length <= 1024, String(v.length)); assert.match(v, /\[WhatsApp \(jeśli ma\)\]\(https:\/\/wa\.me\/48600000001(?:\?text=[^)\s]+)?\)/); assert.equal((v.match(/\(/g) || []).length, (v.match(/\)/g) || []).length, "nawiasy domknięte");
  }
  const m = transportMessage({ list: SEED, from: "10115 Berlin", to: "T".repeat(60), name: "Jan", region: "10", id: "1", hint: "🧭 ".padEnd(4000, "_") }); assert.ok(m.embeds[0].description.length <= 4096); assert.ok(sizeOf(m.embeds[0]) <= 6000 && m.embeds[0].fields.length >= 3);
});

console.log(results.join("\n"));
if (results.some((r) => r.startsWith("❌"))) process.exit(1);
