import { randomUUID } from "node:crypto";
import { listingUrl } from "./listing-url.mjs";


export const DISCORD_API = "https://discord.com/api/v10";
export const NO_MENTIONS = { parse: [] };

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
      color: { approved: 0x2a9d68, rejected: 0xc34c52, uncertain: 0xde9d36 }[evaluation.verdict],
      fields: [
        ...(evaluation.priceEur == null ? [] : [{ name: "Cena", value: String(evaluation.priceEur) + " EUR", inline: true }]),
        { name: "Wynik", value: { approved: "Zatwierdzony", rejected: "Odrzucony", uncertain: "Niepewny" }[evaluation.verdict], inline: true },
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
  if (!model || !reason || !["approved", "rejected", "uncertain"].includes(input.verdict)) {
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
    checkedAt: new Date().toISOString(),
  };
}
