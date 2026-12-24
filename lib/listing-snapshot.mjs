// v6.46 (prośba właściciela): przy uwadze „Popraw ocenę” zapisujemy pełny opis ogłoszenia i zdjęcia — ogłoszenie
// znika z Kleinanzeigen po sprzedaży, a bez tego z uwagi zostaje tylko link. Zdjęcia: data/uwagi-zdjecia/<id uwagi>/N.jpg.
import fs from "node:fs";
import path from "node:path";

const MAX_PHOTOS = 10;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept-Language": "de-DE,de;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};
const decode = (s) => String(s || "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// v6.80: nowa strona ogłoszenia (Astro, na żywo 24.12.2026) — dane ogłoszenia są w JSON-ie w atrybucie props „wyspy” z galerią,
// a wartości zapisane jako [typ, wartość] (0 = zwykła, 1 = lista). Zwraca null na starej stronie.
export function astroAd(html) {
  const raw = /<astro-island\b[^>]*?\sprops="([^"]*?&quot;imageDetails&quot;[^"]*)"/i.exec(html)?.[1];
  if (!raw) return null;
  const open = (v) => !Array.isArray(v) ? v : v[0] === 1 && Array.isArray(v[1]) ? v[1].map(open) : v[0] === 0 && v[1] && typeof v[1] === "object" && !Array.isArray(v[1])
    ? Object.fromEntries(Object.entries(v[1]).map(([k, x]) => [k, open(x)])) : v[1];
  try {
    const d = open(JSON.parse(raw.replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")).data);
    return {
      title: d.title ? decode(d.title) : null, desc: d.description ? decode(d.description) : null, price: Number(d.price?.amount) > 0 ? Math.round(Number(d.price.amount)) : null,
      images: (d.imageDetails?.imageList || []).map(x => Object.values(x || {}).map(u => /^https:\/\/img\.kleinanzeigen\.de\/api\/v1\/prod-ads\/images\/[0-9a-f]{2}\/[0-9a-f-]{36}/i.exec(String(u))?.[0]).find(Boolean)).filter(Boolean),
      deleted: d.adStatus?.deletedOrExpiredAd === true, paused: d.adStatus?.paused === true,
    };
  } catch { return null; }
}

export function parseListingPage(html) {
  const pick = (re) => { const m = re.exec(html); return m ? decode(m[1]) : null; };
  const title = pick(/<h1[^>]*id="viewad-title"[^>]*>([\s\S]*?)<\/h1>/i);
  const astro = astroAd(html);
  const desc = pick(/<p[^>]*id="viewad-description-text"[^>]*>([\s\S]*?)<\/p>/i) || astro?.desc || null;
  const priceTxt = pick(/<h2[^>]*id="viewad-price"[^>]*>([\s\S]*?)<\/h2>/i) || pick(/<meta[^>]*itemprop="price"[^>]*content="([^"]+)"/i);
  const price = priceTxt ? Number((priceTxt.match(/[\d.]+/) || [""])[0].replace(/\./g, "")) || null : null;
  // galeria TEGO ogłoszenia: atrybuty data-imgsrc (sprawdzone 18.12.2026 — te same 9 zdjęć co .galleryimage-element;
  // wszystkich adresów zdjęć na stronie jest więcej — polecane oferty)
  const images = [...new Set([...html.matchAll(/data-imgsrc="(https:\/\/img\.kleinanzeigen\.de\/api\/v1\/prod-ads\/images\/[0-9a-f]{2}\/[0-9a-f-]{36})/gi)].map(m => m[1]))];
  return { title: title || astro?.title || null, desc, price: price || astro?.price || null, priceText: priceTxt, images: images.length ? images : astro?.images || [] };
}

export async function snapshotListing({ url, dir, fetchImpl = (...a) => fetch(...a), maxPhotos = MAX_PHOTOS }) {
  const r = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (!r.ok) return { fetchedAt: new Date().toISOString(), error: `Kleinanzeigen HTTP ${r.status}` };
  const page = parseListingPage(await r.text());
  const photos = [];
  if (page.images.length) fs.mkdirSync(dir, { recursive: true });
  for (const [i, img] of page.images.slice(0, maxPhotos).entries()) {
    try {
      const ir = await fetchImpl(img + "?rule=$_57.JPG", { headers: { "User-Agent": HEADERS["User-Agent"] }, signal: AbortSignal.timeout(20000) });
      if (!ir.ok) continue;
      const buf = Buffer.from(await ir.arrayBuffer());
      if (buf.length < 500 || buf.length > 8 * 1024 * 1024) continue;
      const name = `${String(i + 1).padStart(2, "0")}.jpg`;
      fs.writeFileSync(path.join(dir, name), buf);
      photos.push(name);
    } catch {}
  }
  return {
    fetchedAt: new Date().toISOString(),
    title: page.title, price: page.price, priceText: page.priceText,
    desc: page.desc ? page.desc.slice(0, 6000) : null,
    imageUrls: page.images.slice(0, maxPhotos), photos, photosDir: photos.length ? path.basename(dir) : null,
  };
}
