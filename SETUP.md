# Dzajdrop Environment Configuration

## API Worker (Cloudflare Workers)

Create `.env` file or set secrets via `wrangler secret put`:

```bash
# Discord Configuration
wrangler secret put DISCORD_BOT_TOKEN
wrangler secret put DISCORD_WEBHOOK_URL
wrangler secret put DISCORD_THREAD_CHANNEL_ID

# MongoDB Atlas Data API
wrangler secret put MONGODB_DATA_API_URL
wrangler secret put MONGODB_API_KEY
wrangler secret put MONGODB_DATABASE

# Cloudflare Access
wrangler secret put CLOUDFLARE_ACCESS_AUD
wrangler secret put CLOUDFLARE_ACCESS_TEAM_DOMAIN
```

## Frontend

Create `apps/frontend/.env.local`:

```
VITE_API_URL=https://your-worker.your-subdomain.workers.dev
```

## Admin Panel

Create `apps/admin/.env.local`:

```
VITE_API_URL=https://your-worker.your-subdomain.workers.dev
```

## Setup Instructions

### 1. Discord Setup

1. Create a Discord server for file storage
2. Create a bot and get the token
3. Get channel ID where threads will be created
4. Create webhook URL for the channel

### 2. MongoDB Atlas Setup

1. Create MongoDB Atlas account (free tier)
2. Enable Data API
3. Get API URL and create API key
4. Create database (e.g., "dzajdrop")

### 3. Cloudflare Setup

1. Deploy worker: `npm run deploy:worker`
2. Deploy frontend: `npm run deploy:frontend`
3. Configure Cloudflare Access for security
4. Set up KV namespace for caching

### 4. Security Configuration

- Set up Cloudflare Access rules
- Configure JWT validation
- Add rate limiting
- Set CORS policies
