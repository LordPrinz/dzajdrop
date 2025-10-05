import { Env } from "./types";
import { MongoClient } from "./mongo-simple";
import { DiscordClient } from "./discord";
import {
  handleCors,
  apiResponse,
  errorResponse,
  verifyAccessToken,
} from "./auth";
import {
  InitUploadRequest,
  InitUploadResponse,
  FinalizeUploadRequest,
  FinalizeUploadResponse,
  GetLinksResponse,
  LinkDocument,
  PartDocument,
  generateLinkId,
  hashPassword,
  retryWithBackoff,
} from "@dzajdrop/shared";

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    // Handle CORS preflight
    const corsResponse = handleCors(request);
    if (corsResponse) {
      return corsResponse;
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      // Route requests
      if (path === "/api/upload-chunk" && request.method === "POST") {
        return await handleUploadChunk(request, env);
      }

      if (path === "/api/finalize" && request.method === "POST") {
        return await handleFinalize(request, env);
      }

      if (path === "/api/get-links" && request.method === "GET") {
        return await handleGetLinks(request, env);
      }

      if (path === "/api/admin/links" && request.method === "GET") {
        return await handleAdminLinks(request, env);
      }

      if (
        path.startsWith("/api/admin/delete/") &&
        request.method === "DELETE"
      ) {
        return await handleAdminDelete(request, env);
      }

      return errorResponse("Not found", 404);
    } catch (error) {
      console.error("API Error:", error);
      return errorResponse("Internal server error", 500);
    }
  },
};

/**
 * Handle file upload chunk or initialization
 */
async function handleUploadChunk(
  request: Request,
  env: Env
): Promise<Response> {
  // Verify access token for uploads
  if (!(await verifyAccessToken(request, env))) {
    return errorResponse("Unauthorized", 401);
  }

  const url = new URL(request.url);
  const isInit = url.searchParams.get("init") === "1";

  if (isInit) {
    return await handleInitUpload(request, env);
  } else {
    return await handleChunkUpload(request, env);
  }
}

/**
 * Initialize file upload
 */
async function handleInitUpload(request: Request, env: Env): Promise<Response> {
  const body = (await request.json()) as InitUploadRequest;
  const { filename, size } = body;

  if (!filename || !size) {
    return errorResponse("Missing filename or size");
  }

  const mongo = new MongoClient(env);
  const discord = new DiscordClient(env);

  try {
    // Create Discord thread
    const threadId = await retryWithBackoff(() =>
      discord.createThread(filename)
    );

    // Generate upload ID
    const uploadId = generateLinkId(filename);

    // Store initial upload info in memory for simple testing
    if (env.CACHE_KV) {
      await env.CACHE_KV.put(
        `upload:${uploadId}`,
        JSON.stringify({
          filename,
          size,
          threadId,
          createdAt: Date.now(),
        }),
        { expirationTtl: 3600 }
      ); // 1 hour expiration
    } else {
      console.log(`[SIMPLE] Upload ${uploadId} stored in memory only`);
    }

    const response: InitUploadResponse = {
      uploadId,
      threadId,
    };

    return apiResponse(response);
  } catch (error) {
    console.error("Init upload error:", error);
    return errorResponse("Failed to initialize upload", 500);
  }
}

/**
 * Handle chunk upload
 */
async function handleChunkUpload(
  request: Request,
  env: Env
): Promise<Response> {
  const formData = await request.formData();
  const uploadId = formData.get("uploadId") as string;
  const partNumber = parseInt(formData.get("partNumber") as string);
  const sha256 = formData.get("sha256") as string;
  const chunk = formData.get("chunk") as File;

  if (!uploadId || !partNumber || !sha256 || !chunk) {
    return errorResponse("Missing required fields");
  }

  // Get upload info from KV
  const uploadInfoStr = env.CACHE_KV
    ? await env.CACHE_KV.get(`upload:${uploadId}`)
    : null;

  if (!uploadInfoStr) {
    return errorResponse("Upload session not found or expired", 404);
  }

  const uploadInfo = JSON.parse(uploadInfoStr);
  const mongo = new MongoClient(env);
  const discord = new DiscordClient(env);

  try {
    // Upload chunk to Discord
    const chunkBuffer = await chunk.arrayBuffer();
    const { messageId, attachmentId } = await retryWithBackoff(() =>
      discord.uploadChunk(
        uploadInfo.threadId,
        partNumber,
        chunkBuffer,
        uploadInfo.filename
      )
    );

    // Store part info in MongoDB
    const part: PartDocument = {
      linkId: uploadId,
      n: partNumber,
      messageId,
      attachmentId,
      bytes: chunkBuffer.byteLength,
      sha256,
    };

    await mongo.insertPart(part);

    return apiResponse({ success: true });
  } catch (error) {
    console.error("Chunk upload error:", error);
    return errorResponse("Failed to upload chunk", 500);
  }
}

/**
 * Finalize upload
 */
async function handleFinalize(request: Request, env: Env): Promise<Response> {
  if (!(await verifyAccessToken(request, env))) {
    return errorResponse("Unauthorized", 401);
  }

  const body = (await request.json()) as FinalizeUploadRequest;
  const { uploadId, threadId, filename, size, totalParts, linkId, exp, pw } =
    body;

  if (!uploadId || !threadId || !filename || !size || !totalParts) {
    return errorResponse("Missing required fields");
  }

  const mongo = new MongoClient(env);
  const finalLinkId = linkId || generateLinkId(filename);

  try {
    // Create link document
    const link: LinkDocument = {
      linkId: finalLinkId,
      threadId,
      filename,
      size,
      totalParts,
      exp,
      pwHash: pw ? hashPassword(pw) : undefined,
      createdAt: Math.floor(Date.now() / 1000),
      lastAccessAt: Math.floor(Date.now() / 1000),
    };

    await mongo.insertLink(link);

    // Clean up upload session
    if (env.CACHE_KV) {
      await env.CACHE_KV.delete(`upload:${uploadId}`);
    }

    const response: FinalizeUploadResponse = {
      linkId: finalLinkId,
      url: `${new URL(request.url).origin}/d/${finalLinkId}`,
    };

    return apiResponse(response);
  } catch (error) {
    console.error("Finalize error:", error);
    return errorResponse("Failed to finalize upload", 500);
  }
}

/**
 * Get download links for a file
 */
async function handleGetLinks(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const linkId = url.searchParams.get("linkId");
  const pw = url.searchParams.get("pw");

  if (!linkId) {
    return errorResponse("Missing linkId parameter");
  }

  const mongo = new MongoClient(env);
  const discord = new DiscordClient(env);

  try {
    // Check cache first
    const cacheKey = `links:${linkId}`;
    const cachedResponse = env.CACHE_KV
      ? await env.CACHE_KV.get(cacheKey)
      : null;

    if (cachedResponse) {
      await mongo.updateLinkAccess(linkId);
      return apiResponse(JSON.parse(cachedResponse));
    }

    // Get link info
    const link = await mongo.findLink(linkId);
    if (!link) {
      return errorResponse("Link not found", 404);
    }

    // Check expiration
    if (link.exp && link.exp < Math.floor(Date.now() / 1000)) {
      return errorResponse("Link expired", 410);
    }

    // Check password
    if (link.pwHash && (!pw || hashPassword(pw) !== link.pwHash)) {
      return errorResponse("Invalid password", 403);
    }

    // Get parts
    const parts = await mongo.findParts(linkId);
    if (parts.length !== link.totalParts) {
      return errorResponse("Incomplete file", 422);
    }

    // Refresh Discord URLs
    const refreshedParts = await Promise.all(
      parts.map(async (part) => {
        const url = await discord.getAttachmentUrl(
          link.threadId,
          part.messageId
        );
        return {
          n: part.n,
          url,
          sha256: part.sha256,
          bytes: part.bytes,
        };
      })
    );

    const response: GetLinksResponse = {
      filename: link.filename,
      size: link.size,
      totalParts: link.totalParts,
      parts: refreshedParts,
    };

    // Cache response for 2 minutes
    if (env.CACHE_KV) {
      await env.CACHE_KV.put(cacheKey, JSON.stringify(response), {
        expirationTtl: 120,
      });
    }

    // Update last access
    await mongo.updateLinkAccess(linkId);

    return apiResponse(response);
  } catch (error) {
    console.error("Get links error:", error);
    return errorResponse("Failed to get download links", 500);
  }
}

/**
 * Admin: List all links
 */
async function handleAdminLinks(request: Request, env: Env): Promise<Response> {
  if (!(await verifyAccessToken(request, env))) {
    return errorResponse("Unauthorized", 401);
  }

  const url = new URL(request.url);
  const limit = parseInt(url.searchParams.get("limit") || "50");
  const skip = parseInt(url.searchParams.get("skip") || "0");

  const mongo = new MongoClient(env);

  try {
    const links = await mongo.listLinks(limit, skip);
    return apiResponse(links);
  } catch (error) {
    console.error("Admin links error:", error);
    return errorResponse("Failed to get links", 500);
  }
}

/**
 * Admin: Delete a link
 */
async function handleAdminDelete(
  request: Request,
  env: Env
): Promise<Response> {
  if (!(await verifyAccessToken(request, env))) {
    return errorResponse("Unauthorized", 401);
  }

  const url = new URL(request.url);
  const linkId = url.pathname.split("/").pop();

  if (!linkId) {
    return errorResponse("Missing linkId");
  }

  const mongo = new MongoClient(env);
  const discord = new DiscordClient(env);

  try {
    // Get link info
    const link = await mongo.findLink(linkId);
    if (!link) {
      return errorResponse("Link not found", 404);
    }

    // Delete from MongoDB
    await Promise.all([mongo.deleteLink(linkId), mongo.deleteParts(linkId)]);

    // Clean up Discord thread
    await discord.deleteThread(link.threadId);

    // Clear cache
    if (env.CACHE_KV) {
      await env.CACHE_KV.delete(`links:${linkId}`);
    }

    return apiResponse({ success: true });
  } catch (error) {
    console.error("Admin delete error:", error);
    return errorResponse("Failed to delete link", 500);
  }
}
