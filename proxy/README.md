# Pośrednik „Co jeśli?”

GitHub Pages nie ukryje klucza API, więc publiczna wersja „Co jeśli?” potrzebuje
małego pośrednika. To Cloudflare Worker z dziennym limitem zapytań.

## Uruchomienie

```bash
cd proxy
npx wrangler login
npx wrangler deploy
npx wrangler secret put ANTHROPIC_API_KEY
```

Potem wpisz adres z `wrangler deploy` do stałej `WHATIF_PROXY` w `app.html`.

- Ustaw też miesięczny limit wydatków w Claude Console. Limit dzienny w
  `wrangler.toml` to pierwsza zapora, nie jedyna.
- `ALLOWED_ORIGIN` to adres strony, z której wolno wołać pośrednika. Po zmianie
  domeny trzeba go poprawić.
- Sprawdzenie nagłówka `Origin` zatrzymuje inne strony w przeglądarce, ale nie
  skrypty. Przed kosztem chronią limity.

## Bez pośrednika

Gdy `WHATIF_PROXY` jest puste, aplikacja prosi o własny klucz API i wysyła
zapytanie prosto do `api.anthropic.com`. Klucz zostaje w `sessionStorage` tej
karty. To tryb do prób, nie dla publiczności.
