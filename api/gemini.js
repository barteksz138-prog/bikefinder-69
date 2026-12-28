// ── ZDJĘCIA Z OGŁOSZENIA (analiza zdjęć) ─────────────────────────────────────────────────
// Frontend przysyła same adresy zdjęć (imageUrls) — serwer pobiera je z img.kleinanzeigen.de
// i dokleja do zapytania jako inlineData (base64). Dzięki temu przeglądarka nie przesyła zdjęć,
// a proxy nie da się użyć do pobierania czegokolwiek innego: tylko adresy zdjęć ogłoszeń Kleinanzeigen,
// najwyżej 6 zdjęć po maks. 5 MB, z limitem czasu. Zdjęcie, którego nie da się pobrać, jest pomijane.
const IMG_URL_RE = /^https:\/\/img\.kleinanzeigen\.de\/api\/v1\/prod-ads\/images\/[0-9a-f]{2}\/[0-9a-f-]{36}\?rule=\$_\d{1,3}\.(JPG|AUTO)$/i;
const MAX_IMAGES = 20;
// v6.31: CheapDev przyjmuje najwyżej 8 zdjęć w zapytaniu — bierzemy 7 pierwszych i ostatnie
const CHEAPDEV_MAX_IMAGES = 8;           // 4 przy zwykłej analizie; "niepewne" i weryfikacja okazji — wszystkie zdjęcia (do 20)
const IMAGE_CONCURRENCY = 4;     // pobieramy po 4 naraz, nie wszystkie jednocześnie — łagodniej dla serwera zdjęć Kleinanzeigen
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 10000;
// v6.90: 27.12.2026 z 9 zdjęć dirta pobrało się jedno, klamka hamulca. AI przyjęła seryjnego Pike'a DJ, a na goleniach była REBA. Zdjęcie, które nie przyszło
// za pierwszym razem, pobieramy jeszcze raz w mniejszym rozmiarze ($_59, 720×960, ok. 3× lżejsze) i z dłuższym limitem
const IMAGE_RETRY_TIMEOUT_MS = 20000, IMAGE_RETRY_WINDOW_MS = 45 * 1000, IMAGE_FAILED_MS = 60 * 1000; // okno: przy 20 zdjęciach i słabym internecie drugie próby nie zjedzą całego czasu na odpowiedź AI
const MAX_TOTAL_BASE64 = 16 * 1024 * 1024; // Google przyjmuje do ok. 20 MB w jednym zapytaniu
const ALLOWED_IMAGE_TYPES = { "image/jpeg": "image/jpeg", "image/jpg": "image/jpeg", "image/png": "image/png", "image/webp": "image/webp" };

// v6.3: krótki cache pobranych zdjęć w pamięci instancji (np. pierwsza analiza z 4 zdjęciami, potem weryfikacja z 8 —
// te same 4 nie są pobierane drugi raz) + łączenie równoczesnych pobrań tego samego adresu. W serverless pamięć jednej
// instancji nie jest gwarantowana między wywołaniami — to tylko oszczędność pobrań, nie źródło danych. Rozdzielczość bez zmian.
const IMAGE_CACHE_TTL_MS = 10 * 60 * 1000;
const IMAGE_CACHE_MAX_BYTES = 48 * 1024 * 1024; // base64
const imageCache = new Map();   // url → { part, at, size } (kolejność wstawienia = od najstarszego)
const imageInflight = new Map(); // url → Promise<part|null>
const imageFailed = new Map();   // url → kiedy się nie udało (przez minutę nie próbujemy znowu, żeby pytanie do AI nie czekało na to samo drugi raz)
export const __imageCacheStats = { fetches: 0, hits: 0 };
export const __clearImageCache = () => { imageCache.clear(); imageInflight.clear(); imageFailed.clear(); __imageCacheStats.fetches = 0; __imageCacheStats.hits = 0; };
const cacheImage = (url, part) => {
  const size = part.inlineData.data.length;
  if (size > IMAGE_CACHE_MAX_BYTES / 4) return;
  imageCache.delete(url);
  imageCache.set(url, { part, at: Date.now(), size });
  let total = 0;
  for (const e of imageCache.values()) total += e.size;
  for (const [k, e] of imageCache) { if (total <= IMAGE_CACHE_MAX_BYTES) break; imageCache.delete(k); total -= e.size; }
};
const fetchImagePart = async (url, again = false, retry = true) => {
  if (typeof url !== "string" || !IMG_URL_RE.test(url)) return null;
  const hit = imageCache.get(url);
  if (hit && Date.now() - hit.at < IMAGE_CACHE_TTL_MS) { __imageCacheStats.hits++; return hit.part; }
  if (hit) imageCache.delete(url);
  if (imageInflight.has(url)) { __imageCacheStats.hits++; return imageInflight.get(url); }
  if (!again && Date.now() - (imageFailed.get(url) || 0) < IMAGE_FAILED_MS) return null;
  const p = fetchImagePartNow(url, retry).then(part => {
    if (part) { cacheImage(url, part); imageFailed.delete(url); }
    else { imageFailed.set(url, Date.now()); if (imageFailed.size > 500) imageFailed.delete(imageFailed.keys().next().value); }
    return part;
  }).finally(() => imageInflight.delete(url));
  imageInflight.set(url, p);
  return p;
};
const fetchImagePartNow = async (url, retry) => (await downloadImage(url, IMAGE_TIMEOUT_MS)) || (retry ? downloadImage(url.replace(/\$_57\.JPG$/i, () => "$_59.JPG"), IMAGE_RETRY_TIMEOUT_MS) : null);
const downloadImage = async (url, timeoutMs) => {
  __imageCacheStats.fetches++;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "image/jpeg,image/png,image/webp;q=0.9",
      },
      signal: ctrl.signal,
    });
    if (!resp.ok) return null;
    const mimeType = ALLOWED_IMAGE_TYPES[(resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase()];
    if (!mimeType) return null;
    const declared = Number(resp.headers.get("content-length") || 0);
    if (declared > MAX_IMAGE_BYTES) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) return null;
    return { inlineData: { mimeType, data: buf.toString("base64") } };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

// Zdjęcia idą PRZED tekstem w ostatniej wiadomości (zalecenie Google dla zapytań z obrazami).
// maxPerImage — limit pojedynczego zdjęcia u danego dostawcy (Claude: 5 MB po zakodowaniu)
const loadImages = async (imageUrls, maxCount, again = false) => {
  let urls = [...new Set(imageUrls)].filter(u => typeof u === "string" && IMG_URL_RE.test(u)).slice(0, MAX_IMAGES);
  // limit liczby zdjęć u pośrednika: pierwsze (maxCount − 1) + ostatnie (ostatnie zdjęcie bywa tabliczką / detalem)
  if (urls.length > maxCount) urls = [...urls.slice(0, maxCount - 1), urls[urls.length - 1]];
  const fetched = [], t0 = Date.now();
  for (let i = 0; i < urls.length; i += IMAGE_CONCURRENCY) {
    const retry = Date.now() - t0 < IMAGE_RETRY_WINDOW_MS;
    fetched.push(...await Promise.all(urls.slice(i, i + IMAGE_CONCURRENCY).map(u => fetchImagePart(u, again, retry))));
  }
  return fetched;
};
const attachImages = async (messages, imageUrls, maxPerImage = Infinity, maxCount = MAX_IMAGES) => {
  if (!Array.isArray(imageUrls) || imageUrls.length === 0 || !Array.isArray(messages) || messages.length === 0) {
    return { contents: messages, attached: 0, wanted: 0 };
  }
  // Google przyjmuje do ok. 20 MB danych w jednym zapytaniu — trzymamy zdjęcia łącznie poniżej 16 MB (base64)
  let total = 0;
  const fetched = await loadImages(imageUrls, maxCount);
  // Najpierw limit pojedynczego zdjęcia, potem łączny — licznik rośnie TYLKO o zdjęcia faktycznie dołączone,
  // więc pominięte duże zdjęcie nie blokuje późniejszych małych.
  const parts = [];
  for (const p of fetched) {
    if (!p) continue;
    const len = p.inlineData.data.length;
    if (len > maxPerImage || total + len > MAX_TOTAL_BASE64) continue;
    total += len;
    parts.push(p);
  }
  if (parts.length === 0) return { contents: messages, attached: 0, wanted: fetched.length };
  // Zdjęcia wstawiamy ZA stałą częścią promptu (baza cen + reguły, oznaczona cacheControl), a PRZED danymi
  // ogłoszenia. Inaczej różne zdjęcia na początku zapytania psułyby wspólny początek promptu i cache
  // (Claude dopasowuje cały prefiks razem ze zdjęciami; automatyczny cache Gemini działa tak samo).
  const last = messages[messages.length - 1] || {};
  const lastParts = Array.isArray(last.parts) ? last.parts : [];
  let at = -1;
  lastParts.forEach((p, i) => { if (p?.cacheControl) at = i; });
  const merged = [...lastParts.slice(0, at + 1), ...parts, ...lastParts.slice(at + 1)];
  return {
    contents: [...messages.slice(0, -1), { ...last, parts: merged }],
    attached: parts.length,
    wanted: fetched.length, // tyle zdjęć wybraliśmy dla tego dostawcy
  };
};

// ── CLAUDE (Anthropic) ───────────────────────────────────────────────────────────────────
// Frontend wysyła zapytania w formacie Gemini (contents/parts, generationConfig), a proxy
// tłumaczy je na Messages API Anthropic i odpowiedź z powrotem na format Gemini (candidates,
// finishReason, usageMetadata). Dzięki temu reszta aplikacji (parsowanie JSON, ponawianie,
// licznik kosztów) działa bez zmian dla obu dostawców.
// Haiku 5.5: myślenie sterowane przez output_config.effort ("low"/"medium"/"high", od v6.57 także "xhigh"); budget_tokens
// i temperature są odrzucane przez API, więc ich nie wysyłamy.
const CLAUDE_MAX_IMAGE_BASE64 = 5 * 1024 * 1024; // limit Anthropic: 5 MB na zdjęcie (po zakodowaniu)
const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh"];
// v6.20: pośrednik Freemodel (claude-n-codex.com) — ten sam format Messages API co Anthropic, inny adres i klucz.
// v6.24: pośrednik ApiDuck (apiduck.servepics.com) — też format Anthropic (instrukcja ApiDuck: ANTHROPIC_BASE_URL
// + ANTHROPIC_AUTH_TOKEN, czyli klucz jako "Authorization: Bearer"; sprawdzone na stronie 25.11.2026).
// Adresy są na stałe w kodzie (tylko te dodatkowe hosty), żeby publiczny /api/gemini nie przekazywał zapytań dokądkolwiek.
const CLAUDE_ENDPOINTS = {
  anthropic: "https://api.anthropic.com/v1/messages",
  freemodel: "https://claude-n-codex.com:8443/v1/messages",
  apiduck: "https://apiduck.servepics.com/v1/messages",
  // v6.29: CheapDev (cheapdev.ru) — format Anthropic (ich instalator: ANTHROPIC_BASE_URL=https://cheapdev.ru, ANTHROPIC_AUTH_TOKEN → Bearer)
  cheapdev: "https://cheapdev.ru/v1/messages",
};
const RELAY_LABELS = { anthropic: "Claude", freemodel: "Freemodel", apiduck: "ApiDuck", cheapdev: "CheapDev" };
// Pośrednicy z kluczem jako Bearer (ApiDuck); x-api-key wysyłamy zawsze — Anthropic i Freemodel czytają tylko ten nagłówek
const BEARER_RELAYS = new Set(["apiduck", "cheapdev"]);
// Komunikat błędu niezależnie od kształtu odpowiedzi pośrednika ({error:{message}}, {error:"..."}, {message})
const errorText = (data) => {
  const e = data?.error;
  return (e && typeof e === "object" ? e.message : typeof e === "string" ? e : "") || (typeof data?.message === "string" ? data.message : "") || "nieznany błąd";
};

// Poziom myślenia: jawny claudeEffort z frontendu albo przybliżenie z "gałek" Gemini.
const claudeEffortFrom = (cfg) => {
  if (CLAUDE_EFFORTS.includes(cfg?.claudeEffort)) return cfg.claudeEffort;
  if (["minimal", "low"].includes(cfg?.thinkingLevel)) return "low";
  if (cfg?.thinkingLevel === "high") return "high";
  if (cfg?.thinkingLevel === "medium") return "medium";
  const b = cfg?.thinkingBudget;
  if (b === -1) return "medium";
  if (typeof b === "number") return b >= 8192 ? "high" : b >= 2048 ? "medium" : "low";
  return "medium"; // domyślny poziom Haiku 5.5 (np. czat)
};

// Części w formacie Gemini → bloki treści Anthropic. Część z cacheControl (statyczna baza cen +
// reguły) dostaje znacznik cache na 1 h — zapis kosztuje 2× stawkę wejścia, ale każdy odczyt tylko
// 10% stawki, a przy analizach rozłożonych w ciągu dnia 5-minutowy cache ciągle by wygasał.
const toClaudeContent = (parts) => (Array.isArray(parts) ? parts : []).map(p => {
  if (p?.inlineData?.data) {
    return { type: "image", source: { type: "base64", media_type: p.inlineData.mimeType, data: p.inlineData.data } };
  }
  const block = { type: "text", text: String(p?.text ?? "") };
  if (p?.cacheControl) block.cache_control = { type: "ephemeral", ttl: "1h" };
  return block;
}).filter(b => b.type !== "text" || b.text.length > 0);

const callClaude = async ({ model, apiKey, contents, generationConfig, relay = "anthropic" }) => {
  const messages = contents.map(m => ({
    role: m.role === "model" || m.role === "assistant" ? "assistant" : "user",
    content: toClaudeContent(m.parts),
  })).filter(m => m.content.length > 0);
  // v6.57: "xhigh" (extra high) tylko przez klucz Anthropic — pośrednicy dostają najwyżej "high"
  const wanted = claudeEffortFrom(generationConfig);
  const effort = wanted === "xhigh" && relay !== "anthropic" ? "high" : wanted;
  const minTokens = effort === "xhigh" ? 64000 : effort === "high" ? 32000 : effort === "medium" ? 16000 : 8000; // myślenie liczy się do max_tokens
  const label = RELAY_LABELS[relay] || RELAY_LABELS.anthropic;
  const resp = await fetch(CLAUDE_ENDPOINTS[relay] || CLAUDE_ENDPOINTS.anthropic, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      ...(BEARER_RELAYS.has(relay) ? { "Authorization": `Bearer ${apiKey}` } : {}),
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: Math.min(64000, Math.max(minTokens, Number(generationConfig?.maxOutputTokens) || 0)),
      thinking: { type: "adaptive" },
      output_config: { effort },
      messages,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.type === "error") {
    // Komunikat z kodem HTTP — frontend rozpoznaje po nim limity (429) i przeciążenie (529)
    const retryAfter = resp.headers.get("retry-after");
    const msg = `${label} HTTP ${resp.status} ${data?.error?.type || ""}: ${errorText(data)}`
      + (retryAfter ? ` (retry in ${retryAfter}s)` : "");
    return { status: resp.ok ? 500 : resp.status, body: { error: { message: msg, code: resp.status } } };
  }
  // v6.24: pośrednik, który zwróci 200 bez treści (np. stronę błędu), traktujemy jak błąd — frontend przejdzie wtedy do zapasu
  if (relay !== "anthropic" && !Array.isArray(data?.content)) {
    return { status: 502, body: { error: { message: `${label} HTTP ${resp.status}: odpowiedź bez treści`, code: 502 } } };
  }
  const text = (data.content || []).filter(b => b?.type === "text").map(b => b.text).join("");
  const finishReason = data.stop_reason === "max_tokens" ? "MAX_TOKENS"
    : data.stop_reason === "refusal" ? "SAFETY" : "STOP";
  const u = data.usage || {};
  const cacheRead = u.cache_read_input_tokens || 0;
  const cacheWrite = u.cache_creation_input_tokens || 0;
  return {
    status: 200,
    body: {
      candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason }],
      // Ten sam kształt co usageMetadata Gemini (promptTokenCount obejmuje tokeny z cache),
      // plus cacheWriteTokenCount — zapis do cache Claude jest płatny osobno.
      usageMetadata: {
        promptTokenCount: (u.input_tokens || 0) + cacheRead + cacheWrite,
        cachedContentTokenCount: cacheRead,
        cacheWriteTokenCount: cacheWrite,
        candidatesTokenCount: u.output_tokens || 0, // u Claude obejmuje też tokeny myślenia
        thoughtsTokenCount: 0,
      },
      modelVersion: data.model || model,
    },
  };
};

// ── GPT przez Freemodel (v6.21) ──────────────────────────────────────────────────────────
// Freemodel przyjmuje modele GPT tylko w formacie OpenAI (/v1/chat/completions; /v1/messages zwraca 400 —
// test 17.11.2026). Frontend wysyła jak zawsze format Gemini; tu tłumaczymy go na OpenAI, a odpowiedź
// z powrotem na format Gemini (candidates, finishReason, usageMetadata) — jak przy Claude.
// Zdjęcia idą jako data URL (base64) w kolejności z attachImages: za stałą częścią promptu, przed ogłoszeniem.
// v6.24: ApiDuck ma ten sam format OpenAI (apiduck.servepics.com/v1, klucz jako Bearer) — wspólna funkcja dla obu pośredników.
// Przez ApiDuck idą GPT i DeepSeek (DeepSeek V4.1 Flash zastępuje w ApiDuck model analizy — decyzja właściciela 25.11.2026).
const OPENAI_RELAYS = {
  "freemodel-gpt":   { url: "https://claude-n-codex.com:8443/v1/chat/completions", label: "Freemodel", models: /^gpt-[a-z0-9.\-]+$/i },
  "apiduck-openai":  { url: "https://apiduck.servepics.com/v1/chat/completions",    label: "ApiDuck",   models: /^(gpt|deepseek)-[a-z0-9.\-]+$/i },
  // v6.29: CheapDev — format OpenAI pod https://cheapdev.ru/v1 (klucz cd-… jako Bearer), GPT i DeepSeek; v6.60: także Qwen (nazwy „qwen3.8-max”)
  "cheapdev-openai": { url: "https://cheapdev.ru/v1/chat/completions",               label: "CheapDev",  models: /^(?:(?:gpt|deepseek|claude|gemini|grok|glm|kimi|minimax|mimo|hy4|nemotron)-|qwen\d)[a-z0-9.\-]+$/i }, // v6.81: cały katalog modeli tekstowych (próby rozpoznawania zdjęć)
};
const GPT_EFFORTS = ["low", "medium", "high"];
// DeepSeek (dokumentacja API, 11.2026): reasoning_effort przyjmuje tylko "low" / "high" / "max" (domyślnie high),
// limit odpowiedzi to max_tokens (nie max_completion_tokens). "medium" z planu analizy → "high" (domyślny poziom DeepSeek).
const isDeepseekModel = (m) => /^deepseek-/i.test(m || "");
const DEEPSEEK_EFFORT = { low: "low", medium: "high", high: "high" };
// v6.60: Qwen przez CheapDev — tak jak w teście 22.12.2026 (18 z 18 poprawnych JSON-ów): reasoning_effort jak GPT, limit w max_tokens,
// bez response_format (trybu JSON przy włączonym myśleniu nie sprawdzaliśmy); format odpowiedzi wymusza samo polecenie.
const isQwenModel = (m) => /^qwen\d/i.test(m || "");
const toOpenAiContent = (parts) => (Array.isArray(parts) ? parts : []).map(p => {
  if (p?.inlineData?.data) return { type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } };
  return { type: "text", text: String(p?.text ?? "") };
}).filter(b => b.type !== "text" || b.text.length > 0);

const callOpenAiRelay = async ({ relay, model, apiKey, contents, generationConfig }) => {
  const { url, label } = OPENAI_RELAYS[relay] || OPENAI_RELAYS["freemodel-gpt"];
  const messages = contents.map(m => ({
    role: m.role === "model" || m.role === "assistant" ? "assistant" : "user",
    content: toOpenAiContent(m.parts),
  })).filter(m => m.content.length > 0);
  const claudeLevel = claudeEffortFrom(generationConfig);
  const effort = GPT_EFFORTS.includes(generationConfig?.reasoningEffort) ? generationConfig.reasoningEffort : claudeLevel === "xhigh" ? "high" : claudeLevel;
  const minTokens = effort === "high" ? 32000 : effort === "medium" ? 16000 : 8000; // rozumowanie liczy się do limitu
  const maxTokens = Math.min(64000, Math.max(minTokens, Number(generationConfig?.maxOutputTokens) || 0));
  const deepseek = isDeepseekModel(model), qwen = isQwenModel(model) || !/^(?:gpt|deepseek)-/i.test(model); // v6.81: reszta katalogu CheapDev jak Qwen (max_tokens, bez trybu JSON)
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages,
      reasoning_effort: deepseek ? DEEPSEEK_EFFORT[effort] || "high" : effort,
      ...(deepseek || qwen ? { max_tokens: maxTokens } : { max_completion_tokens: maxTokens }),
      ...(generationConfig?.responseMimeType === "application/json" && !qwen ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.error) {
    const retryAfter = resp.headers.get("retry-after");
    const e = data?.error && typeof data.error === "object" ? data.error : {};
    const msg = `${label} HTTP ${resp.status} ${e.type || e.code || ""}: ${errorText(data)}`
      + (retryAfter ? ` (retry in ${retryAfter}s)` : "");
    return { status: resp.ok ? 500 : resp.status, body: { error: { message: msg, code: resp.status } } };
  }
  // v6.24: 200 bez odpowiedzi modelu → błąd (frontend przejdzie do zapasu), zamiast pustego tekstu
  if (!Array.isArray(data?.choices) || data.choices.length === 0) {
    return { status: 502, body: { error: { message: `${label} HTTP ${resp.status}: odpowiedź bez treści`, code: 502 } } };
  }
  const choice = data.choices[0] || {};
  const rawText = typeof choice.message?.content === "string" ? choice.message.content
    : Array.isArray(choice.message?.content) ? choice.message.content.map(c => c?.text || "").join("") : "";
  const text = qwen ? rawText.replace(/<think>[\s\S]*?<\/think>/g, "").trim() : rawText; // v6.60: gdyby pośrednik wkleił myślenie Qwena do odpowiedzi
  const finishReason = choice.finish_reason === "length" ? "MAX_TOKENS" : choice.finish_reason === "content_filter" ? "SAFETY" : "STOP";
  const u = data.usage || {};
  const d = u.prompt_tokens_details || {};
  return {
    status: 200,
    body: {
      candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason }],
      // prompt_tokens obejmuje już odczyt i zapis do cache (rozliczenie Freemodel: wejście = prompt − cache)
      usageMetadata: {
        promptTokenCount: u.prompt_tokens || 0,
        // DeepSeek podaje odczyt z cache jako prompt_cache_hit_tokens (gdyby ApiDuck przekazał to bez zmian)
        cachedContentTokenCount: d.cached_tokens || u.prompt_cache_hit_tokens || 0,
        cacheWriteTokenCount: d.cache_write_tokens || 0,
        candidatesTokenCount: u.completion_tokens || 0, // obejmuje tokeny rozumowania
        thoughtsTokenCount: 0,
      },
      modelVersion: data.model || model,
    },
  };
};

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();

  let body;
  try { body = req.body; } catch { return res.status(400).json({ error: "Niepoprawny JSON" }); }

  const { provider, model, apiKey, messages, generationConfig, imageUrls, relay } = body || {};
  // v6.90: samo pobranie zdjęć do pamięci, PRZED pytaniem do AI. Karta skanera wie wtedy, ile ich naprawdę jest, i czeka, zamiast płacić za ocenę bez zdjęć
  if (provider === "photos") {
    const got = Array.isArray(imageUrls) ? await loadImages(imageUrls, CHEAPDEV_MAX_IMAGES, true) : [];
    return res.status(200).json({ wanted: got.length, got: got.filter(Boolean).length });
  }
  if (!apiKey)   return res.status(400).json({ error: "Brak apiKey" });
  if (!model)    return res.status(400).json({ error: "Brak model" });

  if (!messages) return res.status(400).json({ error: "Brak messages" });

  try {
    if (provider === "groq") {
      // GPT-OSS to modele z rozumowaniem — tokeny "myślenia" liczą się do max_tokens.
      // reasoning_effort ("low"/"medium"/"high") wysyłamy TYLKO do GPT-OSS: inne modele Groqa
      // akceptują inne wartości tego parametru (albo wcale) i zwróciłyby błąd.
      const isGptOss = /^openai\/gpt-oss/i.test(model || "");
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: generationConfig?.temperature ?? 0.7,
          max_tokens:  generationConfig?.maxOutputTokens ?? 2048,
          ...(isGptOss && generationConfig?.reasoningEffort
            ? { reasoning_effort: generationConfig.reasoningEffort }
            : {}),
        }),
      });
      const data = await resp.json();
      return res.status(resp.status).json(data);

    } else if (Object.prototype.hasOwnProperty.call(OPENAI_RELAYS, provider)) {
      // freemodel-gpt (v6.21): GPT; apiduck-openai (v6.24): GPT i DeepSeek — format OpenAI
      if (!OPENAI_RELAYS[provider].models.test(model)) return res.status(400).json({ error: { message: `Niepoprawny model dla ${OPENAI_RELAYS[provider].label}` } });
      const wantsImages = Array.isArray(imageUrls) && imageUrls.length > 0;
      const { contents, attached, wanted } = wantsImages ? await attachImages(messages, imageUrls, CLAUDE_MAX_IMAGE_BASE64, provider === "cheapdev-openai" ? CHEAPDEV_MAX_IMAGES : MAX_IMAGES) : { contents: messages, attached: 0 };
      const { status, body: out } = await callOpenAiRelay({ relay: provider, model, apiKey, contents, generationConfig });
      if (wantsImages && out && !out.error) { out.imagesAttached = attached; out.imagesWanted = wanted; }
      return res.status(status).json(out);

    } else if (provider === "anthropic") {
      if (!/^claude-[a-z0-9.\-]+$/i.test(model)) return res.status(400).json({ error: { message: "Niepoprawny model Claude" } });
      if (relay != null && !Object.prototype.hasOwnProperty.call(CLAUDE_ENDPOINTS, relay)) return res.status(400).json({ error: { message: "Nieznany pośrednik Claude" } });
      const wantsImages = Array.isArray(imageUrls) && imageUrls.length > 0;
      // Anthropic odrzuca zdjęcia powyżej 5 MB (base64) — takie pomijamy od razu, zamiast tracić całe zapytanie
      const { contents, attached, wanted } = wantsImages ? await attachImages(messages, imageUrls, CLAUDE_MAX_IMAGE_BASE64, relay === "cheapdev" ? CHEAPDEV_MAX_IMAGES : MAX_IMAGES) : { contents: messages, attached: 0 };
      const { status, body: out } = await callClaude({ model, apiKey, contents, generationConfig, relay: relay || "anthropic" });
      if (wantsImages && out && !out.error) { out.imagesAttached = attached; out.imagesWanted = wanted; }
      return res.status(status).json(out);

    } else {
      // v6.34: bezpośrednie Gemini usunięte (decyzja właściciela 4.12.2026)
      return res.status(400).json({ error: { message: `Nieobsługiwany dostawca: ${provider || "brak"}` } });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
