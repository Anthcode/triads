/* Pośrednik „Co jeśli?” (Cloudflare Worker): trzyma klucz API poza przeglądarką.
   To nie jest ogólna bramka do modelu: przyjmuje tylko progresję, tonację,
   skalę i kierunek, a treść zapytania buduje sam (whatif.js). */
import WhatIf from '../whatif.js';

const MAX_BODY = 4000;

export default {
  async fetch(request, env) {
    const cors = {
      'access-control-allow-origin': env.ALLOWED_ORIGIN,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      vary: 'origin',
    };
    const reply = (status, body) => new Response(JSON.stringify(body), {
      status, headers: { ...cors, 'content-type': 'application/json' },
    });
    // nagłówek Origin da się podrobić poza przeglądarką; przed kosztem chroni limit dzienny
    if (request.headers.get('origin') !== env.ALLOWED_ORIGIN) return reply(403, { error: 'origin' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return reply(405, { error: 'method' });

    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413, { error: 'too large' });
    let input;
    try { input = JSON.parse(text); } catch (_) { return reply(400, { error: 'json' }); }
    const checked = WhatIf.validateInput(input);
    if (!checked.ok) return reply(400, { error: checked.error });

    const quota = env.QUOTA.get(env.QUOTA.idFromName('global'));
    const allowed = await quota.fetch('https://quota/', {
      method: 'POST',
      body: JSON.stringify({
        ip: request.headers.get('cf-connecting-ip') || 'unknown',
        perIp: Number(env.IP_LIMIT),
        total: Number(env.DAILY_LIMIT),
      }),
    });
    if (!allowed.ok) return reply(429, { error: 'limit' });

    const res = await fetch(WhatIf.API_URL, {
      method: 'POST',
      headers: WhatIf.apiHeaders(env.ANTHROPIC_API_KEY),
      body: JSON.stringify(WhatIf.buildRequest(checked.value)),
    });
    if (!res.ok) {
      console.log('API', res.status, await res.text());        // szczegóły tylko w logach
      return reply(res.status === 429 ? 429 : 502, { error: 'upstream' });
    }
    const body = await res.json();
    return reply(200, { stop_reason: body.stop_reason, content: body.content });
  },
};

/* licznik dzienny: jeden obiekt, więc równoległe zapytania nie przeskoczą limitu */
export class Quota {
  constructor(ctx) { this.storage = ctx.storage; }

  async fetch(request) {
    const { ip, perIp, total } = await request.json();
    const day = new Date().toISOString().slice(0, 10);          // dzień UTC
    let d = await this.storage.get('d');
    if (!d || d.day !== day) d = { day, total: 0, ips: {} };
    const mine = d.ips[ip] || 0;
    // brak lub literówka w limicie = nic nie przechodzi
    if (!(d.total < total && mine < perIp)) return new Response('limit', { status: 429 });
    d.total += 1; d.ips[ip] = mine + 1;
    await this.storage.put('d', d);
    return new Response('ok');
  }
}
