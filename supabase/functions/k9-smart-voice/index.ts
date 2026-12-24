const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function allowVoiceRequest(req: Request): Promise<boolean> {
  const base = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !serviceKey) throw new Error("Rate-limit service is not configured.");
  const forwarded = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("voice:" + forwarded));
  const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2,"0")).join("");
  const response = await fetch(base + "/rest/v1/rpc/k9_consume_rate_limit", {
    method: "POST",
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key_hash: hash, p_limit: 20, p_window_seconds: 60 })
  });
  if (!response.ok) throw new Error("Rate-limit service unavailable.");
  return await response.json() === true;
}

function extractOutputText(data: any): string {
  if (typeof data?.output_text === "string") return data.output_text.trim();
  const parts: string[] = [];
  for (const item of data?.output || []) for (const content of item?.content || []) if (content?.type === "output_text" && content?.text) parts.push(content.text);
  return parts.join("\n").trim();
}
function spellingSafeguard(value: string): string {
  return value.replace(/\bconcealed\s+(?:(?:is|was)\s+)?(?:(?:spelled|written)\s+)?with\s+(?:(?:the\s+)?letter\s+|a\s+)?k\b/gi, "Koncealed");
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST to submit voice input." }, 405);
  try {
    if (!await allowVoiceRequest(req)) return json({ error: "Voice request limit reached. Please wait a minute and try again." }, 429);
  } catch { return json({ error: "Voice service is temporarily unavailable. Please try again shortly." }, 503); }
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return json({ error: "The AI voice service is not configured. Add OPENAI_API_KEY to Supabase Edge Function secrets." }, 503);
  try {
    const length = Number(req.headers.get("content-length") || 0);
    if (length > 12_000_000) return json({ error: "Voice recording exceeds the 12 MB limit." }, 413);
    const form = await req.formData();
    const field = String(form.get("field") || "general").slice(0, 80);
    let transcript = String(form.get("transcript") || "").trim().slice(0, 4000);
    const fieldContext = String(form.get("context") || "").trim().slice(0, 24000);
    const audio = form.get("audio");
    if (audio instanceof File && audio.size > 0) {
      if (audio.size > 10_000_000) return json({ error: "Voice recording exceeds the 10 MB audio limit." }, 413);
      const audioForm = new FormData();
      audioForm.append("file", audio, audio.name || "k9-voice.webm");
      audioForm.append("model", "gpt-transcribe");
      audioForm.append("response_format", "json");
      audioForm.append("languages[]", "en");
      audioForm.append("prompt", "K9 Archives dog pedigrees and kennel records. Proper names, dog names, breeder and kennel names, breed names, registration numbers. Important exact brand spelling: Koncealed Carry Kennels, with Koncealed spelled K-O-N-C-E-A-L-E-D. If the speaker explicitly says a word is spelled with a letter, treat that as a spelling instruction rather than words to include in the final text.");
      for (const word of ["Koncealed Carry Kennels", "K9 Archives", "French Terrier", "American Pit Bull Terrier", "Staffordshire Bull Terrier", "Patterdale Terrier", "Wright's COI"]) audioForm.append("keywords[]", word);
      const transcriptionResponse = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey },
        body: audioForm,
      });
      const transcriptionData = await transcriptionResponse.json().catch(() => ({}));
      if (!transcriptionResponse.ok) {
        const detail = {
          status: transcriptionResponse.status,
          type: transcriptionData.error?.type || null,
          code: transcriptionData.error?.code || null,
          message: String(transcriptionData.error?.message || "OpenAI transcription service error.").slice(0, 500),
        };
        console.error("[k9-smart-voice] transcription upstream failure", detail);
        return json({ error: "Audio transcription failed: " + detail.message }, 502);
      }
      transcript = String(transcriptionData.text || "").trim();
    }
    if (!transcript) return json({ error: "No clear speech was received." }, 422);
    const instructions = [
      "You are the contextual voice editor for K9 Archives, a dog pedigree and kennel records website.",
      "Return only the corrected text that belongs in the requested input field. Do not explain your edits and do not add quotation marks.",
      "Understand explicit spoken spelling instructions. When the speaker says a word is 'with a K', 'spelled with a K', or 'written with a K', use the intended word beginning with K and REMOVE the spelling-instruction words from the final field.",
      "Example: 'Concealed with a K Carry Kennels' must become 'Koncealed Carry Kennels'. The intended brand spelling is Koncealed, K-O-N-C-E-A-L-E-D.",
      "Apply the same reasoning to other explicit letter-by-letter spelling instructions, including phonetic spelling. Do not leave phrases such as 'with a K' or 'B as in boy' in a dog or kennel name.",
      "Preserve proper names, unusual spellings, punctuation, word order, and the speaker's meaning. Use field context to resolve homophones, but never invent a dog, kennel, breed, registration number, or relationship.",
      "If an unfamiliar name cannot be resolved confidently, preserve the closest literal transcription rather than guessing. Do not rewrite or embellish the speaker's wording.",
      field === "breedSearchInput" ? "This is a breed-name lookup, not free-form dictation. Use the supplied canonical breed list as a strict vocabulary. Match accent-affected, homophonic, or slightly misrecognized speech to the closest breed in that list. Return the exact canonical spelling only when the match is strong; otherwise preserve the best transcript without inventing a breed." : "",
      fieldContext ? "Additional field context and allowed vocabulary: " + fieldContext : ""
    ].join(" ");
    const correctionResponse = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-5-mini",
        instructions,
        input: JSON.stringify({ input_field: field, raw_transcript: transcript }),
        max_output_tokens: 180,
      }),
    });
    const correctionData = await correctionResponse.json().catch(() => ({}));
    if (!correctionResponse.ok) {
      const detail = {
        status: correctionResponse.status,
        type: correctionData.error?.type || null,
        code: correctionData.error?.code || null,
        message: String(correctionData.error?.message || "OpenAI response service error.").slice(0, 500),
      };
      console.error("[k9-smart-voice] contextual correction upstream failure", detail);
      return json({ error: "Contextual correction failed: " + detail.message, transcript }, 502);
    }
    const corrected = extractOutputText(correctionData);
    if (!corrected) return json({ error: "The AI did not return corrected text.", transcript }, 502);
    return json({ text: spellingSafeguard(corrected).replace(/^["'“”]+|["'“”]+$/g, "").trim(), transcript, field, transcription: audio instanceof File && audio.size > 0 ? "ai-audio" : "browser-fallback" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Voice processing failed." }, 400);
  }
});