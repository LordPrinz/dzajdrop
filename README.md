# Dzajdrop

Serverless file drop application using Discord as storage.

## Architecture

- **Frontend**: React + TypeScript on Cloudflare Pages
- **Backend**: Cloudflare Workers with TypeScript
- **Database**: MongoDB Atlas (Data API)
- **Storage**: Discord (private server + channels/threads)
- **Security**: Cloudflare Access (JWT/SSO)

## Structure

```
apps/
├── frontend/     # React frontend (Cloudflare Pages)
├── api-worker/   # Cloudflare Workers API
└── admin/        # Admin panel
packages/
└── shared/       # Shared utilities and types
```

## Development

### Prerequisites

- Node.js 18+
- npm 9+
- Cloudflare CLI (wrangler)

### Setup

```bash
npm install
npm run dev
```

### Environment Variables

See individual app directories for specific environment variable requirements.

## Deployment

```bash
# Deploy frontend
npm run deploy:frontend

# Deploy API worker
npm run deploy:worker

# Deploy admin panel
npm run deploy:admin
```

## Features

- File chunking (8 MiB chunks)
- Direct download from Discord CDN
- Link expiration and password protection
- Progress tracking for uploads/downloads
- SHA256 verification
- Cloudflare Access integration
