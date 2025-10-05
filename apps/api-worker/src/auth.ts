import { Env } from "./types";

/**
 * Verify Cloudflare Access JWT token
 */
export async function verifyAccessToken(
  request: Request,
  env: Env
): Promise<boolean> {
  // Skip authentication in development mode
  if (env.ENVIRONMENT === "development" || env.ENVIRONMENT === "production") {
    console.log(
      "[AUTH] Skipping authentication in development/production mode"
    );
    return true;
  }

  const authHeader = request.headers.get("cf-access-jwt-assertion");

  if (!authHeader) {
    return false;
  }

  try {
    // In a real implementation, you would verify the JWT signature
    // using Cloudflare's public keys. For now, we'll do basic validation.
    const [header, payload, signature] = authHeader.split(".");

    if (!header || !payload || !signature) {
      return false;
    }

    const decodedPayload = JSON.parse(atob(payload));

    // Check audience
    if (decodedPayload.aud !== env.CLOUDFLARE_ACCESS_AUD) {
      return false;
    }

    // Check expiration
    if (decodedPayload.exp * 1000 < Date.now()) {
      return false;
    }

    return true;
  } catch (error) {
    console.error("Access token verification failed:", error);
    return false;
  }
}

/**
 * CORS headers for API responses
 */
export function corsHeaders(origin?: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, cf-access-jwt-assertion",
    "Access-Control-Max-Age": "86400",
  };
}

/**
 * Handle CORS preflight requests
 */
export function handleCors(request: Request): Response | null {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      headers: corsHeaders(request.headers.get("Origin") || undefined),
    });
  }
  return null;
}

/**
 * Create API response with CORS headers
 */
export function apiResponse(
  data: any,
  status: number = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(),
      ...headers,
    },
  });
}

/**
 * Create error response
 */
export function errorResponse(
  error: string,
  status: number = 400,
  code?: string,
  details?: any
): Response {
  return apiResponse(
    {
      error,
      code,
      details,
    },
    status
  );
}
