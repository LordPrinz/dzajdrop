export interface Env {
  // Discord Configuration
  DISCORD_BOT_TOKEN: string;
  DISCORD_WEBHOOK_URL: string;
  DISCORD_THREAD_CHANNEL_ID: string;

  // MongoDB Configuration
  MONGODB_URI: string;
  MONGODB_DATABASE: string;
  MONGODB_DATA_API_URL: string;
  MONGODB_DATA_API_KEY: string;
  MONGODB_CLUSTER: string;

  // Cloudflare Access Configuration
  CLOUDFLARE_ACCESS_AUD: string;
  CLOUDFLARE_ACCESS_TEAM_DOMAIN: string;

  // Environment
  ENVIRONMENT: string;

  // Frontend URL for redirects
  FRONTEND_URL?: string;

  // KV Namespace (optional for simple testing)
  CACHE_KV?: KVNamespace;
}

export interface CloudflareAccessJWT {
  aud: string;
  email: string;
  exp: number;
  iat: number;
  iss: string;
  sub: string;
  type: string;
  identity_nonce: string;
  custom?: Record<string, any>;
}
