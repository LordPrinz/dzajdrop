# 🚀 Instrukcje uruchomienia Dzajdrop do testów

## Sprawdź czy wszystko wypełnione:

```bash
# Sprawdź czy .dev.vars ma prawdziwe tokeny (nie placeholdery)
cat apps/api-worker/.dev.vars
```

## Uruchomienie aplikacji:

### Opcja 1: Uruchom wszystko jednocześnie (zalecane)

```bash
# Z głównego katalogu projektu
npm run dev
```

### Opcja 2: Uruchom każdą aplikację osobno w oddzielnych terminalach

**Terminal 1 - API Worker:**

```bash
cd apps/api-worker
npm run dev
# lub
wrangler dev
```

**Terminal 2 - Frontend:**

```bash
cd apps/frontend
npm run dev
```

**Terminal 3 - Admin Panel (opcjonalnie):**

```bash
cd apps/admin
npm run dev
```

## 🌐 Adresy testowe:

- **Frontend (główna aplikacja):** http://localhost:3000
- **API Worker:** http://localhost:8787
- **Admin Panel:** http://localhost:3001

## 🧪 Scenariusze testowe:

### Test 1: Sprawdź Frontend UI

1. Otwórz http://localhost:3000
2. Sprawdź czy widać interfejs uploadu
3. Spróbuj przeciągnąć plik (drag & drop)

### Test 2: Sprawdź API Worker

1. Otwórz http://localhost:8787
2. Powinieneś zobaczyć odpowiedź JSON z błędem 404 (to normalne)

### Test 3: Pełny test uploadu (wymaga działającego Discord + MongoDB)

1. Wybierz mały plik (np. obraz < 10MB)
2. Ustaw opcje (hasło, expiration)
3. Kliknij "Upload File"
4. Sprawdź czy pojawiają się części w Discord
5. Sprawdź czy dane trafiają do MongoDB

### Test 4: Test downloadu

1. Po udanym uploadzie skopiuj link
2. Otwórz link w nowej karcie
3. Sprawdź czy plik się pobiera

## 🐛 Rozwiązywanie problemów:

### API Worker nie startuje:

```bash
# Sprawdź logi
cd apps/api-worker
wrangler dev --local
```

### Frontend nie łączy się z API:

```bash
# Sprawdź czy API działa
curl http://localhost:8787/api/health
```

### Błędy MongoDB:

- Sprawdź czy IP jest na whitelist w Atlas
- Sprawdź czy connection string jest poprawny
- Sprawdź czy user ma uprawnienia read/write

### Błędy Discord:

- Sprawdź czy bot ma uprawnienia w kanale
- Sprawdź czy Channel ID jest poprawny
- Sprawdź czy webhook URL działa

## 📋 Logi i debugging:

```bash
# Wszystkie logi w jednym miejscu
npm run dev 2>&1 | tee app.log

# Tylko API Worker logi
cd apps/api-worker && wrangler dev --local --verbose

# TypeScript errors
npm run build
```

## ✅ Sukces oznacza:

- Frontend ładuje się bez błędów
- API Worker odpowiada na requesty
- Upload tworzy wątki w Discord
- Dane zapisują się w MongoDB
- Download pobiera prawidłowy plik
