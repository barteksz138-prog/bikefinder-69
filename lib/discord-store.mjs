// v6.41: magazyn bota Discord na laptopie — pliki w data/ zamiast Upstash Redis (PR #48 był pisany pod Vercela).
// Oceny (do przycisku „Popraw ocenę” i „Sprawdź rower”), uwagi (eksport JSON) i kolejka zleceń „Sprawdź rower” (w pamięci).
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const REVIEW_PAGE_SIZE = 200;
const MAX_EVALUATIONS = 3000;

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const writeJson = (file, data) => { fs.writeFileSync(file + ".nowy", JSON.stringify(data)); fs.renameSync(file + ".nowy", file); };

export function fileReviewStore(dir) {
  const evalFile = path.join(dir, "discord-oceny.json");
  const corrFile = path.join(dir, "discord-uwagi.json");
  let ev = readJson(evalFile, null);
  if (!ev || typeof ev.evaluations !== "object") ev = { evaluations: {}, latest: {} };
  let corr = readJson(corrFile, []);
  if (!Array.isArray(corr)) corr = [];
  return {
    async recordEvaluation(evaluation) {
      ev.evaluations[evaluation.evaluationId] = evaluation;
      ev.latest[evaluation.listingId] = evaluation.evaluationId;
      const ids = Object.keys(ev.evaluations);
      if (ids.length > MAX_EVALUATIONS) {
        // najstarsze wypadają (uwagi zapisują pełną kopię oceny, więc nic nie ginie z eksportu)
        ids.sort((a, b) => String(ev.evaluations[a].checkedAt).localeCompare(String(ev.evaluations[b].checkedAt)));
        for (const id of ids.slice(0, ids.length - MAX_EVALUATIONS)) {
          const e = ev.evaluations[id];
          delete ev.evaluations[id];
          if (ev.latest[e.listingId] === id) delete ev.latest[e.listingId];
        }
      }
      writeJson(evalFile, ev);
    },
    async evaluation(id) { return ev.evaluations[id] || null; },
    async latest(listingId) { const id = ev.latest[listingId]; return id ? ev.evaluations[id] || null : null; },
    async saveCorrection(correction) {
      if (corr.some(c => c.id === correction.id)) return 0;
      corr.push(correction);
      writeJson(corrFile, corr);
      return 1;
    },
    // v6.44: odczyt wszystkich wpisów (uwagi i prompty) i oznaczanie jako załatwione — dla /api/uwagi
    async allCorrections() { return corr.slice(); },
    // v6.46: dopisanie danych do uwagi (np. migawka ogłoszenia z opisem i zdjęciami)
    async updateCorrection(id, patch) {
      const e = corr.find(c => c.id === id);
      if (!e) return false;
      Object.assign(e, patch);
      writeJson(corrFile, corr);
      return true;
    },
    async markDone(id, done = true) {
      const e = corr.find(c => c.id === id);
      if (!e) return false;
      if (done) e.done = new Date().toISOString(); else delete e.done;
      writeJson(corrFile, corr);
      return true;
    },
    async correctionPage(offset) {
      const entries = corr.slice(offset, offset + REVIEW_PAGE_SIZE + 1);
      return { entries: entries.slice(0, REVIEW_PAGE_SIZE), next: entries.length > REVIEW_PAGE_SIZE ? offset + REVIEW_PAGE_SIZE : null };
    },
  };
}

// Kolejka „Sprawdź rower”: najwyżej 12 zleceń, wygasają po 13 min (token odpowiedzi Discorda żyje 15 min),
// jedna osoba — jedno zlecenie na 90 s, ten sam rower nie dwa razy. Skaner pobiera zlecenie z dzierżawą 10 min.
export function memoryJobs({ now = Date.now, max = 12, expiresMs = 13 * 60 * 1000, rateMs = 90 * 1000, leaseMs = 10 * 60 * 1000, readyDelayMs = 0 } = {}) {
  const jobs = new Map();
  const requesters = new Map();
  const prune = () => {
    for (const [id, j] of jobs) if (now() - j.createdAt > expiresMs) jobs.delete(id);
    for (const [u, t] of requesters) if (now() - t > rateMs) requesters.delete(u);
  };
  return {
    async enqueue(listing, interaction) {
      prune();
      if ([...jobs.values()].some(j => j.listing.id === listing.id)) return "existing";
      const user = interaction.member?.user?.id;
      if (user && requesters.has(user)) return "rate";
      if (jobs.size >= max) return "busy";
      const id = randomUUID();
      jobs.set(id, { id, listing, token: interaction.token, applicationId: interaction.application_id, createdAt: now(), readyAt: now() + readyDelayMs, lease: null, leaseAt: 0 });
      if (user) requesters.set(user, now());
      return "queued";
    },
    async claim() {
      prune();
      for (const j of jobs.values()) {
        if (j.readyAt > now()) continue;
        if (j.lease && now() - j.leaseAt < leaseMs) continue;
        j.lease = randomUUID(); j.leaseAt = now();
        return { id: j.id, listing: j.listing, lease: j.lease };
      }
      return null;
    },
    async accepted(id, lease) { const j = jobs.get(id); return j && j.lease === lease ? j : null; },
    async finish(job) { jobs.delete(job.id); },
    size() { prune(); return jobs.size; },
  };
}
