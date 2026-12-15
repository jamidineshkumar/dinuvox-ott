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

async function getLiveServer() {
  // Preferred mode: fixed Tailscale Funnel hostname. No Supabase registry,
  // rotating URL publisher, or Quick Tunnel dependency.
  if (FIXED_MEDIA_URL) {
    const origin = validMediaUrl(FIXED_MEDIA_URL);
    if (!origin) throw new Error("MEDIA_SERVER_URL must be a valid HTTPS *.ts.net hostname");
    return await checkHealth(origin) ? { url: origin, updated_at: null } : null;
  }

  // Backward-compatible mode for existing Quick Tunnel deployments.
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
  if (!response.ok) throw new Error(`Could not read media server registry (HTTP ${response.status})`);
  const rows = await response.json();
  const row = rows[0];
  if (!row || !row.is_online || !row.public_url) return null;
  const origin = validMediaUrl(row.public_url);
  if (!origin) return null;
  return await checkHealth(origin) ? { url: origin, updated_at: row.updated_at } : null;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") return res.status(405).json({ online: false, error: "Method not allowed" });
  try {
    const live = await getLiveServer();
    return res.status(200).json({ online: !!live, updated_at: live?.updated_at || null });
  } catch (error) {
    console.error("DinuVoX status check failed:", error.message);
    return res.status(200).json({ online: false, error: error.message });
  }
};
