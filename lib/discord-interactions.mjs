import { createPublicKey, verify } from "node:crypto";
import { button, buttonRow, evaluationMessage, NO_MENTIONS } from "./discord-bot.mjs";
import { listingUrl } from "./listing-url.mjs";
import { dealInteraction } from "./deal-interactions.mjs";
import { replyInteraction } from "./reply-interactions.mjs";
import { stockInteraction } from "./stock-interactions.mjs";
import { marketInteraction } from "./market-interactions.mjs";
import { spendInteraction } from "./spend.mjs";
import { scannerInteraction } from "./scanner-interactions.mjs";
import { numbers } from "./market.mjs";
import { parsePln } from "./stock.mjs";
import { NOTIFY, createdMessage } from "./notify.mjs";

const EPHEMERAL = 64;
const MANAGE_GUILD = 32n;
const ADMINISTRATOR = 8n;
const MAX_REQUEST_SIZE = 64 * 1024;
const MAX_SIGNATURE_AGE = 300_000;

export function verifyDiscordRequest(headers, body, publicKey, now = Date.now()) {
  const signature = headers.get("x-signature-ed25519") ?? "";
  const timestamp = headers.get("x-signature-timestamp") ?? "";
  if (!/^[\da-f]{64}$/i.test(publicKey ?? "") || !/^[\da-f]{128}$/i.test(signature)
      || !/^\d{10}$/.test(timestamp) || Math.abs(now - Number(timestamp) * 1000) > MAX_SIGNATURE_AGE
      || body.byteLength > MAX_REQUEST_SIZE) return false;

  const key = createPublicKey({
    key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(publicKey, "hex")]),
    format: "der",
    type: "spki",
  });
  return verify(null, Buffer.concat([Buffer.from(timestamp), Buffer.from(body)]), key, Buffer.from(signature, "hex"));
}

function message(content) {
  return { type: 4, data: { content, flags: EPHEMERAL, allowed_mentions: NO_MENTIONS } };
}

function textInput(label, custom_id, style, max_length, required = true) {
  return { type: 18, label, component: { type: 4, custom_id, style, max_length, required } };
}

function modal(custom_id, title, components) {
  return { type: 9, data: { custom_id, title, components } };
}

function field(data, id) {
  for (const row of data?.components ?? []) {
    const input = row.component ?? row.components?.find((item) => item.custom_id === id);
    if (input?.custom_id === id && typeof input.value === "string") return input.value.trim();
  }
  return "";
}

function canManage(interaction) {
  const permissions = interaction.member?.permissions ?? "";
  return /^\d+$/.test(permissions) && (BigInt(permissions) & (MANAGE_GUILD | ADMINISTRATOR)) !== 0n;
}

// v6.44 (prośba właściciela): prompt dla Claude z panelu — zapisywany razem z uwagami (data/discord-uwagi.json, type: "prompt")
function promptButton() {
  return button("bike:prompt", "💡 Napisz do Claude", 2);
}

function downloadButton(offset = 0) {
  return button("bike:download:" + offset, offset ? "Pobierz kolejną część" : "Pobierz dane");
}

export function interactionResponse(interaction, { env, store, defer, queueCheck, setStatsChannel, onCorrection, deals, carriers, replies, after, follow, stock, now, ads, market, scanner, background, hours, notify = null, spend = null }) {
  if (interaction.type === 1) return { type: 1 };
  // v6.90: rozmowa na priv. Discord nie podaje tam uprawnień, więc nikt nie jest tu zarządzającym; swój rower prowadzi osoba, która dostała jego kartę.
  // Wiadomości inne niż karta traktujemy jak dotychczasowe prywatne („Następni” zmienia tę samą wiadomość)
  if (!interaction.guild_id && env.DISCORD_GUILD_ID && deals?.isDm?.(interaction.user?.id, interaction.channel_id)) {
    const m = interaction.message, card = m && (deals.dmCard(m.id) || (m.components || []).some((r) => (r.components || []).some((c) => /^deal:take:/.test(c.custom_id || "")))); // także dawna karta tego roweru
    interaction = { ...interaction, dm: true, guild_id: env.DISCORD_GUILD_ID, member: { user: interaction.user, nick: deals.dmName(interaction.user.id), permissions: "0" }, ...(m && !card ? { message: { ...m, flags: (m.flags || 0) | EPHEMERAL } } : {}) };
  }
  if (!env.DISCORD_GUILD_ID || interaction.guild_id !== env.DISCORD_GUILD_ID || !interaction.member?.user?.id) {
    return message("Panel Bike Finder jest dostępny na skonfigurowanym serwerze.");
  }

  // v6.61: statusy okazji, transport i przewoźnicy
  const own = dealInteraction(interaction, { deals, carriers, manager: canManage(interaction), after, follow, stock });
  if (own) return own;
  // v6.64: tłumacz rozmowy ze sprzedawcą
  const talk = replyInteraction(interaction, { deals, replies, manager: canManage(interaction), defer, after });
  if (talk) return talk;
  // v6.72: rynek OLX z własnego zapisu — tylko dla zarządzającego serwerem
  const olx = marketInteraction(interaction, { market, stock, manager: canManage(interaction), now, numbers });
  if (olx) return olx;
  // v6.75: stan skanera na telefonie
  const scan = scannerInteraction(interaction, { scanner, background, hours, defer, manager: canManage(interaction) });
  if (scan) return scan;
  // v6.96: wydatki na API — kto ile zapłacił i kto kupuje następny
  const paid = spendInteraction(interaction, { spend, manager: canManage(interaction), allowed: (id) => Boolean(deals?.allowed(id)), after, follow });
  if (paid) return paid;
  // v6.67: magazyn — kupione rowery, daty, zysk
  const kept = stockInteraction(interaction, { stock, manager: canManage(interaction), allowed: (id) => Boolean(deals?.allowed(id)) || (interaction.dm === true && deals.dmAny(id)), defer, follow, now, ads });
  if (kept) return kept;

  if (interaction.type === 2 && interaction.data?.name === "panel") {
    if (!canManage(interaction)) return message("Do publikowania panelu potrzebujesz uprawnienia Zarządzanie serwerem.");
    // v6.46 (prośba z Discorda): jeden panel ze wszystkimi przyciskami, w każdym kanale („Pobierz dane” — tylko zarządzający)
    return {
      type: 4,
      data: {
        content: "**Bike Finder 69**",
        components: [buttonRow(button("bike:check", "Sprawdź rower", 1), button("say:open:0", "🔤 Przetłumacz"), button("near:all", "🧭 Odbiory"), button("mag:list", "📦 Magazyn")), buttonRow(promptButton(), downloadButton(), button("skan:stan", "📡 Skaner"))], // v6.67: magazyn w pierwszym rzędzie; v6.75: stan skanera
        allowed_mentions: NO_MENTIONS,
      },
    };
  }

  // v6.46: /ustaw kanal rodzaj:<statystyki dnia | licznik sprawdzonych | licznik okazji> [kanal]
  if (interaction.type === 2 && interaction.data?.name === "ustaw") {
    if (!canManage(interaction)) return message("Do ustawiania kanałów potrzebujesz uprawnienia Zarządzanie serwerem.");
    // v6.61: /ustaw osoba kto:@… moze:tak/nie — kto poza zarządzającymi może zmieniać statusy okazji
    const person = (interaction.data.options || []).find(o => o.name === "osoba");
    if (person) {
      const id = String((person.options || []).find(o => o.name === "kto")?.value || "");
      const on = (person.options || []).find(o => o.name === "moze")?.value !== false;
      if (!deals || !/^\d{17,20}$/.test(id)) return message("Wybierz osobę.");
      deals.setAllowed(id, on);
      return message(on ? `✅ <@${id}> może klikać „Biorę”, „Napisałem” i pozostałe przyciski pod okazjami.` : `✅ <@${id}> nie zmienia już statusów okazji.`);
    }
    // v6.90: /ustaw kanaly — bot sam zakłada brakujące kanały powiadomień
    if ((interaction.data.options || []).some(o => o.name === "kanaly")) return notify ? defer(async () => ({ content: createdMessage(await notify.create(), notify.list()) })) : message("Ta wersja programu nie ma jeszcze osobnych kanałów.");
    const sub = (interaction.data.options || []).find(o => o.name === "kanal");
    const opt = (n) => (sub?.options || []).find(o => o.name === n)?.value;
    const kind = opt("rodzaj");
    const channelId = opt("kanal") || interaction.channel_id;
    if (notify && Object.hasOwn(NOTIFY, kind || "")) return defer(async () => {
      const r = await notify.set(kind, channelId), { icon, label } = NOTIFY[kind];
      return { content: r.ok ? `✅ Ustawione: ${icon} ${label} przychodzi teraz na <#${channelId}>.` : `Nie udało się ustawić kanału: ${r.error}.` };
    });
    if (!setStatsChannel || !["stats", "checked", "deals"].includes(kind) || !/^\d{17,20}$/.test(channelId || "")) return message("Wybierz rodzaj kanału.");
    return defer(async () => {
      const ok = await setStatsChannel(kind, channelId);
      if (!ok) return { content: "Nie udało się ustawić kanału." };
      const what = { stats: "Statystyki dnia (wiadomość aktualizowana na bieżąco, nowa każdego dnia)", checked: "Licznik w nazwie: sprawdzone rowery dziś", deals: "Licznik w nazwie: wysłane okazje dziś" }[kind];
      return { content: `✅ Ustawione: <#${channelId}> — ${what}.${kind === "stats" ? "" : " Nazwa zmienia się najwyżej co 10 min (limit Discorda). Bot potrzebuje uprawnienia „Zarządzanie kanałami” do tego kanału."}` };
    });
  }

  const customId = interaction.data?.custom_id ?? "";
  if (interaction.type === 3 && customId === "bike:check") {
    return modal("bike:lookup", "Sprawdź rower", [textInput("Link do ogłoszenia Kleinanzeigen", "url", 1, 450)]);
  }
  if (interaction.type === 3 && customId === "bike:prompt") {
    return modal("bike:prompt-save", "Napisz do Claude", [
      textInput("Co zmienić lub dodać w skanerze?", "prompt", 2, 2000),
    ]);
  }
  if (interaction.type === 5 && customId === "bike:prompt-save") {
    const prompt = field(interaction.data, "prompt");
    if (!prompt || prompt.length > 2000) return message("Wpisz treść (do 2000 znaków).");
    return defer(async () => {
      await store.saveCorrection({
        id: interaction.id,
        type: "prompt",
        prompt,
        submittedBy: interaction.member.user.id,
        submittedByName: String(interaction.member.nick || interaction.member.user.global_name || interaction.member.user.username || "").slice(0, 80) || null,
        submittedAt: new Date().toISOString(),
      });
      return { content: "💡 Zapisane. Claude przeczyta to przy następnej pracy nad skanerem (razem z uwagami do ocen)." };
    });
  }
  const correction = /^bike:(correct|save):([\da-f-]{36})$/i.exec(customId);
  if (interaction.type === 3 && correction?.[1] === "correct") {
    return modal("bike:save:" + correction[2], "Popraw ocenę", [
      textInput("Co jest błędne i dlaczego?", "reason", 2, 1000),
      textInput("Jaka powinna być ocena?", "expected", 1, 120, false),
      textInput("Za ile byś go sprzedał w Polsce? (zł)", "sale", 1, 20, false), // v6.67: liczba, na której da się sprawdzać modele i bazę cen
    ]);
  }

  const download = /^bike:download:(\d{1,9})$/.exec(customId);
  if (interaction.type === 3 && download) {
    if (!canManage(interaction)) {
      return message("Dane może pobrać osoba z uprawnieniem Zarządzanie serwerem.");
    }
    return defer(async () => {
      const offset = Number(download[1]);
      const page = await store.correctionPage(offset);
      if (!page.entries.length) return { content: offset ? "To już wszystkie uwagi." : "Nie ma jeszcze zapisanych uwag." };
      return {
        content: "Zapisane uwagi i prompty: " + (offset + 1) + "–" + (offset + page.entries.length) + ".",
        components: page.next === null ? [] : [buttonRow(downloadButton(page.next))],
        file: { name: "bikefinder69-uwagi-" + (offset + 1) + ".json", text: JSON.stringify(page.entries, null, 2) },
      };
    });
  }

  if (interaction.type === 5 && correction?.[1] === "save") {
    const reason = field(interaction.data, "reason");
    const expected = field(interaction.data, "expected");
    if (!reason || reason.length > 1000 || expected.length > 120) {
      return message("Wpisz uzasadnienie o długości do 1000 znaków.");
    }
    return defer(async () => {
      const evaluation = await store.evaluation(correction[2]);
      if (!evaluation) return { content: "Nie znalazłem zapisanej oceny tego ogłoszenia." };
      const corr = {
        id: interaction.id,
        evaluation,
        reason,
        expected: expected || null,
        ...(parsePln(field(interaction.data, "sale")) ? { salePln: parsePln(field(interaction.data, "sale")) } : {}),
        submittedBy: interaction.member.user.id,
        submittedByName: String(interaction.member.nick || interaction.member.user.global_name || interaction.member.user.username || "").slice(0, 80) || null,
        submittedAt: new Date().toISOString(),
      };
      const added = await store.saveCorrection(corr);
      if (added && onCorrection) onCorrection(corr); // v6.46: w tle — pełny opis i zdjęcia ogłoszenia
      return { content: "Zapisałem Twoją uwagę do oceny roweru (razem z opisem i zdjęciami ogłoszenia)." };
    });
  }

  if (interaction.type === 5 && customId === "bike:lookup") {
    const listing = listingUrl(field(interaction.data, "url"));
    if (!listing) return message("Wklej adres konkretnego ogłoszenia z kleinanzeigen.de.");
    return defer(async () => {
      const saved = await store.latest(listing.id);
      if (saved) return evaluationMessage(saved);
      const accepted = await queueCheck(listing);
      if (accepted === "existing") return { content: "Ten rower już czeka na sprawdzenie. Gotową ocenę znajdziesz po ponownym wklejeniu linku." };
      if (accepted === "busy") return { content: "Kolejka sprawdzania jest pełna. Spróbuj za kilka minut." };
      if (accepted === "rate") return { content: "Odczekaj chwilę przed zleceniem kolejnego sprawdzenia." };
      return { content: "Rower trafił do kolejki na skanerze. Wynik pojawi się w tej wiadomości, gdy skaner zakończy ocenę. Karta skanera musi być uruchomiona." };
    });
  }

  return message("Ta akcja już nie jest dostępna. Otwórz aktualny panel.");
}
