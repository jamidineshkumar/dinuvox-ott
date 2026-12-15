const SUPABASE_URL = process.env.SUPABASE_URL || "https://gnexauqypriiaxjgmdtl.supabase.co";
const KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const FIXED_MEDIA_URL = process.env.MEDIA_SERVER_URL;

function validMediaUrl(value) {
  const parsed = new URL(value);
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!host.endsWith(".ts.net") && !/^[a-z0-9-]+\.trycloudflare\.com$/i.test(host)) return null;
  return parsed.origin;
}

async function resolveLiveServer() {
  if (FIXED_MEDIA_URL) {
    const origin = validMediaUrl(FIXED_MEDIA_URL);
    if (!origin) throw new Error("MEDIA_SERVER_URL must be a valid HTTPS *.ts.net hostname");
    return await checkHealth(origin) ? origin : null;
  }
  if (!KEY) throw new Error("Set MEDIA_SERVER_URL to the permanent Tailscale Funnel URL");
  const endpoint = new URL("/rest/v1/media_server_registry", SUPABASE_URL);
  endpoint.search = new URLSearchParams({
    select: "public_url,is_online,updated_at",
    order: "updated_at.desc",
    limit: "1"
  }).toString();
  const response = await fetch(endpoint, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Cache-Control": "no-cache" },
    cache: "no-store"
  });
  if (!response.ok) throw new Error(`Registry unavailable (HTTP ${response.status})`);
  const rows = await response.json();
  const row = rows[0];
  if (!row || !row.is_online || !row.public_url) return null;
  const origin = validMediaUrl(row.public_url);
  return origin && await checkHealth(origin) ? origin : null;
}

async function checkHealth(origin) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(origin + "/api/health", {
      headers: { "User-Agent": "DinuVoX-Permanent-Link/2.0", "Cache-Control": "no-cache" },
      cache: "no-store",
      signal: controller.signal
    });
    if (!response.ok) return false;
    const data = await response.json();
    return !!(data && data.ok);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  if (req.method !== "GET") return res.status(405).send("Method not allowed");
  try {
    const origin = await resolveLiveServer();
    if (!origin) return offline(res);
    return res.redirect(302, origin + "/login");
  } catch (error) {
    console.error("DinuVoX launch failed:", error.message);
    return offline(res);
  }
};

function offline(res) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(503).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DinuVoX is offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(ellipse at 20% 10%,#33235e,transparent 42%),#080914;color:#f7f7ff;font-family:Segoe UI,Arial,sans-serif}.box{max-width:540px;margin:20px;padding:42px;border:1px solid #ffffff24;border-radius:22px;background:#15182ddd;text-align:center}.brand{font-weight:900;letter-spacing:2px;font-size:22px}h1{font-size:38px;margin:38px 0 12px}p{color:#a4a9c4;line-height:1.7}a{display:inline-block;margin-top:18px;padding:13px 20px;border:1px solid #ffffff35;border-radius:9px;color:white;text-decoration:none;font-size:12px;letter-spacing:1px}</style><div class="box"><div class="brand">ᗪIᑎᑌᐯO᙭</div><h1>The cinema is resting.</h1><p>DinuVoX is temporarily offline because its private media server is not running. Please try this same link again later.</p><a href="/">TRY AGAIN</a></div></html>`);
}
