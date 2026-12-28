# Pośrednik „Co jeśli?” na Supabase

GitHub Pages nie ukryje klucza API, więc zapytania idą przez funkcję brzegową
`whatif` w projekcie Supabase `triads` (`ewaskjaophjtikbrcexd`, Frankfurt).

## Włączenie

Funkcja i tabela są wdrożone. Brakuje klucza OpenRouter: w panelu
[Edge Functions → Secrets](https://supabase.com/dashboard/project/ewaskjaophjtikbrcexd/functions/secrets)
dodaj `OPENROUTER_API_KEY`. Do tego czasu funkcja odpowiada 503.

- Klucz załóż z limitem kredytów (openrouter.ai, ustawienia klucza). Limity
  dzienne to pierwsza zapora, nie jedyna.
- Model: `anthropic/claude-haiku-5.5`, zapasowo `openai/gpt-6-luna`. Inny model
  ustawisz sekretem `WHATIF_MODEL` (musi obsługiwać structured outputs).
- Sekrety `DAILY_LIMIT` (300), `IP_LIMIT` (20) i `ALLOWED_ORIGINS`
  (`https://anthcode.github.io,http://localhost:8000`) są opcjonalne.
- Limit z jednego adresu jest orientacyjny. Twardą granicą jest limit łączny.
- **Darmowy plan Supabase pauzuje projekt po tygodniu bez ruchu.** Wtedy „Co
  jeśli?” przestaje działać, dopóki nie wznowisz projektu w panelu.

## Ponowne wdrożenie

```bash
supabase link --project-ref ewaskjaophjtikbrcexd
supabase db push
supabase functions deploy whatif
```
