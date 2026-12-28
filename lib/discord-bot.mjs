import { randomUUID } from "node:crypto";
import { listingUrl } from "./listing-url.mjs";


export const DISCORD_API = "https://discord.com/api/v10";
export const NO_MENTIONS = { parse: [] };

// v6.43 (prośba właściciela): wynik słowami skanera — okazja / na granicy / niepewne / odrzucone
export const VERDICT_LABELS = { approved: "Okazja", near: "Na granicy", uncertain: "Niepewne", rejected: "Odrzucone" };
const VERDICT_COLORS = { approved: 0x2a9d68, near: 0x3b82f6, uncertain: 0xde9d36, rejected: 0xc34c52 };

export function button(custom_id, label, style = 2) {
  return { type: 2, custom_id, label, style };
}

export function buttonRow(...buttons) {
  return { type: 1, components: buttons };
}

export function correctionButton(evaluationId) {
  return button("bike:correct:" + evaluationId, "Popraw ocenę");
}

export function evaluationMessage(evaluation) {
  return {
    embeds: [{
      title: evaluation.title,
      url: evaluation.url,
      color: VERDICT_COLORS[evaluation.verdict],
      fields: [
        ...(evaluation.priceEur == null ? [] : [{ name: "Cena", value: String(evaluation.priceEur) + " EUR", inline: true }]),
        { name: "Wynik", value: VERDICT_LABELS[evaluation.verdict], inline: true },
        { name: "Model AI", value: evaluation.model, inline: true },
        { name: "Uzasadnienie", value: evaluation.reason },
      ],
    }],
    components: [buttonRow(correctionButton(evaluation.evaluationId))],
    allowed_mentions: NO_MENTIONS,
  };
}

export function makeEvaluation(input) {
  const listing = listingUrl(input.url);
  if (!listing) throw new Error("Nieprawidłowy link Kleinanzeigen.");
  const model = input.model?.trim();
  const reason = input.reason?.trim();
  if (!model || !reason || !Object.hasOwn(VERDICT_LABELS, input.verdict)) {
    throw new Error("Ocena wymaga faktycznej decyzji, modelu AI i uzasadnienia.");
  }

  return {
    evaluationId: randomUUID(),
    listingId: listing.id,
    url: listing.url,
    title: input.title?.trim().slice(0, 256) || "Ogłoszenie " + listing.id,
    verdict: input.verdict,
    model: model.slice(0, 120),
    reason: reason.slice(0, 1000),
    priceEur: Number.isFinite(input.priceEur) ? input.priceEur : null,
    category: input.category?.trim().slice(0, 120) || null,
    // v6.46: szczegóły analizy (rocznik, widelec, rama, wycena…) — zapisywane z uwagą „Popraw ocenę”, żeby dało się sprawdzić, co AI przyjęło
    ...(cleanDetails(input.details) ? { details: cleanDetails(input.details) } : {}),
    checkedAt: new Date().toISOString(),
  };
}

const DETAIL_KEYS = ["typ", "rocznik", "rocznik_zrodlo", "rocznik_zakres", "widelec", "rama", "rama_zrodlo", "cena_zakupu_eur", "szacowana_sprzedaz_eur",
  "przewidywany_zysk", "rozmiar_ramy", "bez_wartosci", "bez_wartosci_powod", "ostrzezenia", "stan", "zdjecia", "pekniecie", "naprawy", "tylny_amortyzator", "silnik", "kola", "wyceniony_jako", "model_ze_zdjec"];
export function cleanDetails(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const out = {};
  for (const k of DETAIL_KEYS) {
    const v = d[k];
    if (v == null || v === "") continue;
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean") out[k] = v;
    else if (typeof v === "string") out[k] = v.slice(0, 200);
  }
  return Object.keys(out).length ? out : null;
}
