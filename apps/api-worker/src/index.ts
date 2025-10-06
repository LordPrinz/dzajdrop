import { Env } from "./types";
import { MongoClient } from "./mongo-kv";
import { DiscordClient } from "./discord";
import {
  handleCors,
  apiResponse,
  errorResponse,
  verifyAccessToken,
  corsHeaders,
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
  CHUNK_SIZE,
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

      if (path.startsWith("/d/") && request.method === "GET") {
        return await handleDownload(request, env);
      }

      // File joiner tool
      if (
        (path === "/joiner" || path === "/join") &&
        request.method === "GET"
      ) {
        return await handleFileJoiner(request, env);
      }

      if (path === "/api/admin/links" && request.method === "GET") {
        return await handleAdminLinks(request, env);
      }

      if (path === "/api/debug/kv" && request.method === "GET") {
        return await handleDebugKV(request, env);
      }

      if (path === "/api/repair/parts" && request.method === "POST") {
        return await handleRepairParts(request, env);
      }

      if (path === "/api/debug/clear-parts" && request.method === "POST") {
        return await handleClearParts(request, env);
      }

      if (path === "/api/check-linkid" && request.method === "GET") {
        return await handleCheckLinkId(request, env);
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
    const totalParts = Math.ceil(size / CHUNK_SIZE);

    if (env.CACHE_KV) {
      await env.CACHE_KV.put(
        `upload:${uploadId}`,
        JSON.stringify({
          filename,
          size,
          threadId,
          totalParts,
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
        uploadInfo.filename,
        uploadInfo.totalParts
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
  const finalLinkId = linkId || uploadId; // Use uploadId instead of generating new one

  try {
    // Check if custom linkId already exists
    if (linkId && linkId !== uploadId) {
      const existingLink = await mongo.findLink(linkId);
      if (existingLink) {
        return errorResponse(
          `Link ID "${linkId}" already exists. Please choose a different one.`,
          409
        );
      }
      await mongo.updatePartsLinkId(uploadId, finalLinkId);
    }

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
      url: `${
        env.FRONTEND_URL || new URL(request.url).origin
      }/d/${finalLinkId}`,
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

    // Try to get URLs from long-term cache first (6 hours)
    const urlCacheKey = `urls:${linkId}`;
    const cachedUrls = env.CACHE_KV
      ? await env.CACHE_KV.get(urlCacheKey)
      : null;

    let responseParts;

    if (cachedUrls) {
      // Use cached URLs but validate they're still fresh
      const cachedParts = JSON.parse(cachedUrls);

      // Check if any URL might be expired (simple heuristic)
      const firstUrl = cachedParts[0]?.url;
      if (firstUrl && firstUrl.includes("cdn.discordapp.com")) {
        // Test first URL to see if cache is still valid
        try {
          const testResponse = await fetch(firstUrl, { method: "HEAD" });
          if (testResponse.ok) {
            responseParts = cachedParts;
            console.log(`[GET-LINKS] Using cached URLs for ${linkId}`);
          } else {
            throw new Error("Cached URLs expired");
          }
        } catch (error) {
          console.log(
            `[GET-LINKS] Cached URLs expired, refreshing for ${linkId}`
          );
          // Fall through to refresh
        }
      } else {
        responseParts = cachedParts;
        console.log(`[GET-LINKS] Using cached URLs for ${linkId}`);
      }
    }

    if (!responseParts) {
      // Refresh URLs from Discord (with rate limiting protection)
      try {
        console.log(`[GET-LINKS] Refreshing URLs from Discord for ${linkId}`);

        // Add delay to avoid rate limiting
        await new Promise((resolve) => setTimeout(resolve, 1000));

        responseParts = await Promise.all(
          parts.map(async (part, index) => {
            // Stagger requests to avoid rate limiting
            if (index > 0) {
              await new Promise((resolve) => setTimeout(resolve, 500 * index));
            }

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

        // Cache URLs for 1 hour (Discord CDN expires faster)
        if (env.CACHE_KV) {
          await env.CACHE_KV.put(urlCacheKey, JSON.stringify(responseParts), {
            expirationTtl: 60 * 60, // 1 hour instead of 6
          });
        }
      } catch (error) {
        const err = error as Error;
        console.error(`[GET-LINKS] Failed to refresh URLs: ${err.message}`);
        // Fallback to constructed URLs (might be expired)
        responseParts = parts.map((part) => ({
          n: part.n,
          url: `https://cdn.discordapp.com/attachments/${link.threadId}/${part.attachmentId}/${link.filename}.part${part.n}`,
          sha256: part.sha256,
          bytes: part.bytes,
        }));
      }
    }

    const response: GetLinksResponse = {
      filename: link.filename,
      size: link.size,
      totalParts: link.totalParts,
      parts: responseParts,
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
    const err = error as Error;
    console.error("Error details:", {
      message: err.message,
      stack: err.stack,
      linkId: url.searchParams.get("linkId"),
    });
    return errorResponse(`Failed to get download links: ${err.message}`, 500);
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

/**
 * File Joiner Tool - allows users to combine .part files
 */
async function handleFileJoiner(request: Request, env: Env): Promise<Response> {
  const fileJoinerHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>File Joiner - Dzajdrop</title>
        <style>
            body { font-family: Arial, sans-serif; max-width: 800px; margin: 50px auto; padding: 20px; }
            .container { border: 1px solid #ddd; padding: 40px; border-radius: 8px; }
            .drop-zone { 
                border: 2px dashed #ccc; 
                border-radius: 8px; 
                padding: 40px; 
                text-align: center; 
                margin: 20px 0;
                transition: border-color 0.3s;
            }
            .drop-zone.dragover { border-color: #007bff; background-color: #f8f9fa; }
            .file-list { margin: 20px 0; }
            .file-item { 
                display: flex; 
                justify-content: space-between; 
                align-items: center;
                padding: 10px; 
                border: 1px solid #eee; 
                margin: 5px 0; 
                border-radius: 4px;
            }
            .file-item.error { border-color: #dc3545; background-color: #f8d7da; }
            .btn { 
                background: #007bff; 
                color: white; 
                padding: 12px 24px; 
                border: none; 
                border-radius: 4px; 
                cursor: pointer; 
                font-size: 16px;
                margin: 5px;
            }
            .btn:hover { background: #0056b3; }
            .btn:disabled { background: #6c757d; cursor: not-allowed; }
            .btn-danger { background: #dc3545; }
            .btn-danger:hover { background: #c82333; }
            .progress { 
                background: #f8f9fa; 
                border-radius: 4px; 
                margin: 10px 0;
                overflow: hidden;
            }
            .progress-bar { 
                background: #007bff; 
                height: 20px; 
                transition: width 0.3s;
                display: flex;
                align-items: center;
                justify-content: center;
                color: white;
                font-size: 12px;
            }
            .info { color: #666; font-size: 14px; margin: 10px 0; }
            .warning { color: #856404; background: #fff3cd; padding: 10px; border-radius: 4px; margin: 10px 0; }
        </style>
    </head>
    <body>
        <div class="container">
            <h1>File Joiner - Dzajdrop</h1>
            <p>Combine multiple .part files into one complete file. Drop or select all parts of your file.</p>
            
            <div class="drop-zone" id="dropZone">
                <p>📁 Drop .part files here or click to select</p>
                <input type="file" id="fileInput" multiple accept=".part1,.part2,.part3,.part4,.part5,.part6,.part7,.part8,.part9,.part10" style="display: none;">
                <button class="btn" onclick="document.getElementById('fileInput').click()">Select Files</button>
            </div>
            
            <div class="file-list" id="fileList"></div>
            
            <div id="controls" style="display: none;">
                <button class="btn" id="joinBtn" onclick="joinFiles()">Join Files</button>
                <button class="btn btn-danger" onclick="clearFiles()">Clear All</button>
            </div>
            
            <div id="progress" style="display: none;">
                <div class="progress">
                    <div class="progress-bar" id="progressBar">0%</div>
                </div>
                <div class="info" id="progressText">Preparing...</div>
            </div>
            
            <div class="warning">
                <strong>Note:</strong> This tool works entirely in your browser. Files are not uploaded anywhere - they're processed locally on your device.
                <br><br>
                <span id="browserSupport"></span>
            </div>
        </div>
        
        <script>
            let selectedFiles = new Map();
            
            // Check browser support
            document.addEventListener('DOMContentLoaded', () => {
                const supportEl = document.getElementById('browserSupport');
                if ('showSaveFilePicker' in window) {
                    supportEl.innerHTML = '✅ <strong>Advanced mode:</strong> Your browser supports streaming directly to disk (no memory limit)';
                    supportEl.style.color = '#155724';
                } else {
                    supportEl.innerHTML = '⚠️ <strong>Compatibility mode:</strong> Files will be combined in memory first (limited by available RAM)';
                    supportEl.style.color = '#856404';
                }
            });
            
            // Drag and drop handlers
            const dropZone = document.getElementById('dropZone');
            const fileInput = document.getElementById('fileInput');
            
            dropZone.addEventListener('dragover', (e) => {
                e.preventDefault();
                dropZone.classList.add('dragover');
            });
            
            dropZone.addEventListener('dragleave', () => {
                dropZone.classList.remove('dragover');
            });
            
            dropZone.addEventListener('drop', (e) => {
                e.preventDefault();
                dropZone.classList.remove('dragover');
                handleFiles(e.dataTransfer.files);
            });
            
            dropZone.addEventListener('click', () => {
                fileInput.click();
            });
            
            fileInput.addEventListener('change', (e) => {
                handleFiles(e.target.files);
            });
            
            function handleFiles(files) {
                for (let file of files) {
                    // Extract part number from filename
                    const match = file.name.match(/\\.part(\\d+)$/);
                    if (match) {
                        const partNumber = parseInt(match[1]);
                        selectedFiles.set(partNumber, file);
                    } else {
                        // Try to detect if it might be a part file without extension
                        if (file.name.includes('part') || confirm(\`"\${file.name}" doesn't look like a part file. Add it anyway?\`)) {
                            // Guess part number or ask user
                            const partNumber = selectedFiles.size + 1;
                            selectedFiles.set(partNumber, file);
                        }
                    }
                }
                updateFileList();
            }
            
            function updateFileList() {
                const fileList = document.getElementById('fileList');
                const controls = document.getElementById('controls');
                
                if (selectedFiles.size === 0) {
                    fileList.innerHTML = '';
                    controls.style.display = 'none';
                    return;
                }
                
                // Sort by part number
                const sortedParts = Array.from(selectedFiles.entries()).sort((a, b) => a[0] - b[0]);
                
                fileList.innerHTML = '<h3>Selected Files:</h3>' + sortedParts.map(([partNum, file]) => {
                    const sizeFormatted = (file.size / 1024 / 1024).toFixed(2);
                    return \`
                        <div class="file-item">
                            <span>📄 Part \${partNum}: \${file.name} (\${sizeFormatted} MB)</span>
                            <button class="btn btn-danger" style="padding: 5px 10px; font-size: 12px;" onclick="removeFile(\${partNum})">Remove</button>
                        </div>
                    \`;
                }).join('');
                
                // Check for missing parts
                const maxPart = Math.max(...selectedFiles.keys());
                const missingParts = [];
                for (let i = 1; i <= maxPart; i++) {
                    if (!selectedFiles.has(i)) {
                        missingParts.push(i);
                    }
                }
                
                if (missingParts.length > 0) {
                    fileList.innerHTML += \`
                        <div class="file-item error">
                            <span>⚠️ Missing parts: \${missingParts.join(', ')}</span>
                        </div>
                    \`;
                }
                
                controls.style.display = 'block';
                
                // Show total size
                const totalSize = Array.from(selectedFiles.values()).reduce((sum, file) => sum + file.size, 0);
                fileList.innerHTML += \`<div class="info">Total size: \${(totalSize / 1024 / 1024).toFixed(2)} MB</div>\`;
            }
            
            function removeFile(partNumber) {
                selectedFiles.delete(partNumber);
                updateFileList();
            }
            
            function clearFiles() {
                selectedFiles.clear();
                updateFileList();
                document.getElementById('fileInput').value = '';
            }
            
            async function joinFiles() {
                if (selectedFiles.size === 0) {
                    alert('No files selected');
                    return;
                }
                
                const progress = document.getElementById('progress');
                const progressBar = document.getElementById('progressBar');
                const progressText = document.getElementById('progressText');
                const joinBtn = document.getElementById('joinBtn');
                
                progress.style.display = 'block';
                joinBtn.disabled = true;
                
                try {
                    // Sort files by part number
                    const sortedParts = Array.from(selectedFiles.entries()).sort((a, b) => a[0] - b[0]);
                    
                    // Generate filename (remove .part1 from first file if present)
                    const firstName = sortedParts[0][1].name;
                    const cleanName = firstName.replace(/\\.part\\d+$/, '');
                    
                    // Try File System Access API first (Chrome/Edge)
                    if ('showSaveFilePicker' in window) {
                        await joinFilesStreaming(sortedParts, cleanName, progressBar, progressText);
                    } else {
                        // Fallback to in-memory method
                        await joinFilesInMemory(sortedParts, cleanName, progressBar, progressText);
                    }
                    
                    progressText.textContent = 'Download completed!';
                    progressBar.style.width = '100%';
                    progressBar.textContent = '100%';
                    
                    // Clean up
                    setTimeout(() => {
                        progress.style.display = 'none';
                        joinBtn.disabled = false;
                    }, 2000);
                    
                } catch (error) {
                    console.error('Join error:', error);
                    alert('Error joining files: ' + error.message);
                    progress.style.display = 'none';
                    joinBtn.disabled = false;
                }
            }
            
            // Streaming method using File System Access API
            async function joinFilesStreaming(sortedParts, filename, progressBar, progressText) {
                try {
                    // User picks save location  
                    // Extract clean extension (only common file extensions)
                    const cleanFilename = filename.replace(/\s*\(\d+\)\s*/, ''); // Remove (1), (2) etc.
                    const knownExtensions = ['.dmg', '.zip', '.pdf', '.jpg', '.png', '.mp4', '.avi', '.exe', '.app', '.deb', '.rpm', '.tar', '.gz', '.7z', '.rar', '.iso'];
                    let fileExtension = '';
                    
                    for (const ext of knownExtensions) {
                        if (cleanFilename.toLowerCase().endsWith(ext)) {
                            fileExtension = ext;
                            break;
                        }
                    }
                    
                    const handle = await window.showSaveFilePicker({
                        suggestedName: filename,
                        types: [{ 
                            description: 'All Files', 
                            accept: fileExtension ? { '*/*': [fileExtension] } : { '*/*': [] }
                        }]
                    });
                    
                    const stream = await handle.createWritable();
                    
                    try {
                        for (let i = 0; i < sortedParts.length; i++) {
                            const [partNum, file] = sortedParts[i];
                            progressText.textContent = \`Writing part \${i + 1}/\${sortedParts.length} to disk...\`;
                            progressBar.style.width = \`\${(i / sortedParts.length) * 90}%\`;
                            progressBar.textContent = \`\${Math.round((i / sortedParts.length) * 90)}%\`;
                            
                            // Stream file directly to disk
                            await file.stream().pipeTo(stream, { preventClose: true });
                        }
                    } finally {
                        await stream.close();
                    }
                    
                } catch (error) {
                    if (error.name === 'AbortError') {
                        throw new Error('User cancelled file save');
                    }
                    throw error;
                }
            }
            
            // Fallback method for older browsers
            async function joinFilesInMemory(sortedParts, filename, progressBar, progressText) {
                progressText.textContent = 'Reading file parts into memory...';
                progressBar.style.width = '10%';
                progressBar.textContent = '10%';
                
                // Read all files as array buffers
                const buffers = [];
                for (let i = 0; i < sortedParts.length; i++) {
                    const [partNum, file] = sortedParts[i];
                    progressText.textContent = \`Reading part \${i + 1}/\${sortedParts.length}...\`;
                    progressBar.style.width = \`\${20 + (i / sortedParts.length) * 60}%\`;
                    progressBar.textContent = \`\${Math.round(20 + (i / sortedParts.length) * 60)}%\`;
                    
                    const buffer = await file.arrayBuffer();
                    buffers.push(buffer);
                }
                
                progressText.textContent = 'Combining files...';
                progressBar.style.width = '85%';
                progressBar.textContent = '85%';
                
                // Combine all buffers
                const combinedBlob = new Blob(buffers);
                
                progressText.textContent = 'Preparing download...';
                progressBar.style.width = '95%';
                progressBar.textContent = '95%';
                
                // Create download
                const url = URL.createObjectURL(combinedBlob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                
                // Clean up
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
        </script>
    </body>
    </html>`;

  return new Response(fileJoinerHtml, {
    headers: {
      "Content-Type": "text/html",
      ...corsHeaders(),
    },
  });
}

/**
 * Download page
 */
async function handleDownload(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const linkId = url.pathname.split("/").pop();
  const redirectToFrontend = url.searchParams.get("redirect") === "true";

  if (!linkId) {
    return errorResponse("Missing linkId", 404);
  }

  // Option to redirect to frontend instead of showing download page
  if (redirectToFrontend) {
    const frontendUrl =
      env.FRONTEND_URL || "https://38edc4ee.dzajdrop.pages.dev";
    return Response.redirect(`${frontendUrl}/d/${linkId}${url.search}`, 302);
  }

  const mongo = new MongoClient(env);

  try {
    // Get link info
    const link = await mongo.findLink(linkId);
    if (!link) {
      return new Response("File not found", { status: 404 });
    }

    // Check expiration
    if (link.exp && link.exp < Math.floor(Date.now() / 1000)) {
      return new Response("File expired", { status: 410 });
    }

    // Generate download page HTML
    const downloadPageHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Download ${link.filename} - Dzajdrop</title>
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }
            
            body { 
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                background: #f8f9fa;
                color: #202124;
                line-height: 1.5;
            }
            
            .container {
                max-width: 600px;
                margin: 0 auto;
                padding: 20px;
            }
            
            .header {
                text-align: center;
                margin-bottom: 40px;
            }
            
            .header h1 {
                font-size: 32px;
                font-weight: 600;
                color: #202124;
                margin-bottom: 8px;
            }
            
            .header p {
                font-size: 16px;
                color: #5f6368;
            }
            
            .download-card {
                background: white;
                padding: 60px 40px;
                border-radius: 16px;
                text-align: center;
                border: 1px solid #e1e5e9;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
                margin-bottom: 20px;
            }
            
            .download-icon {
                margin-bottom: 20px;
            }
            
            .file-info h2 {
                font-size: 20px;
                font-weight: 500;
                color: #202124;
                margin-bottom: 8px;
                word-break: break-word;
            }
            
            .file-size {
                font-size: 14px;
                color: #5f6368;
                margin-bottom: 24px;
            }
            
            .download-btn {
                background: linear-gradient(135deg, #4285f4, #34a853);
                color: white;
                padding: 12px 32px;
                border: none;
                border-radius: 8px;
                cursor: pointer;
                font-size: 16px;
                font-weight: 500;
                transition: all 0.2s ease;
                box-shadow: 0 2px 8px rgba(66, 133, 244, 0.3);
            }
            
            .download-btn:hover {
                transform: translateY(-1px);
                box-shadow: 0 4px 12px rgba(66, 133, 244, 0.4);
            }
            
            .download-btn:disabled {
                background: #f1f3f4;
                color: #9aa0a6;
                cursor: not-allowed;
                transform: none;
                box-shadow: none;
            }
            
            .password-form {
                margin: 24px 0;
                padding: 20px;
                background: #f8f9fa;
                border-radius: 8px;
                border: 1px solid #e1e5e9;
            }
            
            .password-form p {
                margin-bottom: 16px;
                color: #5f6368;
                font-size: 14px;
            }
            
            .password-input {
                width: 100%;
                max-width: 300px;
                padding: 12px;
                border: 1px solid #dadce0;
                border-radius: 8px;
                font-size: 14px;
                margin-bottom: 16px;
                outline: none;
                transition: border-color 0.2s ease;
            }
            
            .password-input:focus {
                border-color: #4285f4;
            }
            
            .error-message {
                background: #fce8e6;
                color: #d93025;
                padding: 12px 16px;
                border-radius: 8px;
                margin-bottom: 20px;
                border: 1px solid #f9a398;
                font-size: 14px;
            }
            
            .manual-download {
                text-align: left;
                margin: 20px 0;
            }
            
            .manual-download a {
                display: inline-block;
                color: #4285f4;
                text-decoration: none;
                padding: 8px 12px;
                border-radius: 6px;
                transition: background-color 0.2s ease;
                margin: 4px 0;
            }
            
            .manual-download a:hover {
                background: #f8f9ff;
                text-decoration: underline;
            }
            
            .info-text {
                color: #5f6368;
                font-size: 14px;
                margin: 20px 0;
                line-height: 1.6;
            }
            
            .joiner-link {
                display: inline-block;
                background: #f8f9fa;
                color: #5f6368;
                padding: 12px 24px;
                border-radius: 8px;
                text-decoration: none;
                border: 1px solid #dadce0;
                font-weight: 500;
                transition: all 0.2s ease;
                margin-top: 16px;
            }
            
            .joiner-link:hover {
                background: #f1f3f4;
                border-color: #4285f4;
                color: #4285f4;
            }
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <h1>Dzajdrop</h1>
                <p>Secure file sharing via Discord storage</p>
            </div>
            
            <div class="download-card">
                <div class="download-icon">
                    <img 
                        src="data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHZpZXdCb3g9IjAgMCA2MCA2MCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0iY2xvdWRHcmFkaWVudCIgeDE9IjAlIiB5MT0iMCUiIHgyPSIxMDAlIiB5Mj0iMTAwJSI+CjxzdG9wIG9mZnNldD0iMCUiIHN0b3AtY29sb3I9IiM0Mjg1RjQiIC8+CjxzdG9wIG9mZnNldD0iMTAwJSIgc3RvcC1jb2xvcj0iIzM0QTg1MyIgLz4KPC9saW5lYXJHcmFkaWVudD4KPC9kZWZzPgo8Y2lyY2xlIGN4PSIzMCIgY3k9IjMwIiByPSIyOCIgZmlsbD0idXJsKCNjbG91ZEdyYWRpZW50KSIgb3BhY2l0eT0iMC4xIiAvPgo8cGF0aCBkPSJNMzAgMTBWNDBNMzAgMTBMMjQgMTZNMzAgMTBMMzYgMTYiIHN0cm9rZT0iIzQyODVGNCIgc3Ryb2tlLXdpZHRoPSIzIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIC8+CjxyZWN0IHg9IjI2IiB5PSIzNiIgd2lkdGg9IjgiIGhlaWdodD0iNiIgcng9IjIiIGZpbGw9IiMzNEE4NTMiIG9wYWNpdHk9IjAuOCIgLz4KPC9zdmc+"
                        alt="Download" 
                        width="60" 
                        height="60" 
                        style="filter: drop-shadow(0 2px 4px rgba(66, 133, 244, 0.2)); opacity: 0.9;"
                    />
                </div>
                
                <div class="file-info">
                    <h2 id="filename-display" title="${link.filename}">${
      link.filename
    }</h2>
                    <p class="file-size">${(link.size / 1024 / 1024).toFixed(
                      2
                    )} MB • ${link.totalParts} ${
      link.totalParts === 1 ? "part" : "parts"
    }</p>
                    
                    ${
                      link.pwHash
                        ? `
                    <div class="password-form">
                        <p>🔒 This file is password protected</p>
                        <input type="password" id="password-input" class="password-input" placeholder="Enter password">
                        <br>
                        <button onclick="downloadWithPassword()" class="download-btn">Download</button>
                    </div>
                    `
                        : `
                    <button onclick="downloadFile()" class="download-btn">Download File</button>
                    `
                    }
                </div>
            </div>
        </div>
        
        <script>
            const linkId = '${linkId}';
            
            // Function to truncate long filenames
            function truncateFilename(filename, maxLength = 50) {
                if (filename.length <= maxLength) return filename;
                
                const lastDotIndex = filename.lastIndexOf('.');
                if (lastDotIndex === -1) {
                    return filename.substring(0, maxLength - 3) + '...';
                }
                
                const name = filename.substring(0, lastDotIndex);
                const extension = filename.substring(lastDotIndex);
                const maxNameLength = maxLength - extension.length - 3; // 3 for '...'
                
                if (maxNameLength <= 0) {
                    return '...' + extension;
                }
                
                return name.substring(0, maxNameLength) + '...' + extension;
            }
            
            // Truncate filename on page load
            document.addEventListener('DOMContentLoaded', function() {
                const filenameEl = document.getElementById('filename-display');
                if (filenameEl) {
                    const originalName = filenameEl.textContent;
                    filenameEl.textContent = truncateFilename(originalName, 60);
                }
            });
            
            async function downloadFile(password = '') {
                try {
                    const apiUrl = '/api/get-links?linkId=' + linkId + (password ? '&pw=' + encodeURIComponent(password) : '');
                    const response = await fetch(apiUrl);
                    
                    if (!response.ok) {
                        const error = await response.json();
                        alert('Error: ' + error.error);
                        return;
                    }
                    
                    const data = await response.json();
                    
                    // Update UI
                    const btn = document.querySelector('.download-btn');
                    const originalText = btn.textContent;
                    btn.disabled = true;
                    
                    try {
                        if (data.parts.length === 1) {
                            // Single part - try direct download
                            btn.innerHTML = '⏳ Downloading...';
                            
                            try {
                                const response = await fetch(data.parts[0].url);
                                
                                if (response.ok) {
                                    const blob = await response.blob();
                                    
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = data.filename;
                                    a.style.display = 'none';
                                    document.body.appendChild(a);
                                    a.click();
                                    document.body.removeChild(a);
                                    
                                    btn.innerHTML = '✅ Downloaded!';
                                    btn.style.background = 'linear-gradient(135deg, #34A853, #137333)';
                                    
                                    setTimeout(() => URL.revokeObjectURL(url), 100);
                                } else {
                                    throw new Error('Direct download failed');
                                }
                            } catch (error) {
                                // Fallback to manual download with modern UI
                                showManualDownload(data);
                                return;
                            }
                            
                        } else {
                            // Multi-part files - show modern download UI immediately  
                            showManualDownload(data);
                            return;
                        }
                        
                    } finally {
                        // Reset button if not showing success
                        if (!btn.innerHTML.includes('✅')) {
                            btn.innerHTML = '⬇️ Download File';
                            btn.disabled = false;
                        }
                    }
                    
                } catch (error) {
                    console.error('Download error:', error);
                    
                    // Show error in modern style
                    const container = document.querySelector('.download-card');
                    container.innerHTML = \`
                        <div class="download-icon">
                            <div style="width: 60px; height: 60px; background: linear-gradient(135deg, #EA4335, #D33B2C); border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 20px rgba(234, 67, 53, 0.3);">
                                <span style="font-size: 24px; color: white;">❌</span>
                            </div>
                        </div>
                        
                        <div class="file-info">
                            <h2>Download Failed</h2>
                            <p class="file-size" style="color: #EA4335;">Error: \${error.message}</p>
                            
                            <div class="info-text">
                                <p>Please try again or contact support if the problem persists.</p>
                            </div>
                            
                            <button onclick="location.reload()" class="download-btn" style="background: linear-gradient(135deg, #4285F4, #3367D6);">
                                🔄 Try Again
                            </button>
                        </div>
                    \`;
                }
            }
            
            function showManualDownload(data) {
                const container = document.querySelector('.download-card');
                container.innerHTML = \`
                    <div class="download-icon">
                        <img 
                            src="data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHZpZXdCb3g9IjAgMCA2MCA2MCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0iY2xvdWRHcmFkaWVudCIgeDE9IjAlIiB5MT0iMCUiIHgyPSIxMDAlIiB5Mj0iMTAwJSI+CjxzdG9wIG9mZnNldD0iMCUiIHN0b3AtY29sb3I9IiM0Mjg1RjQiIC8+CjxzdG9wIG9mZnNldD0iMTAwJSIgc3RvcC1jb2xvcj0iIzM0QTg1MyIgLz4KPC9saW5lYXJHcmFkaWVudD4KPC9kZWZzPgo8Y2lyY2xlIGN4PSIzMCIgY3k9IjMwIiByPSIyOCIgZmlsbD0idXJsKCNjbG91ZEdyYWRpZW50KSIgb3BhY2l0eT0iMC4xIiAvPgo8cGF0aCBkPSJNMzAgMTBWNDBNMzAgMTBMMjQgMTZNMzAgMTBMMzYgMTYiIHN0cm9rZT0iIzQyODVGNCIgc3Ryb2tlLXdpZHRoPSIzIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIC8+CjxyZWN0IHg9IjI2IiB5PSIzNiIgd2lkdGg9IjgiIGhlaWdodD0iNiIgcng9IjIiIGZpbGw9IiMzNEE4NTMiIG9wYWNpdHk9IjAuOCIgLz4KPC9zdmc+"
                            alt="Download Parts" 
                            width="60" 
                            height="60" 
                            style="filter: drop-shadow(0 2px 4px rgba(66, 133, 244, 0.2)); opacity: 0.9;"
                        />
                    </div>
                    
                    <div class="file-info">
                        <h2>\${data.filename}</h2>
                        <p class="file-size">\${(data.size / 1024 / 1024).toFixed(2)} MB • \${data.parts.length} parts</p>
                        
                        <div class="info-text">
                            <p>📦 This file was split into multiple parts for efficient storage. Download each part below:</p>
                        </div>
                        
                        <div class="manual-download">
                            \${data.parts.map((part, i) => \`
                                <div style="margin: 8px 0;">
                                    <a href="\${part.url}" target="_blank">
                                        📁 Part \${part.n} (\${(part.bytes / 1024 / 1024).toFixed(2)} MB)
                                    </a>
                                </div>
                            \`).join('')}
                        </div>
                        
                        <div class="info-text">
                            <p>💡 After downloading all parts, combine them using our File Joiner tool:</p>
                        </div>
                        
                        <a href="/joiner" target="_blank" class="joiner-link">
                            🔧 Open File Joiner Tool
                        </a>
                    </div>
                \`;
            }
            
            function downloadWithPassword() {
                const password = document.getElementById('password-input').value;
                if (!password) {
                    alert('Please enter password');
                    return;
                }
                downloadFile(password);
            }
        </script>
    </body>
    </html>`;

    return new Response(downloadPageHtml, {
      headers: {
        "Content-Type": "text/html",
        ...corsHeaders(),
      },
    });
  } catch (error) {
    console.error("Download page error:", error);
    return new Response("Internal server error", { status: 500 });
  }
}

/**
 * Debug endpoint to check KV store contents
 */
async function handleDebugKV(request: Request, env: Env): Promise<Response> {
  if (!env.CACHE_KV) {
    return apiResponse({ error: "KV not available" });
  }

  try {
    // List first 10 keys
    const list = await env.CACHE_KV.list({ limit: 10 });
    const results = [];

    for (const key of list.keys) {
      const value = await env.CACHE_KV.get(key.name);
      results.push({
        key: key.name,
        value: value ? JSON.parse(value) : null,
      });
    }

    return apiResponse({
      total_keys: list.keys.length,
      list_complete: list.list_complete,
      data: results,
    });
  } catch (error) {
    console.error("Debug KV error:", error);
    return errorResponse("Failed to read KV", 500);
  }
}

/**
 * Repair missing parts by reading from Discord thread
 */
async function handleRepairParts(
  request: Request,
  env: Env
): Promise<Response> {
  const body = (await request.json()) as { linkId: string };
  const { linkId } = body;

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

    // Check if parts already exist
    const existingParts = await mongo.findParts(linkId);
    if (existingParts.length === link.totalParts) {
      return apiResponse({
        message: "Parts already complete",
        parts: existingParts.length,
      });
    }

    // Get messages from Discord thread
    const messages = await discord.getThreadMessages(link.threadId);
    const repairedParts = [];

    console.log(`[DEBUG] Found ${messages.length} messages in thread`);

    for (const message of messages) {
      if (message.attachments && message.attachments.length > 0) {
        const attachment = message.attachments[0];

        // Extract part number from filename (e.g., "vlc-3.0.21-arm64.dmg.part3" -> 3)
        const filename = attachment.url.split("/").pop()?.split("?")[0] || "";
        console.log(`[DEBUG] Processing attachment: ${filename}`);

        // Look for .partN pattern at the end
        const partMatch = filename.match(/\.part(\d+)$/i);

        if (partMatch) {
          const partNumber = parseInt(partMatch[1]);
          console.log(
            `[DEBUG] Extracted part number: ${partNumber} from ${filename}`
          );

          // Create part document with correct part number
          const part = {
            linkId: linkId,
            n: partNumber,
            messageId: message.id,
            attachmentId: attachment.id,
            bytes: attachment.size || 0,
            sha256: "unknown", // We don't have original SHA256
          };

          await mongo.insertPart(part);
          repairedParts.push(part);
          console.log(
            `[DEBUG] Saved part ${partNumber} with messageId ${message.id}`
          );
        } else {
          console.log(
            `[DEBUG] Could not extract part number from: ${filename}`
          );
          // Try fallback - use message content or position
          const content = message.content || "";
          const contentMatch = content.match(/Part (\d+)/i);
          if (contentMatch) {
            const partNumber = parseInt(contentMatch[1]);
            console.log(
              `[DEBUG] Using part number from content: ${partNumber}`
            );

            const part = {
              linkId: linkId,
              n: partNumber,
              messageId: message.id,
              attachmentId: attachment.id,
              bytes: attachment.size || 0,
              sha256: "unknown",
            };

            await mongo.insertPart(part);
            repairedParts.push(part);
          }
        }
      }
    }

    return apiResponse({
      message: "Parts repaired successfully",
      repaired: repairedParts.length,
      total: link.totalParts,
    });
  } catch (error) {
    console.error("Repair parts error:", error);
    return errorResponse("Failed to repair parts", 500);
  }
}

/**
 * Clear parts for a link (for debugging)
 */
async function handleClearParts(request: Request, env: Env): Promise<Response> {
  const body = (await request.json()) as { linkId: string };
  const { linkId } = body;

  if (!linkId) {
    return errorResponse("Missing linkId");
  }

  const mongo = new MongoClient(env);

  try {
    await mongo.deleteParts(linkId);
    return apiResponse({ message: "Parts cleared successfully" });
  } catch (error) {
    console.error("Clear parts error:", error);
    return errorResponse("Failed to clear parts", 500);
  }
}

/**
 * Check if linkId is available
 */
async function handleCheckLinkId(
  request: Request,
  env: Env
): Promise<Response> {
  const url = new URL(request.url);
  const linkId = url.searchParams.get("linkId");

  if (!linkId) {
    return errorResponse("Missing linkId parameter");
  }

  const mongo = new MongoClient(env);

  try {
    const existingLink = await mongo.findLink(linkId);
    return apiResponse({
      linkId,
      available: !existingLink,
      exists: !!existingLink,
    });
  } catch (error) {
    console.error("Check linkId error:", error);
    return errorResponse("Failed to check linkId", 500);
  }
}

/**
 * Handle direct download of complete file (proxy through API)
 */
async function handleDirectDownload(
  request: Request,
  env: Env
): Promise<Response> {
  const url = new URL(request.url);
  const linkId = url.pathname.split("/").pop();
  const pw = url.searchParams.get("pw");

  if (!linkId) {
    return errorResponse("Missing linkId", 404);
  }

  const mongo = new MongoClient(env);
  const discord = new DiscordClient(env);

  try {
    // Get link info
    const link = await mongo.findLink(linkId);
    if (!link) {
      return new Response("File not found", { status: 404 });
    }

    // Check expiration
    if (link.exp && link.exp < Math.floor(Date.now() / 1000)) {
      return new Response("File expired", { status: 410 });
    }

    // Check password
    if (link.pwHash && (!pw || hashPassword(pw) !== link.pwHash)) {
      return new Response("Invalid password", { status: 403 });
    }

    // Get parts
    const parts = await mongo.findParts(linkId);
    if (parts.length !== link.totalParts) {
      return new Response("Incomplete file", { status: 422 });
    }

    // Update last access
    await mongo.updateLinkAccess(linkId);

    // For single part - redirect to Discord
    if (parts.length === 1) {
      const refreshedUrl = await discord.getAttachmentUrl(
        link.threadId,
        parts[0].messageId
      );
      return Response.redirect(refreshedUrl, 302);
    }

    // For multiple parts - stream combined content
    return new Response(
      new ReadableStream({
        async start(controller) {
          try {
            for (const part of parts.sort((a, b) => a.n - b.n)) {
              // Get fresh URL for this part
              const partUrl = await discord.getAttachmentUrl(
                link.threadId,
                part.messageId
              );

              // Fetch part data
              const partResponse = await fetch(partUrl);
              if (!partResponse.ok) {
                throw new Error(`Failed to fetch part ${part.n}`);
              }

              // Stream part data to client
              const reader = partResponse.body?.getReader();
              if (reader) {
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  controller.enqueue(value);
                }
                reader.releaseLock();
              }
            }
            controller.close();
          } catch (error) {
            console.error("Stream error:", error);
            controller.error(error);
          }
        },
      }),
      {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="${link.filename}"`,
          "Content-Length": link.size.toString(),
          ...corsHeaders(),
        },
      }
    );
  } catch (error) {
    console.error("Clear parts error:", error);
    return errorResponse("Failed to clear parts", 500);
  }
}
