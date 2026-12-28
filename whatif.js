/* === whatif.js — „Co jeśli?”: zapytanie do modelu i sprawdzanie jego odpowiedzi ===
   Czyste funkcje, wspólne dla aplikacji, pośrednika (proxy/worker.js) i testów.
   Model podaje tylko pomysł muzyczny (stopnie i dźwięk na górze). Chwyty liczy
   silnik, a wszystko, czego parser nie rozumie, jest odrzucane. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(() => require('./engine.js'));
  else root.WhatIf = factory(() => root.Engine);   // silnik bywa definiowany później
})(typeof self !== 'undefined' ? self : this, function (engine) {
  'use strict';

  // przez OpenRouter; drugi model przejmuje, gdy pierwszy zwróci błąd
  const MODEL = 'anthropic/claude-haiku-5.5';
  const FALLBACK_MODEL = 'openai/gpt-6-luna';
  const API_URL = 'https://openrouter.ai/api/v1/chat/completions';
  const MAX_INPUT = 16;          // akordy progresji wysyłane do modelu
  const MAX_OUTPUT = 24;         // akordy w propozycji (bridge wydłuża progresję)
  const TOPS = ['1', '3', '5'];

  const DIRECTIONS = {
    darker: {
      label: 'Mroczniej',
      ask: 'Make it darker: borrowed chords from the parallel minor, deceptive moves, a descending top line. Keep the length close to the original.',
    },
    brighter: {
      label: 'Jaśniej',
      ask: 'Make it brighter and more hopeful: major colour, lift, a rising top line. Keep the length close to the original.',
    },
    surprise: {
      label: 'Zaskocz mnie',
      ask: 'Reharmonize with one or two unexpected but musical choices. Each of the three variations must use a different idea. Keep the length close to the original.',
    },
    bridge: {
      label: 'Dopisz bridge',
      ask: 'Write a contrasting bridge of 4 to 8 chords that leads back to the start. Return the original progression unchanged, followed by the new bridge chords.',
    },
  };

  const SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['variations'],
    properties: {
      variations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'chords'],
          properties: {
            title: { type: 'string' },
            chords: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['degree', 'top'],
                properties: {
                  degree: { type: 'string' },
                  top: { type: 'string', enum: ['1', '3', '5', 'any'] },
                },
              },
            },
          },
        },
      },
    },
  };

  const SYSTEM = [
    'You help a guitarist and arranger explore alternatives to their own chord progression.',
    'Return exactly three variations that are clearly different from each other and from the original.',
    'Notation rules, the app rejects anything else:',
    '- Each degree is a roman numeral measured against the MAJOR scale of the tonic, also in minor keys (so A minor uses i, bIII, bVI, bVII).',
    '- Upper case is major, lower case is minor, suffix ° is diminished, suffix + is augmented, prefix b or # alters the root.',
    '- Triads only: no sevenths, sus, add or slash chords.',
    '"top" is the chord member in the highest voice: 1 (root), 3 (third), 5 (fifth) or any. Use it to shape a singable line.',
    '"top" counts from the root of EACH chord, not from the key: in C major, top 5 on I is G but top 5 on V is D. Work out the actual note names before you shape the line.',
    'title: at most 4 words, in Polish.',
  ].join('\n');

  const normalizeDegree = (t) => String(t).trim()
    .replace(/♭/g, 'b').replace(/♯/g, '#').replace(/dim$|o$/, '°').replace(/aug$/, '+');

  // silnik zna też septymy (V7), ale model i ta funkcja pracują na triadach
  const isTriad = (degree, key) => {
    const c = engine().parseDegree(degree, key);
    return !!c && c.pcs.length === 3;
  };

  // Wejście od użytkownika (w pośredniku: od kogokolwiek z internetu) → tylko
  // znane pola i poprawne stopnie, żeby nie dało się przemycić własnego promptu.
  function validateInput(input) {
    const fail = (error) => ({ ok: false, error });
    if (!input || typeof input !== 'object') return fail('Brak danych.');
    const { key, scale, direction, progression, melody } = input;
    if (typeof key !== 'string' || !/^[A-G](#|b)?$/.test(key)) return fail('Nieznana tonacja.');
    if (!Object.prototype.hasOwnProperty.call(engine().SCALE_STEPS, scale)) return fail('Nieznana skala.');
    if (!Object.prototype.hasOwnProperty.call(DIRECTIONS, direction)) return fail('Nieznany kierunek.');
    if (!Array.isArray(progression) || !progression.length) return fail('Pusta progresja.');
    if (progression.length > MAX_INPUT) return fail(`„Co jeśli?” przyjmuje najwyżej ${MAX_INPUT} akordów.`);
    const degrees = progression.map(normalizeDegree);
    if (!degrees.every((d) => isTriad(d, key))) return fail('Nie rozumiem tej progresji.');
    const tops = degrees.map((_, i) => (Array.isArray(melody) && TOPS.indexOf(melody[i]) >= 0 ? melody[i] : null));
    return { ok: true, value: { key, scale, direction, progression: degrees, melody: tops } };
  }

  // treść żądania do Chat Completions (input musi przejść przez validateInput)
  function buildRequest(input, model) {
    const chords = input.progression.map((d, i) => `${d} (top: ${input.melody[i] || 'any'})`).join(', ');
    const first = model || MODEL;
    return {
      models: first === FALLBACK_MODEL ? [first] : [first, FALLBACK_MODEL],
      max_tokens: 6000,
      reasoning: { effort: 'low', exclude: true },
      response_format: { type: 'json_schema', json_schema: { name: 'variations', strict: true, schema: SCHEMA } },
      provider: { require_parameters: true },   // tylko dostawcy, którzy pilnują schematu
      messages: [
        { role: 'system', content: SYSTEM },
        {
          role: 'user',
          content: `Key: ${input.key} ${input.scale}\nProgression: ${chords}\nRequest: ${DIRECTIONS[input.direction].ask}`,
        },
      ],
    };
  }

  function apiHeaders(apiKey) {
    return { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey, 'x-title': 'Triady' };
  }

  // odpowiedź Chat Completions → surowa lista propozycji
  function readReply(body) {
    const choice = body && !body.error && body.choices && body.choices[0];
    const message = (choice && choice.message) || {};
    if (!choice || choice.finish_reason !== 'stop' || message.refusal) {
      const refused = message.refusal || (choice && choice.finish_reason === 'content_filter');
      const why = refused ? 'Model odmówił odpowiedzi.' : 'Odpowiedź modelu jest niepełna.';
      return { ok: false, error: why + ' Spróbuj jeszcze raz.' };
    }
    try {
      const data = JSON.parse(message.content);
      if (Array.isArray(data.variations)) return { ok: true, variations: data.variations };
    } catch (_) { /* niżej wspólny komunikat */ }
    return { ok: false, error: 'Nie umiem odczytać odpowiedzi modelu. Spróbuj jeszcze raz.' };
  }

  // Co się zmieniło względem oryginału. Liczone ze stopni, bo model w opisach
  // mylił, który akord zastąpił.
  function describeChanges(before, after) {
    if (after.length > before.length && before.every((d, i) => d === after[i])) {
      return 'Dopisane: ' + after.slice(before.length).join(', ');
    }
    if (after.length !== before.length) return 'Inna długość: ' + before.length + ' → ' + after.length + ' akordów';
    const diff = after.map((d, i) => (d === before[i] ? '' : `${i + 1}. ${before[i]} → ${d}`)).filter(Boolean);
    return diff.length ? 'Zmiany: ' + diff.join(', ') : 'Te same akordy, inny górny głos';
  }

  // Zostają tylko propozycje, które parser rozumie w całości, inne niż oryginał
  // i niepowtarzające się. Niczego nie „naprawiamy” po cichu.
  function cleanVariations(raw, input) {
    const sig = (prog, mel) => prog.join('-') + '|' + mel.map((m) => m || '-').join('');
    const seen = new Set([sig(input.progression, input.melody)]);
    const out = [];
    for (const v of Array.isArray(raw) ? raw : []) {
      if (!v || !Array.isArray(v.chords) || !v.chords.length || v.chords.length > MAX_OUTPUT) continue;
      const progression = v.chords.map((c) => normalizeDegree(c && c.degree));
      if (!progression.every((d) => isTriad(d, input.key))) continue;
      const melody = v.chords.map((c) => (TOPS.indexOf(c.top) >= 0 ? c.top : null));
      const s = sig(progression, melody);
      if (seen.has(s)) continue;
      seen.add(s);
      out.push({
        title: String(v.title || 'Propozycja').slice(0, 60),
        why: describeChanges(input.progression, progression),
        progression, melody,
      });
      if (out.length === 3) break;
    }
    return out;
  }

  return {
    MODEL, FALLBACK_MODEL, API_URL, MAX_INPUT, MAX_OUTPUT, DIRECTIONS,
    validateInput, buildRequest, apiHeaders, readReply, cleanVariations,
  };
});
