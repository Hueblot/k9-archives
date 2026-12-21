import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    const { q } = await req.json();
    const query = String(q || "").trim().slice(0, 180);
    if (!query) return Response.json({ error: "Enter a dog name." }, { status: 400 });
    const key = Deno.env.get("GOOGLE_CSE_API_KEY");
    const cx = Deno.env.get("GOOGLE_CSE_CX");
    if (!key || !cx) return Response.json({ error: "Worldwide search provider is not configured yet." }, { status: 503 });
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    url.search = new URLSearchParams({ key, cx, q: query + " dog pedigree OR bloodline OR kennel", num: "10" }).toString();
    const response = await fetch(url);
    const data = await response.json();
    if (!response.ok) return Response.json({ error: "Search provider returned an error." }, { status: 502 });
    return Response.json({ items: (data.items || []).map((x) => ({ title: x.title, link: x.link, snippet: x.snippet })) });
  } catch {
    return Response.json({ error: "Search request could not be processed." }, { status: 400 });
  }
});