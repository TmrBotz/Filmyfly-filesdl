/**
 * FileDL Proxy — Cloudflare Worker
 * /cloud/ aur /drive/ dono ke liye same logic:
 * ScraperAPI se HTML fetch karo, <a> tags extract karo
 */

const SCRAPERAPI_KEY_ENV = "2ce2548f2691683b0d0621a837b445bf";
const SCRAPERAPI_URL = "https://api.scraperapi.com";

const BUTTON_PRIORITY = ["button2", "button", "button1", "button4"];

// Label se best link choose karne ke liye priority keywords
const LABEL_PRIORITY = [
  "cloud direct", "fastdirect", "direct download",
  "hubcloud", "gdflix", "pixeldrain",
  "mediafire", "gofile", "telegram"
];

// Ye links skip karo
const SKIP_DOMAINS = ["t.me", "login", "gdflix"];

// ── ScraperAPI fetch ──────────────────────────────────────────

async function scraperFetch(targetUrl) {
  const params = new URLSearchParams({
    api_key: SCRAPERAPI_KEY_ENV,
    url:     targetUrl,
    render:  "false", // JS render nahi chahiye — HTML already static hai
  });

  const resp = await fetch(`${SCRAPERAPI_URL}?${params}`, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      "Accept":     "text/html,application/xhtml+xml,*/*;q=0.8",
      "Referer":    "https://filmyfly.faith/",
    }
  });

  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

  const html     = await resp.text();
  const finalUrl = resp.headers.get("X-Final-Url") || targetUrl;
  return { html, finalUrl };
}

// ── Parse helpers ─────────────────────────────────────────────

function getTitleSize(html) {
  const titleM = html.match(/<div[^>]+class=['"]title['"]>([^<]+)<\/div>/);
  const sizeM  = html.match(/<div[^>]+class=['"]info['"]>Size:\s*([^<]+)<\/div>/);
  return {
    title: titleM ? titleM[1].trim() : "",
    size:  sizeM  ? sizeM[1].trim()  : "",
  };
}

function extractLinks(html) {
  const results = [];
  const seen    = new Set();
  const re      = /<a\s[^>]*href=['"]([^'"]+)['"][^>]*class=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;

  let m;
  while ((m = re.exec(html)) !== null) {
    const url      = m[1].trim();
    const cls      = m[2].trim();
    const label    = m[3].replace(/<[^>]+>/g, "").trim();

    if (!url.startsWith("http")) continue;
    if (seen.has(url)) continue;

    // Skip hidden/invisible links
    if (m[0].includes('display: none') || m[0].includes('visibility: hidden')) continue;

    seen.add(url);
    results.push({ label, url, cls });
  }

  // Class priority ke hisaab se sort karo
  results.sort((a, b) => {
    const ai = BUTTON_PRIORITY.indexOf(a.cls);
    const bi = BUTTON_PRIORITY.indexOf(b.cls);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });

  return results;
}

function pickBestLink(links) {
  if (!links.length) return null;

  // Skip t.me aur login links from priority pick
  const filtered = links.filter(l => {
    const lower = l.url.toLowerCase() + l.label.toLowerCase();
    return !lower.includes("t.me") && !lower.includes("login");
  });

  if (!filtered.length) return links[0];

  // Label priority ke hisaab se best dhundho
  for (const keyword of LABEL_PRIORITY) {
    const found = filtered.find(l => l.label.toLowerCase().includes(keyword));
    if (found) return found;
  }

  // Class priority already sorted hai — pehla lelo
  return filtered[0];
}

// ── Handlers ──────────────────────────────────────────────────

async function handleFetch(targetUrl) {
  if (!targetUrl) {
    return jsonResp({ error: "url parameter required" }, 400);
  }
  if (!targetUrl.includes("filesdl.in")) {
    return jsonResp({ error: "Only filesdl.in URLs allowed" }, 400);
  }

  let html, finalUrl;
  try {
    ({ html, finalUrl } = await scraperFetch(targetUrl));
  } catch (e) {
    const status = e.message.startsWith("HTTP") ? parseInt(e.message.split(" ")[1]) : 502;
    return jsonResp({ error: e.message }, status);
  }

  const { title, size } = getTitleSize(html);
  const links           = extractLinks(html);

  if (!links.length) {
    return jsonResp({ error: "Koi link nahi mila" }, 404);
  }

  const best = pickBestLink(links);

  // Download link mein token append karo (JS wala kaam hum karenge)
  let finalDownloadUrl = best.url;
  if (best.cls === "button2" && best.url.includes("r2.dev")) {
    const token = Math.floor(1000000000 + Math.random() * 9000000000);
    finalDownloadUrl = `${best.url}&token=${token}`;
  }

  return jsonResp({
    title,
    size,
    label: best.label,
    url:   finalDownloadUrl,
  });
}

async function handleDebug(targetUrl) {
  if (!targetUrl || !targetUrl.includes("filesdl.in")) {
    return jsonResp({ error: "valid filesdl.in url do" }, 400);
  }

  let html, finalUrl;
  try {
    ({ html, finalUrl } = await scraperFetch(targetUrl));
  } catch (e) {
    return jsonResp({ error: e.message }, 502);
  }

  const { title, size } = getTitleSize(html);
  const links           = extractLinks(html);
  const best            = pickBestLink(links);

  return jsonResp({ title, size, best, all_links: links });
}

// ── Main ──────────────────────────────────────────────────────

async function handleRequest(request) {
  const url  = new URL(request.url);
  const path = url.pathname;

  if (path === "/health") {
    return jsonResp({ status: "ok", service: "filesdl-worker" });
  }

  const targetUrl = url.searchParams.get("url")?.trim();

  if (path === "/debug") return handleDebug(targetUrl);

  return handleFetch(targetUrl);
}

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type":                "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

addEventListener("fetch", event => {
  event.respondWith(handleRequest(event.request));
});
