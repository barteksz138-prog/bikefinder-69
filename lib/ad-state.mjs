// v6.61: czy ogłoszenie z alertu jeszcze wisi. Strona idzie przez ten sam handler co karta skanera (api/scrape.js: kontrola domeny,
// wspólna przerwa po HTTP 402), a tu tylko odczytujemy stan.
// Sprawdzone na żywo 21 i 23.12.2026: skasowane ogłoszenie dalej oddaje pełną stronę (HTTP 200) z showDeletedVeil: true,
// a zarezerwowane / wstrzymane ma showPausedVeil: true. Innych znaczników „Veil” na stronie nie ma.
// v6.80: na nowej stronie ogłoszenia (Astro) tych znaczników nie ma — stan jest w danych: adStatus.deletedOrExpiredAd i adStatus.paused (24.12.2026).
import { astroAd, parseListingPage } from "./listing-snapshot.mjs";

const DELETED_RE = /\bshowDeletedVeil["']?\s*:\s*true\b/;
const PAUSED_RE = /\bshowPausedVeil["']?\s*:\s*true\b/;
const BLOCK_RE = /captcha|\brobots?\b|kein(?:e)?\s+roboter|zugriff verweigert|access denied/i;

export function readAdState({ status, text = "" } = {}) {
  if (status === 404 || status === 410) return { state: "gone" };
  if (status === 402 || status === 403 || status === 429) return { state: "blocked", status };
  if (status !== 200) return { state: "unknown", status };
  const astro = astroAd(text);
  if (DELETED_RE.test(text) || astro?.deleted) return { state: "gone" };
  if (!/id="viewad-(?:main|title|description-text)"/.test(text)) {
    // skasowane do końca: Kleinanzeigen pokazuje stronę kategorii z innymi ofertami (adres kanoniczny nie prowadzi do /s-anzeige/)
    const link = /<link\b[^>]*rel=["']canonical["'][^>]*>/i.exec(text)?.[0] || "";
    const canon = /href=["']([^"']+)["']/i.exec(link)?.[1] || "";
    if (canon && !/\/s-anzeige\//.test(canon) && /\/s-anzeige\//.test(text)) return { state: "gone" };
    return BLOCK_RE.test(text.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")) ? { state: "blocked", status } : { state: "unknown", status };
  }
  const price = parseListingPage(text).price;
  return { state: PAUSED_RE.test(text) || astro?.paused ? "paused" : "live", price: Number.isFinite(price) && price > 0 ? price : null };
}
