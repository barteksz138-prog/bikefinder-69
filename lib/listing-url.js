export function listingUrl(input) {
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || !["www.kleinanzeigen.de", "kleinanzeigen.de"].includes(url.hostname)
      || url.username || url.password || url.port) return null;
  const match = /^\/s-anzeige\/[^/]+\/(\d{6,15})-\d+(?:-\d+)?\/?$/.exec(url.pathname);
  const short = /^\/s-anzeige\/(\d{6,15})\/?$/.exec(url.pathname);
  if (!match && !short) return null;

  return {
    id: (match ?? short)[1],
    url: "https://www.kleinanzeigen.de" + url.pathname.replace(/\/$/, ""),
  };
}
