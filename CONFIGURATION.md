# Dzajdrop Configuration Guide

## Wymagane tokeny i zmienne do skonfigurowania:

### 1. Discord Setup (NAJWAŻNIEJSZE)

**Krok 1: Utwórz Discord Bot**

1. Idź na https://discord.com/developers/applications
2. Utwórz nową aplikację
3. W sekcji "Bot" utwórz bota i skopiuj token
4. Bot potrzebuje uprawnień: `Send Messages`, `Attach Files`, `Create Public Threads`

**Krok 2: Utwórz serwer Discord i kanał**

1. Utwórz prywatny serwer Discord do przechowywania plików
2. Dodaj bota do serwera
3. Skopiuj ID kanału gdzie będą tworzone wątki (prawy klick -> Copy ID)

**Krok 3: Utwórz webhook (opcjonalnie)**

1. W ustawieniach kanału utwórz webhook
2. Skopiuj URL webhook

### 2. MongoDB Atlas Setup

**Krok 1: Utwórz konto MongoDB Atlas**

1. Rejestracja na https://www.mongodb.com/atlas
2. Utwórz darmowy cluster (M0)

**Krok 2: Uzyskaj Connection String**

1. W Atlas idź do "Database" → "Connect"
2. Wybierz "Connect your application" → "Drivers"
3. Skopiuj connection string (MongoDB URI)
4. Zastąp `<username>` i `<password>` swoimi danymi
5. Przykład: `mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`

**Krok 3: Skonfiguruj dostęp**

1. W "Network Access" dodaj swoje IP (lub 0.0.0.0/0 dla testów)
2. W "Database Access" utwórz użytkownika z prawami read/write

### 3. Cloudflare (dla produkcji)

**Worker Secrets (ustaw przez wrangler):**

```bash
wrangler secret put DISCORD_BOT_TOKEN
wrangler secret put MONGODB_URI
# ... inne sekrety
```

## Quick Start dla testów lokalnych:

1. **Skopiuj pliki środowiskowe:**

```bash
cp apps/frontend/.env.example apps/frontend/.env.local
cp apps/api-worker/.dev.vars.example apps/api-worker/.dev.vars
```

2. **Wypełnij minimalne wymagane zmienne w `.dev.vars`:**

- `DISCORD_BOT_TOKEN` - token bota Discord
- `DISCORD_THREAD_CHANNEL_ID` - ID kanału Discord
- `MONGODB_URI` - MongoDB connection string z Atlas
- `MONGODB_DATABASE` - nazwa bazy danych (np. "dzajdrop")

3. **Uruchom aplikacje:**

```bash
# Terminal 1 - API Worker
npm run dev --workspace=apps/api-worker

# Terminal 2 - Frontend
npm run dev --workspace=apps/frontend
```

## Adresy testowe:

- Frontend: http://localhost:3000
- API Worker: http://localhost:8787
- Admin: http://localhost:3001

## Instrukcje MongoDB Atlas (aktualizowane - bez deprecated Data API):

1. **Utwórz klaster w MongoDB Atlas**
2. **W Dashboard → Database → Connect:**
   - Wybierz "Connect your application"
   - Wybierz driver "Node.js"
   - Skopiuj connection string
3. **W connection stringu zastąp:**
   - `<username>` → twoja nazwa użytkownika
   - `<password>` → twoje hasło
   - Opcjonalnie dodaj `/nazwa_bazy` na końcu
4. **Przykład prawidłowego URI:**
   ```
   mongodb+srv://dzajdrop:mojhaslo123@cluster0.abc123.mongodb.net/dzajdrop?retryWrites=true&w=majority
   ```

**Frontend będzie działał na http://localhost:3000 nawet bez pełnej konfiguracji API!**

## Testy bez pełnej konfiguracji:

- Frontend działa bez API (tylko UI)
- API wymaga Discord + MongoDB do pełnej funkcjonalności
