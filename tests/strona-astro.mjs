// Strona ogłoszenia Kleinanzeigen w nowym układzie (Astro) — znaczniki i budowa danych jak na żywo 24.12.2026, treść wymyślona.
// Dane ogłoszenia są w atrybucie props „wysp”, wartości zapisane jako [typ, wartość]; polecane oferty mają własne zdjęcia i własne „paused”.
const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const txt = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const wrap = (v) => Array.isArray(v) ? [1, v.map(wrap)] : v && typeof v === "object" ? [0, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrap(x)]))] : [0, v];
export const astroPhoto = (n, set = "ab") => `https://img.kleinanzeigen.de/api/v1/prod-ads/images/${set}/${String(n).padStart(8, "0")}-1234-1234-1234-123456789abc`;
const urls = (u) => ({ thumbnailUrl: `${u}?rule=$_2.AUTO`, teaserUrl: `${u}?rule=$_35.AUTO`, largeUrl: `${u}?rule=$_59.AUTO`, xxLargeUrl: `${u}?rule=$_57.AUTO`, title: "", tags: [] });

export function astroPage({ title = "Testrad", desc = "Gepflegt", price = 900, photos = 3, deleted = false, paused = false, seller = null, loc = "97877 Testowo", brokenData = false, priceTag = true } = {}) {
  const own = Array.from({ length: photos }, (_, i) => astroPhoto(i + 1)), other = [1, 2].map(i => astroPhoto(i, "cd"));
  const data = {
    store: { storeAd: false, title: null }, visibleComponents: { displayMap: false }, tags: [], userDetails: { userId: seller, contactName: "Jan" },
    similarAds: [{ id: "3000009999", title: "Anderes \"Rad\" & mehr", images: other.map(urls), paused: true, price: "450 €" }],
    title, description: desc.replace(/&/g, "&amp;").replace(/\n/g, "<br />"), price: price ? { amount: price, type: "NEGOTIABLE" } : null,
    imageDetails: { imageList: own.map(urls), numberOfPictures: own.length },
    adStatus: { mobileAd: false, viewable: true, paused, pendingAd: false, expiredAd: false, deletedOrExpiredAd: deleted, preview: false },
  };
  const props = brokenData ? attr('{"data":[0,{"imageDetails":') : attr(JSON.stringify({ data: wrap(data) }));
  const island = (name, inner = "") => `<astro-island uid="Z1" prefix="r1" component-url="/_astro/${name}.CEg-J.js" component-export="default" renderer-url="/_astro/client.D1.js" props="${props}" ssr client="load" opts="{&quot;name&quot;:&quot;${name}&quot;}" await-children>${inner}</astro-island>`;
  // w HTML-u tylko dwa pierwsze zdjęcia (reszta dochodzi przy przewijaniu) — pełna lista jest w danych
  const gallery = own.slice(0, 2).map((u, i) => `<img ${i ? "" : 'id="viewad-image" '}class="object-contain" src="${u}?rule=$_59.AUTO">`).join("");
  return `<!DOCTYPE html><html lang="de"><head><title>${txt(title)}</title></head><body><div class="flex-1 space-y-medium">
${own.length ? island("GalleryInBody", `<div class="relative mb-medium"><div class="absolute left-0 top-0 flex">${gallery}</div></div>`) : ""}
<h1 id="viewad-title" class="mb-xsmall text-title2" itemprop="name" data-soldlabel="Verkauft">${txt(title)}</h1>
<div>${price && priceTag ? `<h2 class="text-title2 text-interactive" id="viewad-price">${price.toLocaleString("de-DE")} € VB</h2>` : ""}<span id="viewad-locality" itemprop="addressLocality">${txt(loc)}</span></div>
<div id="viewad-description-text" class="break-words" itemprop="description">${txt(desc).replace(/\n/g, "<br>")}</div>
<div id="viewad-contact">${seller ? `<a href="/s-bestandsliste.html?userId=${seller}">Jan</a>` : ""}</div>${island("Tags")}
<article class="flex justify-between p-medium"><div class="relative z-raised basis-[200px]"><a href="/s-anzeige/anderes-rad/3000009999-217-1"><img src="${other[0]}?rule=$_35.AUTO"></a></div></article>
</div></body></html>`;
}
