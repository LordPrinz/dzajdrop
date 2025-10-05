# Quick Setup Guide - Replace Placeholders

## 🚨 WAŻNE: Zastąp placeholdery swoimi wartościami

### 1. Discord Bot Token (.dev.vars)

```
DISCORD_BOT_TOKEN=MTA1234567890123456789.ABCDEF.1234567890abcdef1234567890abcdef12
```

**Jak uzyskać:**

1. https://discord.com/developers/applications
2. Utwórz aplikację → Bot → Copy Token

### 2. Discord Channel ID (.dev.vars)

```
DISCORD_THREAD_CHANNEL_ID=1234567890123456789
```

**Jak uzyskać:**

1. W Discord: prawy klick na kanał → Copy ID
2. Włącz Developer Mode w Discord jeśli nie widać opcji

### 3. Discord Webhook URL (.dev.vars)

```
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/1234567890123456789/ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890abcdef
```

**Jak uzyskać:**

1. Ustawienia kanału → Integrations → Webhooks → Create Webhook

### 4. MongoDB URI (.dev.vars)

```
MONGODB_URI=mongodb+srv://dzajdrop:yourpassword123@cluster0.abc123.mongodb.net/dzajdrop?retryWrites=true&w=majority
```

**Jak uzyskać:**

1. MongoDB Atlas → Database → Connect → Connect your application
2. Zastąp username:password swoimi danymi

## ✅ Utworzone pliki:

- `apps/frontend/.env.local` ← gotowy do użycia
- `apps/api-worker/.dev.vars` ← WYPEŁNIJ PLACEHOLDERY
- `apps/admin/.env.local` ← gotowy do użycia
- `.env` ← gotowy do użycia

## 🚀 Test po wypełnieniu:

```bash
npm run dev --workspace=apps/frontend
npm run dev --workspace=apps/api-worker
```
