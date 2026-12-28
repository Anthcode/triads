# Pośrednik „Co jeśli?” na Supabase

GitHub Pages nie ukryje klucza API, więc zapytania idą przez funkcję brzegową
`whatif` w projekcie Supabase `triads` (`ewaskjaophjtikbrcexd`, Frankfurt).

## Włączenie

Funkcja i tabela są wdrożone. Brakuje klucza API Anthropic: w panelu
[Edge Functions → Secrets](https://supabase.com/dashboard/project/ewaskjaophjtikbrcexd/functions/secrets)
dodaj `ANTHROPIC_API_KEY`. Do tego czasu funkcja odpowiada 503.

- Ustaw też miesięczny limit wydatków w Claude Console. Limity dzienne to
  pierwsza zapora, nie jedyna.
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

## Bez pośrednika

Gdy `WHATIF_PROXY` w `app.html` jest puste, aplikacja prosi o własny klucz API i
wysyła zapytanie prosto do `api.anthropic.com`.
