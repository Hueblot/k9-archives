const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
function isPrivateIPv4(ip: string) {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a,b] = [Number(m[1]), Number(m[2])];
  return a===0 || a===10 || a===127 || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&b===168) || a>=224;
}
function isPrivateAddress(ip: string) {
  const h=ip.toLowerCase().replace(/^\[|\]$/g,"");
  if (isPrivateIPv4(h)) return true;
  return h==="::" || h==="::1" || h.startsWith("fc") || h.startsWith("fd") ||
    /^fe[89ab]/.test(h) || h.startsWith("::ffff:") && isPrivateIPv4(h.slice(7));
}
async function validateUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Only public HTTP and HTTPS links can be read.");
  if (u.username || u.password) throw new Error("Links containing embedded usernames or passwords are not accepted.");
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h === "metadata.google.internal" ||
      isPrivateAddress(h)) throw new Error("Private and local network addresses cannot be read.");
  // Resolve public hostnames before every fetch and redirect; reject any private, loopback, or link-local answer.
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h) && !h.includes(":")) {
    const answers = await Promise.allSettled([
      Deno.resolveDns(h, "A"),
      Deno.resolveDns(h, "AAAA")
    ]);
    const addresses = answers.flatMap(x => x.status === "fulfilled" ? x.value : []);
    if (!addresses.length) throw new Error("The source hostname could not be resolved safely.");
    if (addresses.some(isPrivateAddress)) throw new Error("The source hostname resolves to a private or local network address.");
  }
  return u;
}
async function fetchPage(start: URL) {
  let current = start;
  for (let hop = 0; hop < 6; hop++) {
    const response = await fetch(current.href, {
      method: "GET", redirect: "manual", signal: AbortSignal.timeout(18000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; K9ArchivesPedigreeReader/1.0; +https://k9archives.frenchterriers.com)", "Accept": "text/html,application/xhtml+xml,application/json,text/plain,image/*,application/pdf;q=0.8,*/*;q=0.5" },
    });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("The source redirected without a destination.");
      current = await validateUrl(new URL(location, current).href);
      continue;
    }
    return { response, url: current };
  }
  throw new Error("The source redirected too many times.");
}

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

function cleanText(el: Element) { return (el.textContent || "").replace(/\s+/g, " ").trim(); }
function walkJson(value: any, out: any[]) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) { for (const v of value) walkJson(v, out); return; }
  const type = Array.isArray(value["@type"]) ? value["@type"].join(" ") : String(value["@type"] || "");
  if (/dog|animal|creativework|webpage/i.test(type) && (value.name || value.headline)) out.push(value);
  for (const [k,v] of Object.entries(value)) if (k !== "@context") walkJson(v, out);
}
function parsePage(html: string, pageUrl: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (!doc) throw new Error("The page could not be parsed as HTML.");
  const jsonLdBlocks = Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).map(s => s.textContent || "");
  for (const el of doc.querySelectorAll("script,style,noscript,svg,nav,footer")) el.remove();
  const title = cleanText(doc.querySelector("title") || doc.querySelector("h1") || doc.body);
  const pageText = cleanText(doc.body).slice(0, 60000);
  const candidates = new Map<string, any>();
  const add = (name: string, source: string, role = "") => {
    const n = String(name || "").replace(/\s+/g," ").trim();
    if (n.length < 2 || n.length > 120 || /^(unknown|not known|none|n\/a|sire|dam|father|mother|pedigree|ancestors?)$/i.test(n)) return;
    const key = n.toLocaleLowerCase();
    if (!candidates.has(key)) candidates.set(key, { name:n, source, role:role || null });
  };
  const structured: any[] = [];
  for (const block of jsonLdBlocks) {
    try { walkJson(JSON.parse(block), structured); } catch { /* malformed JSON-LD is skipped */ }
  }
  for (const item of structured) {
    add(item.name || item.headline, "structured-data", "dog");
    const dogName = String(item.name || item.headline || "");
    for (const [key, role] of [["sire","Sire"],["father","Sire"],["dam","Dam"],["mother","Dam"],["parent","Parent"],["parents","Parent"]]) {
      const v = item[key];
      for (const p of Array.isArray(v) ? v : v ? [v] : []) add(typeof p === "string" ? p : p.name, "structured-data", role);
    }
  }
  for (const el of doc.querySelectorAll("[itemprop]")) {
    const prop = el.getAttribute("itemprop") || "";
    const value = el.getAttribute("content") || el.getAttribute("href") || cleanText(el);
    if (/name/i.test(prop)) add(value, "microdata");
  }
  const relationships: any[] = [];
  const labels = [
    { re:/^(sire|father|paternal sire)\s*[:\-]?\s*(.+)$/i, role:"Sire" },
    { re:/^(dam|mother|maternal dam)\s*[:\-]?\s*(.+)$/i, role:"Dam" },
    { re:/^(sire's sire|paternal grandsire)\s*[:\-]?\s*(.+)$/i, role:"Sire's sire" },
    { re:/^(sire's dam|paternal granddam)\s*[:\-]?\s*(.+)$/i, role:"Sire's dam" },
    { re:/^(dam's sire|maternal grandsire)\s*[:\-]?\s*(.+)$/i, role:"Dam's sire" },
    { re:/^(dam's dam|maternal granddam)\s*[:\-]?\s*(.+)$/i, role:"Dam's dam" },
  ];
  const lines = (doc.body.innerText || doc.body.textContent || "").split(/[\n\r]+/).map(x=>x.trim()).filter(Boolean);
  for (let i=0;i<lines.length;i++) {
    const line=lines[i].replace(/\s+/g," ");
    for (const rule of labels) {
      const m=line.match(rule.re);
      if (m && m[2]) {
        const parent=m[2].split(/\s{2,}|\s+[|•·]\s+/)[0].trim();
        add(parent,"labeled-page-text",rule.role);
        relationships.push({ child: title || "Primary dog", role:rule.role, parent, evidence:line.slice(0,240), verified:false });
      }
    }
  }
  for (const table of doc.querySelectorAll("table")) {
    const rows = Array.from(table.querySelectorAll("tr")).map(tr=>Array.from(tr.querySelectorAll("th,td")).map(cleanText)).filter(r=>r.length);
    for (const row of rows) {
      if (row.length >= 2 && /sire|dam|father|mother|parent/i.test(row[0])) {
        const role = /sire|father/i.test(row[0]) ? "Sire" : "Dam";
        add(row.slice(1).join(" · "),"pedigree-table",role);
        relationships.push({ child:title || "Primary dog", role, parent:row.slice(1).join(" · "), evidence:row.join(" | "), verified:false });
      }
      for (const cell of row) if (cell.length > 2 && cell.length < 100) add(cell,"pedigree-table");
    }
  }
  for (const el of doc.querySelectorAll("a,span,div,td,li,h1,h2,h3,h4")) {
    const cls = (el.getAttribute("class") || "") + " " + (el.getAttribute("id") || "");
    if (/pedigree|ancestor|sire|dam|parent|dog-name|dogname/i.test(cls)) {
      const t=cleanText(el); if (t.length>2 && t.length<100) add(t,"pedigree-markup");
    }
  }
  const images = Array.from(doc.querySelectorAll("img")).map(img => ({
    url: new URL(img.getAttribute("src") || img.getAttribute("data-src") || "", pageUrl).href,
    alt: img.getAttribute("alt") || ""
  })).filter(x=>/pedigree|ancestor|family|bloodline|chart|tree/i.test(x.alt+" "+x.url)).slice(0,12);
  return { title:title.slice(0,300), pageText, candidates:Array.from(candidates.values()).slice(0,250), relationships:relationships.slice(0,100), images, tables:Array.from(doc.querySelectorAll("table")).slice(0,20).map(t=>Array.from(t.querySelectorAll("tr")).slice(0,100).map(tr=>Array.from(tr.querySelectorAll("th,td")).map(cleanText))) };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers:corsHeaders });
  if (req.method !== "POST") return json({error:"Use POST to submit a pedigree page URL."},405);
  try {
    if (!await allowRequest(req, 10)) return json({ error: "Pedigree reader limit reached. Please wait a minute before trying another source." }, 429);
    const body = await req.json();
    if (typeof body.url !== "string" || body.url.length > 2048) return json({error:"A valid URL is required."},400);
    const start = await validateUrl(body.url);
    const {response,url} = await fetchPage(start);
    if (!response.ok) return json({error:"The source website returned HTTP "+response.status+". It may block automated reading or require sign-in.",sourceUrl:start.href},422);
    const type = response.headers.get("content-type") || "";
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 2_500_000) return json({error:"This page is larger than the current reader limit (2.5 MB)."},413);
    if (/application\/pdf|application\/octet-stream|image\//i.test(type)) {
      return json({sourceUrl:start.href,finalUrl:url.href,title:url.pathname.split("/").pop()||"Pedigree source file",readStatus:"partial",summary:"The URL points to a PDF, image, or binary file. The source is reachable, but OCR and document reconstruction are not enabled in this reader build.",extractionNote:"The original file link is preserved. Use a browser screenshot or image/PDF upload workflow for visual extraction.",pageText:"Binary source detected: "+type,candidates:[],relationships:[],images:[{url:url.href,alt:"Original pedigree source file"}]});
    }
    if (!/text\/html|application\/xhtml\+xml|text\/plain|application\/json/i.test(type)) return json({error:"The source returned an unsupported content type: "+type},415);
    const text = new TextDecoder().decode(bytes);
    const parsed = parsePage(text,url.href);
    const enough = parsed.relationships.length > 0 || parsed.candidates.length > 2;
    return json({sourceUrl:start.href,finalUrl:url.href,title:parsed.title||url.hostname,readStatus:enough?"partial":"partial",summary:"Retrieved "+bytes.byteLength+" bytes from "+url.hostname+". Found "+parsed.candidates.length+" possible names and "+parsed.relationships.length+" possible parent relationships.",extractionNote:"This is an initial automated extraction, not source verification. Names found in page text or markup may include unrelated content. Parent relationships are marked unverified until checked against the original pedigree.",dog:{name:parsed.title||null},candidates:parsed.candidates,relationships:parsed.relationships,images:parsed.images,tables:parsed.tables,pageText:parsed.pageText});
  } catch (error) {
    return json({error:error instanceof Error?error.message:"The source could not be read."},400);
  }
});