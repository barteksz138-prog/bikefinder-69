// v6.67: plik JSON z danymi, których nie da się odtworzyć (magazyn, wzory okazji).
// • Zapis: nowy plik obok, fsync i podmiana, więc przerwany zapis albo rozładowana bateria nie psują starego.
// • Raz dziennie, przed pierwszym zapisem, kopia w data/kopie/<nazwa>-RRRR-MM-DD.json (zostaje `copies` najnowszych).
// • Odczyt: zepsuta treść = plik odkładany obok i ostatnia dobra kopia; brak pliku = też kopia, a gdy jej nie ma, pusto.
//   Plik, którego nie da się przeczytać (blokada, brak uprawnień), wstrzymuje zapis — inaczej pusty stan przykryłby prawdziwe dane.
import fs from "node:fs";
import path from "node:path";

export function jsonFile({ file, valid, empty, copies = 0, log = () => {}, now = Date.now }) {
  const name = path.basename(file, ".json"), dir = path.join(path.dirname(file), "kopie"), isCopy = new RegExp(`^${name}-\\d{4}-\\d{2}-\\d{2}\\.json$`);
  let error = null;
  const parse = (f) => { const x = JSON.parse(fs.readFileSync(f, "utf8")); if (!valid(x)) throw new Error("niespodziewana budowa pliku"); return x; };
  const listCopies = () => { try { return fs.readdirSync(dir).filter((n) => isCopy.test(n)).sort().reverse(); } catch (e) { if (e.code === "ENOENT") return []; throw e; } };
  // Najnowsza dobra kopia; kopia (albo cały folder kopii, v6.74) chwilowo zablokowana to nie powód, żeby cofać się do starszej albo zaczynać od pustego pliku (busy)
  const fromCopy = () => { let names; try { names = listCopies(); } catch (e) { return { busy: e.code || "błąd" }; } for (const c of names) { try { return { data: parse(path.join(dir, c)), day: c.slice(name.length + 1, -5) }; } catch (e) { if (e.code) return { busy: e.code }; } } return null; };
  const fail = (msg) => { if (error !== msg) log(`${name}: ${msg}`); error = msg; return null; };
  return {
    error: () => error,
    // Zwraca { data, note } albo null, gdy pliku nie da się teraz przeczytać
    load() {
      try { const data = parse(file); error = null; return { data }; } catch (e) {
        if (e.code === "ENOENT") {
          const c = fromCopy(); if (c?.busy) return fail(`nie da się odczytać kopii (${c.busy})`);
          error = null;
          if (c) log(`${name}: brak pliku, wczytana kopia z ${c.day}`);
          return c ? { data: c.data, note: `Pliku nie było, więc wczytałem kopię z ${c.day}.` } : { data: empty() };
        }
        if (e.code) return fail(`nie da się odczytać pliku (${e.code})`);
        const aside = `${file}.uszkodzony-${now()}`;
        try { fs.renameSync(file, aside); } catch (e2) { return fail(`plik jest uszkodzony i nie da się go odłożyć (${e2.code || e2.message})`); }
        const c = fromCopy(); if (c?.busy) return fail(`plik był uszkodzony, a kopii nie da się teraz odczytać (${c.busy})`);
        error = null;
        log(`${name}: plik był uszkodzony, ${c ? `wczytana kopia z ${c.day}` : "a kopii nie ma"}; stary plik: ${path.basename(aside)}`);
        return c ? { data: c.data, note: `Plik był uszkodzony, więc wczytałem kopię z ${c.day}.` } : { data: empty(), note: `Plik był uszkodzony, a kopii nie było. Stary leży obok jako ${path.basename(aside)}.` };
      }
    },
    save(data) {
      if (error) return false;
      try {
        const fd = fs.openSync(file + ".nowy", "w");
        try { fs.writeFileSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        if (copies > 0) {
          const today = path.join(dir, `${name}-${new Date(now()).toISOString().slice(0, 10)}.json`);
          if (!fs.existsSync(today) && fs.existsSync(file)) { fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(file, today); for (const old of listCopies().slice(copies)) fs.rmSync(path.join(dir, old), { force: true }); }
        }
        fs.renameSync(file + ".nowy", file);
        return true;
      } catch (e) { log(`${name}: zapis — ${e.message}`); return false; }
    },
  };
}
