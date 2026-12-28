// v6.64: okienko „Przetłumacz” — pod okazją (gdy ktoś już pisze ze sprzedawcą) i w panelu. Wynik widzi tylko osoba, która kliknęła.
// Dwa pola: wiadomość sprzedawcy i (po polsku) co chcesz odpisać. Wystarczy jedno z nich.
import { NO_MENTIONS } from "./discord-bot.mjs";
import { field } from "./deal-interactions.mjs";
import { TEXT_MAX, WANT_MAX, checkReply, redact, replyMessage } from "./reply.mjs";

const EPHEMERAL = 64;
const note = (content) => ({ type: 4, data: { content, flags: EPHEMERAL, allowed_mentions: NO_MENTIONS } });
const box = (label, custom_id, { value = "", max, placeholder }) => ({ type: 18, label, component: { type: 4, custom_id, style: 2, max_length: max, required: false, ...(value ? { value: value.slice(0, max) } : {}), placeholder } });
const form = (custom_id, { text = "", want = "" } = {}) => ({ type: 9, data: { custom_id, title: "Rozmowa ze sprzedawcą", components: [
  box("Co napisał sprzedawca?", "text", { value: text, max: TEXT_MAX, placeholder: "Wklej jego wiadomość. Telefon, e-mail i adres wytnę, zanim tekst trafi do AI." }),
  box("Co chcesz odpisać? Po polsku, może być puste", "want", { value: want, max: WANT_MAX, placeholder: "np. zgoda na 650, kierowca będzie w niedzielę po południu" }),
] } });
const CLOSED = "Karta skanera na laptopie nie odpowiada, a tylko ona może zapytać AI. Otwórz ją albo odśwież i spróbuj jeszcze raz.";

export function replyInteraction(interaction, { deals, replies, manager, defer, after = () => {} }) {
  if (!replies) return null;
  const id = interaction.data?.custom_id ?? "", type = interaction.type;
  const open = /^say:open:(\d{1,15})$/.exec(id);
  if (open && type === 3) return form(`say:go:${open[1]}`);
  const again = /^say:again:([\da-f-]{8,20})$/.exec(id);
  if (again && type === 3) {
    const talk = replies.recall(again[1]);
    return talk ? form(`say:go:${talk.lid}`, talk) : note("Tej rozmowy już nie pamiętam (trzymam ją godzinę). Wklej wiadomość jeszcze raz.");
  }
  const go = /^say:go:(\d{1,15})$/.exec(id);
  if (!go || type !== 5) return null;

  const lid = go[1], text = field(interaction.data, "text"), want = field(interaction.data, "want");
  if (!text && !want) return note("Wklej wiadomość sprzedawcy albo napisz po polsku, co mam przetłumaczyć.");
  if (!replies.alive()) return note(CLOSED);
  const user = { id: String(interaction.member.user.id), name: String(interaction.member?.nick || interaction.member?.user?.global_name || interaction.member?.user?.username || "ktoś").slice(0, 60), manager };
  const deal = lid === "0" ? null : deals?.get(lid) || null, buyer = deals?.buyer() || {};
  const may = manager || deals?.allowed(user.id) === true || (interaction.dm === true && deals.dmLead(deal, user.id)); // v6.90: na priv swój rower

  return defer(async () => {
    const safe = redact(text), wish = redact(want, safe.map), map = wish.map;
    const price = deal ? deal.ad?.price || deal.price || null : null, offer = deal?.near ? deal.near.asked ?? deal.near.offer : null;
    const got = await replies.ask({ text: safe.text, want: wish.text, pay: buyer.pay || "instant", deal: deal ? { title: redact(deal.title).text, price, offer } : null }, user.id);
    if (got.error) return { content: `Nie udało się przetłumaczyć: ${got.error}`, allowed_mentions: NO_MENTIONS };
    const res = checkReply(got.reply, { text, want, map, known: [price, offer, deal?.price].filter(Number.isFinite), name: buyer.name || "", pay: buyer.pay || "instant" });
    // Wklejona odpowiedź to dowód, że sprzedawca odpisał: status zmieniam sam, jeśli rower prowadzi ta osoba (albo nikt), i przypomnienie po dobie znika
    let status = null;
    if (deal && may && text && res.state !== "sprzedany" && ["take", "wrote"].includes(deal.status) && (!deal.by || deal.by.id === user.id)) {
      const r = deals.act(lid, "replied", user);
      if (r.ok) { status = "📌 Zaznaczyłem przy okazji „Odpisał”."; after(() => deals.push(r.rec)); }
    }
    const key = replies.remember({ lid, text, want });
    return replyMessage(res, { lid: deal ? lid : "0", key, deal, status, may });
  });
}
