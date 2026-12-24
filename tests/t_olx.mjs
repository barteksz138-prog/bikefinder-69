// v6.68: ogłoszenie na OLX z magazynu — zlecenie bez danych kontaktowych, sprawdzanie odpowiedzi AI, cena z cennika, rama pęknięta i naprawiana, okienka na Discordzie, przypomnienie o 30 dniach.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDiscordService } from "../lib/discord-service.mjs";
import { TEXT_MAX, TITLE_MAX, bandLine, checkOlx, frameOf, olxJob, olxMessage, priceFit } from "../lib/olx.mjs";

const results = [];
async function test(name, fn) { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${String(e?.stack || e).replace(/\s+/g, " ").slice(0, 700)}`); } }
const HOUR = 3600e3, DAY = 24 * HOUR, LID = "3600933629", LINK = `https://www.kleinanzeigen.de/s-anzeige/giant-trance/${LID}-217-1234`;
const GUILD = "123456789012345678", DEAL = "223456789012345678", MSG = "523456789012345678";
const OWNER = { user: { id: "700000000000000001", username: "wlasciciel" }, nick: "Szef", permissions: "32" };
const MATE = { user: { id: "700000000000000002", username: "kolega" }, permissions: "0" };
const DESC = "Giant Trance X E+ 2, Größe M, 1450 km, Akku 625 Wh, SyncDrive Pro 2. Fox 36 Rhythm 150 mm, Fox Float X, Shimano Deore 12-fach, 29 Zoll, Maxxis Minion. Bremsen müssten entlüftet werden.";
const TEXT = "Elektryczny full Giant Trance X E+ 2 z 2022 roku na szlaki i leśne ścieżki. Przebieg 1480 km, świeżo po serwisie hamulców.\n\n- Rama: aluminium, M\n- Widelec: Fox 36 Rhythm, 150 mm\n- Napęd: Shimano Deore, 1x12\n- Koła: 29 cali, opony Maxxis Minion\n- Silnik i bateria: SyncDrive Pro 2, 625 Wh\n\nZrobione: nowe klocki, hamulce odpowietrzone.\nWady: rysy na dolnej rurze.\n\nRower można obejrzeć i sprawdzić na miejscu. Więcej zdjęć wyślę na życzenie.";
const AD = { tytul: "Giant Trance X E+ 2 2022, M, Fox 36, bateria 625 Wh", opis: TEXT, brakuje: ["Czy jest ładowarka i kluczyki?", "Ile cykli ma bateria?"] };
const PRICE = { od: 6900, do: 8800, cena: 7500, polka: null, wiersz: "Trance X E+ 2 / 625, 2022", zrodlo: "cennik", rama: "cała" };
const FORM = { spec: "M, 2022, 29 cali", done: "nowe klocki, hamulce odpowietrzone", flaws: "rysy na dolnej rurze", extra: "1480 km", ask: null };
const B = { id: "x1", title: "Giant Trance X E+ 2 2022" };
const job = (o = {}) => olxJob({ b: { ...B, ...o.b }, evaluation: { details: { typ: "elektryk_gorski", rama: "aluminium", ...o.details } }, desc: o.desc ?? DESC, form: { ...FORM, ...o.form } });
const check = (ans = {}, o) => checkOlx({ ad: { ...AD, ...ans.ad }, price: ans.price === null ? null : { ...PRICE, ...ans.price } }, job(o), 1);

await test("Zlecenie dla AI: bez telefonów, adresów, linków i kwot; ceny, której chce sprzedający, w ogóle nie ma; typ e-MTB także z karty okazji", () => {
  const j = olxJob({ b: { title: "Giant Trance", ad: "Giant Trance E+ Tel. 0151 23456789" }, rec: { ebike: true }, evaluation: { details: { pekniecie: "górna rura (z opisu) — z całą ramą 2300€, liczone za połowę", naprawy: "klocki i odpowietrzenie — 180 zł" } },
    desc: "Bitte melden: 0151 23456789, max@example.com, Schulweg 7, 10115 Berlin, https://example.com/x", form: { done: "serwis u Jana, tel. 600 700 800", ask: 7700 } });
  const all = JSON.stringify(j); for (const bad of ["23456789", "example.com/x", "max@", "Schulweg", "600 700", "2300", "180 zł", "7700"]) assert.ok(!all.includes(bad), `${bad} w ${all}`);
  assert.deepEqual([j.kind, j.typ, j.crack, j.todo], ["olx", "elektryk_gorski", "górna rura (z opisu)", "klocki i odpowietrzenie"]); assert.ok(!("ask" in j));
  const spy = olxJob({ b: { title: "Rower" }, evaluation: { details: { widelec: "Fox, tel. 600700800", rozmiar_ramy: "M, ul. Polna 5/2", pekniecie: "rura, dzwoń 600700800", naprawy: "klocki u jan@example.com" } } }); assert.deepEqual([spy.known.widelec, spy.known.rozmiar, spy.crack, spy.todo], ["Fox, tel. [telefon 1]", "M, [adres 1]", "rura, dzwoń [telefon 1]", "klocki u [e-mail 1]"]);
  assert.equal(olxJob({ b: { title: "Rower", ad: "Rower" } }).ad, null, "ten sam tytuł nie idzie dwa razy"); assert.equal(olxJob({ b: B, desc: "x".repeat(9000) }).desc.length, 2500);
});

await test("Tekst od AI: emotki, gwiazdki, telefon i krzyk znikają, za długi kończy się na zdaniu, za krótki albo pusty to błąd", () => {
  const r = check({ ad: { tytul: "🔥 GIANT Trance X E+ 2 **2022**\nM", opis: `🚲 ${TEXT}\n\nTel. 600 700 800\n• pedały w cenie` } });
  assert.equal(r.title, "Giant Trance X E+ 2 2022 M"); assert.ok(!/🚲|600 700|telefon|•/u.test(r.text), r.text); assert.match(r.text, /\n- pedały w cenie$/); assert.match(r.text, /^Elektryczny full/);
  const long = check({ ad: { tytul: "Giant Trance X E+ 2 2022, rozmiar M, Fox 36 Rhythm, bateria 625 Wh, nowe klocki", opis: "Zdanie o rowerze ma sens. ".repeat(120) } });
  assert.ok(long.title.length <= TITLE_MAX && /625 Wh$/.test(long.title), long.title); assert.ok(long.text.length <= TEXT_MAX && long.text.endsWith("sens."), String(long.text.length));
  const dot = check({ ad: { opis: `${"Rower do jazdy po lesie. ".repeat(75)}Koła 27.5 cala. ${"Opony nowe. ".repeat(9)}` } }); assert.ok(/(?:lesie|cala|nowe)\.$/.test(dot.text), dot.text.slice(-40));
  for (const ad of [{ opis: "Za krótko." }, { tytul: "Giant" }, { opis: null }, { tytul: undefined }]) assert.match(check({ ad }).error, /nie napisała pełnego ogłoszenia/);
  for (const bad of [null, {}, { ad: "tekst" }, { ad: [], price: [] }, "x"]) assert.ok(checkOlx(bad, job()).error, JSON.stringify(bad));
  assert.deepEqual([r.missing, r.strange, r.warnings], [["Czy jest ładowarka i kluczyki?", "Ile cykli ma bateria?"], [], []]);
});

await test("v6.69: ogłoszenie z pól układa program: stała kolejność, puste i „brak” wypadają, „12-fach” po polsku, zaproszenie na końcu; pusta lista części też działa", () => {
  const f = { tytul: AD.tytul, opis: undefined, wstep: "Elektryczny full na szlaki i leśne ścieżki", rama_stan: "", osprzet: { Koła: "29 Zoll, Maxxis Minion", Rama: "aluminium, M", Widelec: "Fox 36 Rhythm, 150 mm.", Amortyzator: "brak danych", Napęd: "Shimano Deore, 12-fach", Hamulce: "", "Silnik i bateria": "SyncDrive Pro 2, 625 Wh", Przebieg: 1480, Kolor: "czarny" }, zrobione: "nowe klocki, hamulce odpowietrzone", wady: ["rysy na dolnej rurze"], zestaw: "nie wiadomo" };
  assert.equal(check({ ad: f }).text, "Elektryczny full na szlaki i leśne ścieżki.\n\n- Rama: aluminium, M\n- Widelec: Fox 36 Rhythm, 150 mm\n- Napęd: Shimano Deore, 12 biegów\n- Koła: 29 cali, Maxxis Minion\n- Silnik i bateria: SyncDrive Pro 2, 625 Wh\n- Przebieg: 1480\n\nZrobione: nowe klocki, hamulce odpowietrzone.\nWady: rysy na dolnej rurze.\n\nRower można obejrzeć i sprawdzić na miejscu. Więcej zdjęć wyślę na życzenie.");
  assert.deepEqual([check({ ad: f }).strange, check({ ad: f }).warnings], [[], []]); assert.match(check({ ad: { ...f, rama_stan: "Górna rura była pęknięta, jest po naprawie" }, price: { rama: "naprawiana" } }).text, /ścieżki\.\n\nGórna rura była pęknięta, jest po naprawie\.\n\n- Rama/); assert.match(check({ ad: { ...f, rama_stan: "" }, price: { rama: "pęknięta" } }).text, /ścieżki\.\n\nUwaga: rama jest pęknięta\.\n\n- Rama/);
  for (const osprzet of [null, [], "x", {}]) assert.equal(check({ ad: { ...f, osprzet, zrobione: null, wady: "brak", zestaw: "" } }).text, "Elektryczny full na szlaki i leśne ścieżki.\n\nRower można obejrzeć i sprawdzić na miejscu. Więcej zdjęć wyślę na życzenie."); for (const [x, want] of [["🔥 „Rower” na szlaki, tel. 600700800", "„Rower” na szlaki, tel."], ["„Rower na szlaki”", "Rower na szlaki."]]) assert.ok(check({ ad: { ...f, wstep: x } }).text.startsWith(`${want}\n`), x);
  // v6.71: materiał ramy po polsku; „Carbon C” to nazwa wersji, więc zostaje
  for (const [raw, want] of [["Carbon, rozmiar L", "karbon, rozmiar L"], ["Alu, M", "aluminium, M"], ["Carbon C, L", "Carbon C, L"], ["carbon CC", "carbon CC"], ["Karbon", "Karbon"], ["Aluminium", "Aluminium"]]) assert.ok(check({ ad: { ...f, osprzet: { Rama: raw } } }).text.includes(`- Rama: ${want}`), raw);
  assert.deepEqual(check({ ad: { ...f, brakuje: ["Ile cykli ma bateria", "Czy coś ".repeat(40), "brak", ""] } }).missing.map((x) => x.length <= 141), [true, true]); assert.match(olxMessage(B, check({ ad: { ...f, brakuje: ["Ile cykli ma bateria", "słowo ".repeat(40)] } })).content, /Ile cykli ma bateria\? słowo.*słowo…\n/);
});

await test("Czego nie ma w danych: dopisany skok, cykle i części z katalogu trafiają do „Sprawdź”; inny zapis tej samej liczby i części nie", () => {
  const r = check({ ad: { opis: TEXT.replace("150 mm", "160 mm").replace("Shimano Deore, 1x12", "Shimano SLX, 1x12").replace("1480 km", "1 480 km") + " Bateria ma 85 cykli, hamulce SRAM Code." } });
  assert.deepEqual(r.strange, ["SLX", "SRAM", "Code", "160", "85"]);
  assert.deepEqual(check({ ad: { opis: TEXT + " Napęd 1x9, hamulce 4-tłoczkowe, amortyzator DVO, opony Pirelli." } }).strange, ["DVO", "Pirelli", "4", "1x9"]); for (const [d, x, want] of [["2x12", "1x12", ["1x12"]], ["1x9", "3X9", ["3X9"]], ["12-fach", "1x12", []], ["1x12", "1×12", []], ["1200,5 km", "1 200,5 km", []], ["1.200 km", "1200 km", []]]) assert.deepEqual(check({ ad: { opis: `${TEXT.replace(", 1x12", "")} Napęd ${x}.` } }, { desc: `${DESC.replace(" 12-fach", "")} ${d}` }).strange, want, `${d} → ${x}`); assert.deepEqual(check({ ad: { opis: TEXT + " Bateria 750 Wh, hamulce 4 tłoczki." } }, { desc: DESC + " Bosch CX Gen 4 750 Wh" }).strange, []);
  const many = check({ ad: { opis: TEXT + " " + Array.from({ length: 20 }, (_, i) => 300 + i).join(", ") } }); assert.match(olxMessage(B, many).content, /nie mam tego w danych: 300, 301.*309 i jeszcze 10\./);
  assert.deepEqual(check({ ad: { opis: TEXT + " Rock Shox, 27.5 cala, 1.200 zdjęć" } }, { desc: DESC + " RockShox 27,5 Zoll 1200" }).strange, []);
  const pay = check({ ad: { opis: TEXT + " Cena 7 700 zł do negocjacji." } }); assert.match(pay.warnings[0], /W ogłoszeniu jest kwota/); for (const x of ["Kupiony za 1100 €.", "Oddam za 7 tys.", "Oddam za 7k", "Cena 7 000,-", "Za 7000 PLN", "Cena € 1700."]) assert.equal(check({ ad: { opis: `${TEXT} ${x}` } }).warnings.length, 1, x); assert.equal(check({ ad: { tytul: "Giant Trance X E+ 2, 7700 zł" } }).warnings.length, 1); for (const x of ["Przebieg 1,5 tys. km.", "Przebieg ok. 2 tys., bateria jak nowa.", "Karbon 3K, wykończenie mat."]) assert.equal(check({ ad: { opis: `${TEXT} ${x}` } }).warnings.length, 0, x);
});

await test("Cena: pasmo z cennika, realna cena w paśmie, w ogłoszeniu 5% więcej na targowanie; kategoria, szacunek, brak ceny i bzdury", () => {
  const pick = (r) => [r.od, r.up, r.sale, r.start, r.source];
  assert.deepEqual(pick(check()), [6900, 8800, 7500, 7900, "cennik"]);
  assert.deepEqual(pick(check({ price: { cena: 9900 } })), [6900, 8800, 8800, 9300, "cennik"], "cena spoza pasma → brzeg"); assert.deepEqual(pick(check({ price: { cena: null } })), [6900, 8800, 7850, 8300, "cennik"], "bez ceny → środek"); assert.deepEqual(pick(check({ price: { cena: 0 } })).slice(2, 4), [7850, 8300]);
  assert.equal(check({ price: { zrodlo: "kategoria" } }).source, "kategoria"); assert.equal(check({ price: { zrodlo: "szacunek" } }).source, "ai"); assert.equal(check({ price: { zrodlo: "nie wiem" } }).source, "ai");
  for (const price of [{ od: null, do: null, cena: null }, { od: 8800, do: 6900 }, { od: 1000, do: 9000 }, { od: "dużo" }, { od: 50, do: 60 }]) assert.deepEqual(pick(check({ price })), [null, null, null, null, null], JSON.stringify(price));
  assert.deepEqual(pick(check({ price: null })), [null, null, null, null, "brak"], "AI nie odpowiedziała na pytanie o cenę");
  assert.deepEqual([check({ price: { polka: "dobra" } }).shelf, check({ price: { polka: "null" } }).shelf, check({ price: { polka: "Półka podstawowa" } }).shelf], ["dobra", null, "Półka podstawowa"]);
  assert.deepEqual([priceFit(7700, 6900, 8800), priceFit(6210, 6900, 8800), priceFit(9300, 6900, 8800), priceFit(9680, 6900, 8800), priceFit(null, 1, 2), priceFit(5000, null, null)], ["w paśmie", "10% poniżej pasma", "w paśmie", "10% powyżej pasma", null, null], "własna propozycja bota nigdy nie jest „za droga”");
  assert.deepEqual(pick(check({ price: { od: 6020, do: 6030, cena: 6025 } })), [6020, 6030, 6030, 6400, "cennik"], "zaokrąglenie nie wychodzi poza pasmo"); assert.deepEqual(pick(check({ price: { od: 5800, do: 5800, cena: 5800 } })), [5800, 5800, 5800, 6100, "cennik"]); assert.match(bandLine({ od: 5800, up: 5800, source: "cennik" }), /^Cennik: 5 ?800 zł$/);
});

await test("Rama z opisów pisanych ręką (96 przypadków, 51 ułożył ChatGPT): pęknięta, naprawiana, wymieniona, znowu pęknięta, pęknięte inne części, bez polskich znaków", () => {
  const cases = JSON.parse(fs.readFileSync(new URL("./dane/rama-opisy.json", import.meta.url), "utf8")); assert.equal(cases.length, 96);
  const wrong = cases.filter((c) => frameOf(c.ai || null, { title: "Trek Slash 8", ...c }) !== c.oczekiwane); assert.deepEqual(wrong, []);
  // 60 trudnych zdań od ChatGPT (v6.73): bez pomocy AI programowi nie wychodzi siedem, z tego dwa ostrożnie (rama z gwarancji uznana za pękniętą)
  const hard = JSON.parse(fs.readFileSync(new URL("./dane/rama-zdania.json", import.meta.url), "utf8")); assert.equal(hard.length, 60); assert.deepEqual(hard.filter((c) => frameOf(null, { title: "Trek Slash 8", extra: c.z }) !== c.stan).map((c) => c.z.slice(0, 22)), ["Karbon robiony w serwi", "Nie będę pisał że rama", "Stara rama pękła, dost", "Wahacz wymieniony na n", "Mocowanie dampera bylo", "Byla ryska okazalo sie", "Przy myciu wyszło że p"]);
});

await test("Rama w ogłoszeniu: pęknięta liczy się za połowę, dla naprawianej nie ma ceny; przemilczany stan program dopisuje do opisu, a sprzeczny wytyka", () => {
  const cracked = check({ price: { rama: "pęknięta" } }), fixed = check({ price: { rama: "naprawiana" } }, { details: { pekniecie: "górna rura przy główce (z opisu)" }, form: { done: "rama naprawiona" } });
  assert.deepEqual([cracked.od, cracked.up, cracked.sale, cracked.start], [3450, 4400, 3750, 4000]); assert.deepEqual([fixed.od, fixed.up, fixed.sale, fixed.start], [6900, 8800, null, null]); const odd = check({ price: { od: 6050, do: 7950, cena: 7050, rama: "pęknięta" } }); assert.deepEqual([odd.od, odd.up, odd.sale], [3025, 3975, 3550]);
  assert.match(cracked.text, /świeżo po serwisie hamulców\.\n\nUwaga: rama jest pęknięta\.\n\n- Rama: aluminium/); assert.match(cracked.warnings[0], /AI pominęła stan ramy, więc dopisałem do opisu: „Uwaga: rama jest pęknięta\.”/); assert.match(fixed.text, /\n\nRama była pęknięta \(górna rura przy główce\) i jest po naprawie\.\n\n/);
  for (const more of ["Górna rura była pęknięta przy główce, naprawiona laminatem.", "Rama po naprawie."]) { const r = check({ ad: { opis: `${TEXT} ${more}` }, price: { rama: "naprawiana" } }); assert.deepEqual(r.warnings, [], more); assert.ok(r.text.endsWith(more)); }
  const own = { form: { flaws: "rama pęknięta przy suporcie" } }; assert.deepEqual(check({ ad: { opis: `${TEXT} Rama ma pęknięcie przy suporcie.` } }, own).warnings, []);
  for (const more of ["Pęknięty wyświetlacz.", "Pęknięty tylko lakier na ramie."]) assert.match(check({ ad: { opis: `${TEXT} ${more}` } }, own).text, /Uwaga: rama jest pęknięta\./, more);
  const welded = { form: { done: "rama spawana przy suporcie" } }; for (const [more, o] of [["Rama niepęknięta.", own], ["Rama jest cała, bez pęknięć.", own], ["Rama była pęknięta i jest naprawiona.", own], ["Rama nigdy nie była naprawiana.", welded], ["Rama pęknięta i nadal nienaprawiona.", welded], ["Rama bez pęknięć.", welded]]) assert.match(check({ ad: { opis: `${TEXT} ${more}` } }, o).error || "", /AI źle opisała stan ramy/, more);
  for (const more of ["Rama po naprawie, bez nowych pęknięć.", "Rama była pęknięta, naprawiona w serwisie, nie wymaga dalszych napraw."]) assert.deepEqual(check({ ad: { opis: `${TEXT} ${more}` } }, welded).warnings, [], more); assert.match(check({ ad: { opis: `${TEXT} Tylny hamulec do naprawy.` } }, welded).text, /Rama jest po naprawie\./); const extra = { ad: { opis: `${TEXT} Rama pęknięta przy główce.` } }; assert.match(check(extra, { form: { done: "rama wymieniona na nową" } }).warnings[0], /z Twoich danych to nie wynika/); assert.deepEqual(check({ ...extra, price: null }).warnings, [], "bez odpowiedzi o cenie nie wiem, kto ma rację");
  for (const [crack, want] of [["brak", "Rama jest po naprawie."], ["przy główce 200 zł", "Rama jest po naprawie."], ["przy główce (z opisu)", "Rama była pęknięta (przy główce) i jest po naprawie."]]) assert.ok(check({}, { form: { done: "rama spawana" }, details: { pekniecie: crack } }).text.includes(`\n\n${want}\n\n`), crack);
  assert.match(check({ ad: { tytul: "Giant Trance X E+ 2, pęknięta rama" } }, own).text, /Uwaga: rama jest pęknięta/, "sam tytuł nie wystarczy"); const long = check({ ad: { opis: "Rower do jazdy po lesie. ".repeat(90) } }, own); assert.ok(long.text.length <= TEXT_MAX && /Uwaga: rama jest pęknięta\.$/.test(long.text), "dopisek przeżywa skracanie");
});

await test("Wiadomość: skąd jest cena, jak wypada własna, zysk, ostrzeżenia; tytuł i opis osobno do skopiowania; zawsze mieści się w limicie", () => {
  const show = (ad, o, b) => olxMessage({ ...B, ...b }, ad, o).content, base = check();
  assert.match(show(base, { cost: 5000 }), /\*\*Cennik:\*\* 6 ?900–8 ?800 zł \(Trance X E\+ 2 \/ 625, 2022\)\.\nWystaw za \*\*7 ?900 zł\*\*, a licz na ok\. \*\*7 ?500 zł\*\*\.\nZysk: 2 ?900 zł przy 7 ?900 zł, 2 ?500 zł przy 7 ?500 zł\./);
  assert.match(show(base, { ask: 7700 }), /Twoje 7 ?700 zł jest w paśmie\. Licz na ok\. 7 ?500 zł\./); assert.match(show(base, { ask: 9900 }), /13% powyżej pasma\. Rower może długo stać\./); assert.match(show(base, { ask: 6000 }), /13% poniżej pasma\. Możesz spróbować 7 ?900 zł\./); assert.match(show(base, {}, { ask: 7000 }), /Wystaw za/, "puste pole w okienku = zaproponuj, nawet gdy rower ma już cenę");
  assert.match(show(check({ price: { zrodlo: "kategoria", wiersz: "enduro alu, 2017–2020" } })), /tego modelu nie ma w cenniku\. Podobne rowery: .* \(enduro alu, 2017–2020\)/); assert.match(show(check({ price: { zrodlo: "szacunek" } })), /AI szacuje/); assert.match(show(check({ price: { od: null, do: null } })), /nie mam z czym jej porównać/); assert.match(show(check({ price: null })), /nie odpowiedziała na pytanie o cenę/);
  assert.match(show(check({ price: { rama: "pęknięta" } })), /To połowa ceny takiego roweru z całą ramą/); const fixed = check({ price: { rama: "naprawiana" } }); assert.match(show(fixed), /ile, tego cennik nie wie\. Połowa to 3 ?450–4 ?400 zł\./); assert.match(show(fixed, { ask: 5500 }), /Twoje 5 ?500 zł to 70% ceny z całą ramą\./); assert.ok(!/Wystaw za|w paśmie|pasma/.test(show(fixed, { ask: 5500 }))); assert.match(show({ ...base, name: "Giant" }), /Rower ma teraz inną nazwę/);
  assert.match(show(base), /✏️ Kupujący o to zapyta: Czy jest ładowarka i kluczyki\? Ile cykli ma bateria\?/); assert.match(show(base, { ebike: true }), /wyświetlacz z przebiegiem, bateria/); assert.match(show(base), /koła i hamulce, wady z bliska/);
  const m = olxMessage(B, base); assert.deepEqual(m.follow.map((x) => [x.content, x.flags]), [[AD.tytul, 68], [TEXT, 68]]); assert.deepEqual(m.components[0].components.map((c) => c.custom_id), ["mag:ask:x1", "mag:olxform:x1", "mag:open:x1"]); assert.deepEqual(m.allowed_mentions, { parse: [] });
  const huge = check({ ad: { brakuje: Array(9).fill("Bardzo długie pytanie ".repeat(9)) }, price: { wiersz: "w".repeat(500), polka: "p".repeat(99), rama: "naprawiana" } }); const big = show({ ...huge, strange: Array(30).fill("Super Deluxe Select+ 99999999"), name: "x", warnings: [...huge.warnings, "Długie ostrzeżenie. ".repeat(15)] }, { cost: 1, ask: 5000 }, { title: "*".repeat(120) }); assert.ok(big.length <= 2000); assert.match(big, /przytrzymaj wiadomość/); assert.ok(!/Zdjęcia/.test(big), "gdy brakuje miejsca, wypada lista zdjęć, a nie ostrzeżenia"); assert.match(big, /AI pominęła stan ramy/); assert.equal(huge.missing.length, 4);
  assert.equal(bandLine({ od: 6900, up: 8800, source: "cennik" }, 7700).replace(/6 900/, "6900").replace(/8 800/, "8800"), "Cennik: 6900–8800 zł · Twoja cena w paśmie"); assert.match(bandLine({ od: 1, up: 2, source: "kategoria" }), /^Podobne rowery: /); assert.match(bandLine({ od: 6900, up: 8800, source: "cennik", frame: "naprawiana" }, 5000), /z całą ramą$/); assert.equal(bandLine(null), null); assert.equal(bandLine({ od: null }), null);
});

// Serwis bota z atrapą Discorda, zegara i karty skanera
async function setup({ t0 = Date.UTC(2026, 11, 23, 11, 0) } = {}) {
  const w = { t: t0, calls: [], dir: fs.mkdtempSync(path.join(os.tmpdir(), "ddf-olx-")), jobs: [] };
  const page = `<link rel="canonical" href="${LINK}"/><script>showPausedVeil: false, showDeletedVeil: false</script><h1 id="viewad-title">Giant Trance X E+ 2</h1><h2 id="viewad-price">1.400 €</h2><p id="viewad-description-text">${DESC}</p>`;
  const fetchImpl = async (url, o = {}) => {
    if (/kleinanzeigen\.de/.test(url)) return { ok: true, status: 200, headers: new Headers(), text: async () => page, arrayBuffer: async () => new Uint8Array(900).fill(7).buffer };
    const c = { url: String(url).replace("https://discord.com/api/v10", ""), method: o.method, body: typeof o.body === "string" ? JSON.parse(o.body) : o.body }; w.calls.push(c);
    const r = w.discord?.(c) || { status: 200, json: c.method === "POST" && /\/messages$/.test(c.url) ? { id: MSG, channel_id: c.url.split("/")[2] } : {} };
    return { ok: r.status < 300, status: r.status, headers: new Headers(), json: async () => r.json ?? {} };
  };
  const make = () => createDiscordService({ dataDir: w.dir, fetchImpl, WebSocketImpl: class { send() {} close() {} }, log: () => {}, now: () => w.t, statsTickMs: 0, dealsGapMs: 0, scrape: async () => ({ status: 200, text: page }) });
  w.svc = make(); w.restart = () => { w.svc.stop(); w.svc = make(); };
  await w.svc.bridge({ action: "config", setup: { on: true, token: "t".repeat(70), guild: GUILD, deal: DEAL }, buyer: { pay: "instant", town: "Testowo", name: "Jan" } });
  const run = async (i) => { const n = w.calls.length; await w.svc.handleInteraction({ id: `i${n}`, token: "tok", application_id: "app", guild_id: GUILD, channel_id: DEAL, message: { id: MSG, flags: 64 }, ...i }); const c = w.calls.slice(n); return { ...c.find((x) => /\/callback$/.test(x.url)).body, edit: c.find((x) => /@original$/.test(x.url))?.body, more: c.filter((x) => x.url === "/webhooks/app/tok").map((x) => x.body) }; };
  w.click = (custom_id, member = OWNER, flags = 64) => run({ type: 3, member, data: { custom_id }, message: { id: MSG, flags } });
  w.submit = (custom_id, fields, member = OWNER) => run({ type: 5, member, data: { custom_id, components: Object.entries(fields).map(([k, v]) => ({ component: { type: 4, custom_id: k, value: v } })) } });
  w.card = async (reply = { ad: AD, price: PRICE }) => { const j = await w.svc.replies.wait(5000); w.jobs.push(j); if (j) await w.svc.bridge({ action: "reply-done", id: j.id, lease: j.lease, ...(reply.error ? reply : { reply }) }); };
  w.ad = async (id, fields = {}, reply, member) => { const c = w.card(reply), r = await w.submit(`mag:olxsave:${id}`, { spec: "M", done: "nowe klocki", flaws: "rysy", extra: "1480 km", ask: "", ...fields }, member); await c; return r; };
  w.deal = async () => { await w.svc.bridge({ action: "publish", category: "deal", noticeId: "d1", payload: { embeds: [{ title: "🚲 Giant", url: LINK, color: 1, fields: [] }] }, deal: { location: "74906 Bad Rappenau", ebike: true, est: 7000 },
    evaluation: { url: LINK, title: "Giant Trance X E+ 2 2022", verdict: "approved", model: "m", reason: "r", category: "e_mtb", priceEur: 1400, details: { typ: "elektryk_gorski", rocznik: 2022, rozmiar_ramy: "M", naprawy: "odpowietrzenie hamulców — 180 zł" } } }); await w.click(`deal:bought:${LID}`, OWNER, 0); await w.submit(`deal:bought-save:${LID}`, { price: "1100 €" }); await new Promise((r) => setTimeout(r, 60)); };
  w.sent = () => w.calls.filter((c) => c.method === "POST" && /^\/channels\/\d+\/messages$/.test(c.url));
  return w;
}
const fields = (m) => Object.fromEntries(m.data.components.map((l) => [l.component.custom_id, l.component.value]));

await test("Cała droga: „📝 Ogłoszenie” → okienko → zlecenie z danymi z alertu i niemieckim opisem → podsumowanie, tytuł i opis; drugi raz bez pytania AI; „Wystawiony” ma już cenę", async () => {
  const w = await setup();
  try {
    await w.deal(); const m = await w.click(`mag:olx:${LID}`); assert.equal(m.type, 9); assert.deepEqual(Object.keys(fields(m)), ["spec", "done", "flaws", "extra", "ask"]); assert.equal(m.data.components[3].label, "Przebieg i bateria"); for (const l of m.data.components) assert.ok(l.label.length <= 45);
    const r = await w.ad(LID); assert.equal(r.type, 5); assert.equal(r.data.flags, 64); assert.match(r.edit.content, /ogłoszenie na OLX\n\*\*Cennik:\*\*/); assert.deepEqual(r.more.map((x) => [x.content, x.flags]), [[AD.tytul, 68], [TEXT, 68]]);
    const j = w.jobs[0]; assert.deepEqual([j.kind, j.typ, j.known.rozmiar, j.todo, j.done, j.extra], ["olx", "elektryk_gorski", "M", "odpowietrzenie hamulców", "nowe klocki", "1480 km"]); assert.match(j.desc, /Bremsen müssten entlüftet/); assert.match(r.edit.content, /Zysk: /, "koszt zakupu znany → zysk");
    const again = await w.click(`mag:olx:${LID}`); assert.equal(again.type, 7); assert.match(again.data.content, /ogłoszenie na OLX/); assert.ok(!("follow" in again.data)); assert.deepEqual(again.more.map((x) => x.content), [AD.tytul, TEXT]); assert.equal(w.jobs.length, 1, "bez drugiego pytania AI");
    w.restart(); assert.match((await w.click(`mag:open:${LID}`)).data.content, /Cennik: 6 ?900–8 ?800 zł/, "ogłoszenie przeżywa restart"); assert.equal(fields(await w.click(`mag:olxform:${LID}`)).done, "nowe klocki"); assert.equal(fields(await w.click(`mag:ask:${LID}`)).ask, "7900");
    await w.submit(`mag:ask-save:${LID}`, { ask: "9900", day: "" }); assert.match((await w.click(`mag:open:${LID}`)).data.content, /Twoja cena 13% powyżej pasma/);
    const more = await w.ad(LID, { ask: "8000" }); assert.match(more.edit.content, /Twoje 8 ?000 zł jest w paśmie/, "nowa cena wpisana w okienku"); assert.equal(w.svc.stock.get(LID).olx.form.ask, 8000); assert.match((await w.click(`mag:olx:${LID}`)).data.content, /Twoje 9 ?900 zł/, "później liczy się cena, za którą rower wisi");
    await w.submit(`mag:edit-save:${LID}`, { title: "Giant Trance X E+ 3", buy: "1100 €", day: "", costs: "", note: "" }); assert.match((await w.click(`mag:olx:${LID}`)).data.content, /Rower ma teraz inną nazwę/);
  } finally { w.svc.stop(); }
});

await test("Gdy coś nie działa: karta zamknięta, błąd AI, pół odpowiedzi, zła cena, rower sprzedany albo usunięty w trakcie; brak wyceny nie psuje ogłoszenia", async () => {
  const w = await setup();
  try {
    const add = await w.submit("mag:add-save", { title: "Radon Slide 2019", buy: "800 €", day: "", costs: "", note: "" }), id = w.svc.stock.list()[0].id; assert.ok(add.data.content);
    assert.equal((await w.click(`mag:olx:${id}`)).data.components[3].label, "Co jeszcze warto napisać?"); assert.match((await w.submit(`mag:olxsave:${id}`, { ask: "7,7" })).data.content, /Nie rozumiem ceny/);
    w.t += 5 * 60e3; assert.match((await w.submit(`mag:olxsave:${id}`, { spec: "M" })).data.content, /Karta skanera na laptopie nie odpowiada/); assert.match((await w.svc.tryOut({ olx: { title: "Radon" } })).error, /Karta skanera nie odpowiada/);
    const fail = await w.ad(id, {}, { error: "AI nie odpowiedziała. Spróbuj jeszcze raz za chwilę." }); assert.match(fail.edit.content, /Nie udało się napisać ogłoszenia: AI nie odpowiedziała/); assert.equal(fail.more.length, 0); assert.equal(fail.edit.components[0].components[0].custom_id, `mag:olxform:${id}`); assert.ok(!w.svc.stock.get(id).olx);
    w.t += 10e3; assert.match((await w.ad(id, {}, { ad: { tytul: "x" }, price: null })).edit.content, /nie napisała pełnego/); w.t += 10e3; const noPrice = await w.ad(id, {}, { ad: AD, price: null }); assert.match(noPrice.edit.content, /nie odpowiedziała na pytanie o cenę/); assert.equal(noPrice.more.length, 2); assert.ok(!/Cennik/.test((await w.click(`mag:open:${id}`)).data.content));
    w.t += 10e3; const c = w.svc.replies.wait(5000), late = w.submit(`mag:olxsave:${id}`, { spec: "L" }), j = await c; await w.click(`mag:del:${id}`); await w.svc.bridge({ action: "reply-done", id: j.id, lease: j.lease, reply: { ad: AD, price: PRICE } }); const gone = await late; assert.equal(gone.more.length, 0); assert.match(gone.edit.content, /nie jest już w Twoim magazynie, więc ogłoszenia nie zapisałem/); await w.click(`mag:back:${id}`); assert.equal(w.svc.stock.get(id).olx.source, "brak", "usunięty rower nie dostał nowego ogłoszenia");
    const give = (j, title) => w.svc.bridge({ action: "reply-done", id: j.id, lease: j.lease, reply: { ad: { ...AD, tytul: title }, price: PRICE } }); w.t += 10e3; const first = w.submit(`mag:olxsave:${id}`, { spec: "A" }), j1 = await w.svc.replies.wait(5000); w.t += 10e3; const second = w.submit(`mag:olxsave:${id}`, { spec: "B" }), j2 = await w.svc.replies.wait(5000);
    await give(j2, "Radon Slide 2019, nowsze ogłoszenie"); await second; const seen = w.calls.length; await give(j1, "Radon Slide 2019, starsze ogłoszenie"); await first; const slow = w.calls.slice(seen).filter((c) => /webhooks/.test(c.url)); assert.equal(slow.length, 1, "bez tekstów do skopiowania"); assert.match(slow[0].body.content, /ma już nowsze ogłoszenie/); assert.match(w.svc.stock.get(id).olx.title, /nowsze/, "spóźniona odpowiedź nie przykrywa nowszej");
    w.t += 10e3; const c3 = w.svc.replies.wait(5000), sold = w.submit(`mag:olxsave:${id}`, { spec: "C" }), j3 = await c3; await w.submit(`mag:sell-save:${id}`, { sold: "4000", day: "", costs: "" }); await give(j3, "Radon Slide 2019, po sprzedaży"); const s3 = await sold; assert.match(s3.edit.content, /jest już sprzedany, więc ogłoszenia nie zapisałem/); assert.equal(s3.more.length, 0); assert.match(w.svc.stock.get(id).olx.title, /nowsze/); await w.click(`mag:unsell:${id}`);
    await w.submit(`mag:sell-save:${id}`, { sold: "4000", day: "", costs: "" }); assert.match((await w.click(`mag:olx:${id}`)).data.content, /już sprzedany/); assert.ok(!JSON.stringify((await w.click(`mag:open:${id}`)).data.components).includes("mag:olx"));
  } finally { w.svc.stop(); }
});

await test("Cudzy rower: kolega nie zrobi mu ogłoszenia ani nie zobaczy gotowego; własny może", async () => {
  const w = await setup();
  try {
    w.svc.deals.setAllowed(MATE.user.id, true); await w.deal(); await w.ad(LID); const n = w.jobs.length;
    for (const a of ["olx", "olxform", "olxok", "olxauto"]) { const r = await w.click(`mag:${a}:${LID}`, MATE); assert.equal(r.type, 4, a); assert.match(r.data.content, /kupił ktoś inny/); assert.equal(r.more.length, 0); }
    assert.match((await w.submit(`mag:olxsave:${LID}`, { spec: "M" }, MATE)).data.content, /kupił ktoś inny/); assert.equal(w.jobs.length, n);
    await w.submit("mag:add-save", { title: "Cube Stereo", buy: "700 €", day: "", costs: "", note: "" }, MATE); const mine = w.svc.stock.list().find((b) => b.by.id === MATE.user.id); w.t += 10e3; assert.equal((await w.ad(mine.id, {}, undefined, MATE)).more.length, 2);
  } finally { w.svc.stop(); }
});

await test("OLX zdejmuje ogłoszenie po 30 dniach: przypomnienie w 27. dniu, raz na okres; „Przedłużone” zaczyna następny, „Przedłuża się samo” wyłącza, nowa data wystawienia liczy od nowa", async () => {
  const w = await setup();
  try {
    await w.submit("mag:add-save", { title: "Radon Slide 2019", buy: "800 €", day: "", costs: "", note: "" }); const id = w.svc.stock.list()[0].id, tick = async (days = 0) => { w.t += days * DAY; const n = w.sent().length; await w.svc.stock.tick(); return w.sent().slice(n); };
    await w.submit(`mag:ask-save:${id}`, { ask: "4000", day: "" }); assert.equal((await tick(26)).length, 0);
    const first = await tick(1); assert.equal(first.length, 1); assert.match(first[0].body.content, /wisi od 27 dni, a OLX zdejmuje ogłoszenie po 30\. Kliknij w OLX „Przedłuż” albo włącz Autoprzedłużenie\./); assert.ok(!/zł|€|4000/.test(first[0].body.content)); const [ok1, auto1, sell1] = first[0].body.components[0].components.map((c) => c.custom_id); assert.match(ok1, new RegExp(`^mag:olxok:${id}:\\w+$`)); assert.match(auto1, new RegExp(`^mag:olxauto:${id}:\\w+$`)); assert.equal(sell1, `mag:sell:${id}`); assert.ok(first[0].body.nonce.length <= 25);
    assert.equal((await tick(1)).length, 0, "raz na okres"); assert.match((await w.click(ok1, OWNER, 0)).data.content, /przedłużone, przypomnę przed następnym końcem/); const from = w.svc.stock.get(id).olxAt; for (const old of [ok1, auto1]) assert.match((await w.click(old, OWNER, 0)).data.content, /to już zapisane/); assert.ok(!w.svc.stock.get(id).olxOff); assert.equal(w.svc.stock.get(id).olxAt, from, "drugie kliknięcie nie przesuwa okresu"); assert.equal((await tick(27)).length, 0, "55. dzień");
    const second = await tick(2); assert.equal(second.length, 1, "57. dzień: 27. dzień drugiego okresu"); assert.match(second[0].body.content, /wisi od 27 dni/); assert.notEqual(second[0].body.nonce, first[0].body.nonce);
    const sell = await tick(4); assert.match(sell[0].body.content, /wisi od 61 dni\. Może pora zejść z ceny/, "przypomnienie o cenie działa obok"); await w.click(`mag:olxauto:${id}`, OWNER, 0); assert.equal((await tick(26)).filter((c) => /OLX zdejmuje/.test(c.body.content)).length, 0, "autoprzedłużenie"); const card = (await w.click(`mag:open:${id}`)).data; assert.match(card.content, /OLX: przedłuża się samo/); assert.ok(JSON.stringify(card.components).includes(`mag:olxon:${id}`)); assert.match((await w.click(`mag:olxon:${id}`)).data.content, /^ℹ️ Znowu przypominam o końcu ogłoszenia na OLX\./); assert.equal(w.svc.stock.get(id).olxOff, false); const now60 = (w.t - w.svc.stock.get(id).olxAt) / DAY; assert.ok(now60 >= 0 && now60 < 30 && w.svc.stock.get(id).olxSent === null, `po autoprzedłużeniu liczy bieżący okres (${now60})`); await w.click(`mag:olxauto:${id}`, OWNER, 0);
    await w.submit(`mag:ask-save:${id}`, { ask: "3800", day: "" }); assert.ok(w.svc.stock.get(id).olxOff && w.svc.stock.get(id).olxAt, "sama cena niczego nie zmienia"); await w.submit(`mag:ask-save:${id}`, { ask: "3800", day: "dziś" }); assert.deepEqual([w.svc.stock.get(id).olxAt, w.svc.stock.get(id).olxOff], [null, false]);
    const anew = await tick(27); assert.equal(anew.length, 1); assert.match(anew[0].body.content, /wisi od 27 dni, a OLX/, "nowe ogłoszenie przypomina od nowa");
    await w.submit("mag:add-save", { title: "Cube Stereo", buy: "700 €", day: "", costs: "", note: "" }); const b2 = w.svc.stock.list().find((b) => b.title === "Cube Stereo").id; await w.submit(`mag:ask-save:${b2}`, { ask: "3000", day: "" }); w.t += 27 * DAY; w.discord = (c) => (/\/channels\/\d+\/messages$/.test(c.url) ? { status: 500 } : null); await w.svc.stock.tick(); assert.equal(w.svc.stock.get(b2).olxSent ?? null, null, "błąd Discorda → następna próba"); w.discord = null; w.t += HOUR; assert.equal((await tick()).filter((c) => /Cube Stereo/.test(c.body.content)).length, 1);
    await w.submit(`mag:sell-save:${b2}`, { sold: "2900", day: "", costs: "" }); assert.equal((await tick(1)).filter((c) => /Cube/.test(c.body.content)).length, 0);
    await w.submit("mag:add-save", { title: "Po urlopie", buy: "700 €", day: "", costs: "", note: "" }); const b3 = w.svc.stock.list().find((b) => b.title === "Po urlopie").id; w.svc.stock.update(b3, { boughtAt: w.t - 90 * DAY, listedAt: w.t - 50 * DAY, ask: 2000 }, { id: "1", name: "x" }); const late = (await tick()).filter((c) => /Po urlopie/.test(c.body.content)); assert.equal(late.length, 1); assert.match(late[0].body.content, /wystawiony 50 dni temu, a OLX zdejmuje ogłoszenie po 30\. Sprawdź, czy dalej wisi\./, "laptop był wyłączony: nie piszę, że wisi");
    await w.click(`mag:olxok:${b3}`, OWNER, 0); assert.equal(w.svc.stock.get(b3).olxAt, w.t, "odnowione po terminie: 30 dni od dziś"); w.svc.stock.update(b3, { listedAt: null }, { id: "1", name: "x" }); assert.match((await w.click(`mag:olxok:${b3}`, OWNER, 0)).data.content, /nie jest teraz wystawiony/);
  } finally { w.svc.stop(); }
});

console.log(results.join("\n"));
const bad = results.filter((r) => r.startsWith("❌")).length;
console.log(`\n${results.length - bad}/${results.length} OK`);
process.exit(bad ? 1 : 0);
