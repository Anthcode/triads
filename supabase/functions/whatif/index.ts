// Pośrednik „Co jeśli?” (Supabase Edge Function): trzyma klucz API poza przeglądarką.
// To nie jest ogólna bramka do modelu: przyjmuje tylko progresję, tonację,
// skalę i kierunek, a treść zapytania buduje sam (whatif.js).
//
// engine.js i whatif.js są przypięte do commita. Po zmianie whatif.js trzeba
// podbić oba adresy i wdrożyć funkcję jeszcze raz.
import 'https://raw.githubusercontent.com/Anthcode/triads/8d41083fe1cf52ed6c9d6c2ed24634af8bff597e/engine.js';
import 'https://raw.githubusercontent.com/Anthcode/triads/8d41083fe1cf52ed6c9d6c2ed24634af8bff597e/whatif.js';

const WhatIf = (globalThis as any).WhatIf;
const env = (name: string) => Deno.env.get(name) ?? '';
const keys = (name: string): string[] => {
  try { return Object.values(JSON.parse(env(name))); } catch (_) { return []; }
};

const ORIGINS = (env('ALLOWED_ORIGINS') || 'https://anthcode.github.io,http://localhost:8000').split(',');
const DAILY_LIMIT = Number(env('DAILY_LIMIT') || 300);   // zapytań na dobę łącznie
const IP_LIMIT = Number(env('IP_LIMIT') || 20);          // zapytań na dobę z jednego adresu
const MAX_BODY = 4000;
const MODEL = env('WHATIF_MODEL');                       // pusty = model z whatif.js

async function takeQuota(ip: string): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(day + ip));
  const who = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  const secret = keys('SUPABASE_SECRET_KEYS')[0];
  const service = secret || env('SUPABASE_SERVICE_ROLE_KEY');
  const headers: Record<string, string> = { 'content-type': 'application/json', apikey: service };
  if (!secret) headers.authorization = 'Bearer ' + service;
  const res = await fetch(env('SUPABASE_URL') + '/rest/v1/rpc/whatif_take', {
    method: 'POST', headers,
    body: JSON.stringify({ p_who: who, p_per_ip: IP_LIMIT, p_total: DAILY_LIMIT }),
  });
  if (!res.ok) throw new Error('quota ' + res.status + ' ' + await res.text());
  return (await res.json()) === true;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') ?? '';
  const cors: Record<string, string> = {
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type, apikey',
    vary: 'origin',
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
    status, headers: { ...cors, 'content-type': 'application/json' },
  });
  // Origin da się podrobić poza przeglądarką, a klucz publiczny jest jawny:
  // przed kosztem chronią limity dzienne
  if (!ORIGINS.includes(origin)) return reply(403, { error: 'origin' });
  cors['access-control-allow-origin'] = origin;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method' });

  const apikey = req.headers.get('apikey') ?? '';
  if (!apikey || ![...keys('SUPABASE_PUBLISHABLE_KEYS'), env('SUPABASE_ANON_KEY')].includes(apikey)) {
    return reply(401, { error: 'apikey' });
  }

  const text = await req.text();
  if (text.length > MAX_BODY) return reply(413, { error: 'too large' });
  let input: unknown;
  try { input = JSON.parse(text); } catch (_) { return reply(400, { error: 'json' }); }
  const checked = WhatIf.validateInput(input);
  if (!checked.ok) return reply(400, { error: checked.error });

  const modelKey = env('OPENROUTER_API_KEY');
  if (!modelKey) return reply(503, { error: 'not configured' });

  try {
    const ip = req.headers.get('cf-connecting-ip')
      ?? (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
    if (!await takeQuota(ip || 'unknown')) return reply(429, { error: 'limit' });

    const res = await fetch(WhatIf.API_URL, {
      method: 'POST',
      headers: WhatIf.apiHeaders(modelKey),
      body: JSON.stringify(WhatIf.buildRequest(checked.value, MODEL)),
    });
    if (!res.ok) {
      console.error('API', res.status, await res.text());      // szczegóły tylko w logach
      return reply(res.status === 429 ? 429 : 502, { error: 'upstream' });
    }
    const body = await res.json();
    if (body.error) {                                          // bywa też przy statusie 200
      console.error('API', JSON.stringify(body.error));
      return reply(502, { error: 'upstream' });
    }
    // tylko to, czego używa readReply: bez rozumowania i podpisów modelu
    return reply(200, {
      choices: (body.choices ?? []).map((c: any) => ({
        finish_reason: c.finish_reason,
        message: { content: c.message?.content, refusal: c.message?.refusal },
      })),
    });
  } catch (e) {
    console.error(String(e));
    return reply(502, { error: 'upstream' });
  }
});
