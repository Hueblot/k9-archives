const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Cache-Control": "no-store" } });

async function allowRequest(req: Request, limit: number): Promise<boolean> {
  const base = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !serviceKey) throw new Error("Rate-limit service is not configured.");
  const forwarded = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(forwarded));
  const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2,"0")).join("");
  const response = await fetch(base + "/rest/v1/rpc/k9_consume_rate_limit", {
    method: "POST",
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key_hash: hash, p_limit: limit, p_window_seconds: 60 })
  });
  if (!response.ok) throw new Error("Rate-limit service unavailable.");
  return await response.json() === true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  try {
    if (!await allowRequest(req, 30)) return json({ error: "Search limit reached. Please wait a minute and try again." }, 429);
  } catch { return json({ error: "Search is temporarily unavailable. Please try again shortly." }, 503); }
  const key = Deno.env.get("BRAVE_SEARCH_API_KEY");
  if (!key) return json({ error: "Worldwide Search is not configured yet. Add BRAVE_SEARCH_API_KEY in Supabase Edge Function Secrets." }, 503);
  let body: { query?: string; mode?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const query = String(body.query || "").trim().slice(0, 240);
  if (query.length < 2) return json({ error: "Enter at least two characters to search." }, 400);
  const mode = "pedigree";
  const breed = String(body.breed || "").trim().slice(0, 80);
  const searchQuery = mode === "kennel"
    ? `"${query}" dog kennel breeder stud ${breed}`
    : mode === "web"
      ? `"${query}" dog ${breed}`
      : `"${query}" dog pedigree ancestry bloodline family tree ${breed}`;
  const endpoint = new URL("https://api.search.brave.com/res/v1/web/search");
  endpoint.searchParams.set("q", searchQuery);
  endpoint.searchParams.set("count", "10");
  endpoint.searchParams.set("country", "us");
  endpoint.searchParams.set("search_lang", "en");
  endpoint.searchParams.set("safesearch", "moderate");
  try {
    const response = await fetch(endpoint, { headers: { "Accept": "application/json", "X-Subscription-Token": key } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return json({ error: response.status === 401 || response.status === 403 ? "Brave rejected the API key or its plan permissions. Check the key in Brave Search API." : "The search provider returned an error. Please try again." }, 502);
    const results = (data.web?.results || []).slice(0, 10).map((r: any) => ({
      title: String(r.title || "Untitled result").slice(0, 240),
      url: String(r.url || ""),
      description: String(r.description || "").slice(0, 600),
      age: String(r.page_age || "")
    })).filter((r: any) => /^https?:\/\//i.test(r.url));
    return json({ query, results, provider: "Brave Search" });
  } catch {
    return json({ error: "Could not reach the search provider. Try again in a moment." }, 502);
  }
});