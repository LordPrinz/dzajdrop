# AKTUALIZACJA: MongoDB Atlas - Używanie natywnego drivera

## Zmienione pliki:

### ✅ Zaktualizowany kod:

- `apps/api-worker/src/mongo.ts` - przejście z Data API na MongoDB driver
- `apps/api-worker/src/types.ts` - zmiana z `MONGODB_DATA_API_URL` + `MONGODB_API_KEY` na `MONGODB_URI`
- `apps/api-worker/package.json` - dodano dependency `mongodb`

### ✅ Zaktualizowane pliki konfiguracyjne:

- `.env.example` i `.dev.vars.example` - nowe zmienne środowiskowe
- `wrangler.toml` - zaktualizowane sekrety
- `CONFIGURATION.md` - nowe instrukcje MongoDB

## Nowe zmienne środowiskowe:

**Zamiast deprecated:**

```bash
MONGODB_DATA_API_URL=https://data.mongodb-api.com/app/...
MONGODB_API_KEY=your_api_key
```

**Używaj teraz:**

```bash
MONGODB_URI=mongodb+srv://username:password@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
MONGODB_DATABASE=dzajdrop
```

## Jak uzyskać MongoDB URI:

1. **W MongoDB Atlas Dashboard:**

   - Idź do "Database" → "Connect"
   - Wybierz "Connect your application"
   - Wybierz "Node.js" driver
   - Skopiuj connection string

2. **Zastąp placeholdery:**

   ```
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```

   Zmień na:

   ```
   mongodb+srv://myuser:mypassword@cluster0.abc123.mongodb.net/?retryWrites=true&w=majority
   ```

3. **Opcjonalnie dodaj nazwę bazy:**
   ```
   mongodb+srv://myuser:mypassword@cluster0.abc123.mongodb.net/dzajdrop?retryWrites=true&w=majority
   ```

## Zalety nowego podejścia:

- ✅ Natywny MongoDB driver (nie deprecated)
- ✅ Lepsze performance w Cloudflare Workers
- ✅ Standardowy connection string
- ✅ Wsparcie dla wszystkich funkcji MongoDB

## Następne kroki:

1. Wypełnij nowy `.dev.vars` plik z MongoDB URI
2. Przetestuj lokalnie z `npm run dev --workspace=apps/api-worker`
3. Dla produkcji ustaw sekrety: `wrangler secret put MONGODB_URI`
