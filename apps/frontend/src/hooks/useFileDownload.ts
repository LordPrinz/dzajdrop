import { useState, useCallback } from "react";
import {
  GetLinksResponse,
  DownloadProgress,
  MAX_CONCURRENT_DOWNLOADS,
  retryWithBackoff,
} from "@dzajdrop/shared";

interface UseFileDownloadOptions {
  apiUrl: string;
  onProgress?: (progress: DownloadProgress) => void;
  onSuccess?: (blob: Blob, filename: string) => void;
  onError?: (error: string) => void;
}

export function useFileDownload(options: UseFileDownloadOptions) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);

  const downloadFile = useCallback(
    async (linkId: string, password?: string) => {
      setIsDownloading(true);

      try {
        // Get download links
        const params = new URLSearchParams({ linkId });
        if (password) {
          params.append("pw", password);
        }

        const linksResponse = await fetch(
          `${options.apiUrl}/api/get-links?${params}`
        );

        if (!linksResponse.ok) {
          const error = await linksResponse.json();
          throw new Error(error.error || "Failed to get download links");
        }

        const linksData: GetLinksResponse = await linksResponse.json();

        // Set up progress tracking
        let completedParts = 0;
        let downloadedBytes = 0;

        const updateProgress = () => {
          const progressData: DownloadProgress = {
            linkId,
            filename: linksData.filename,
            totalSize: linksData.size,
            downloadedBytes,
            totalParts: linksData.totalParts,
            completedParts,
            progress: Math.round((completedParts / linksData.totalParts) * 100),
          };
          setProgress(progressData);
          options.onProgress?.(progressData);
        };

        updateProgress();

        // Download parts with concurrency control
        const downloadPromises: Promise<{
          partNumber: number;
          data: ArrayBuffer;
        }>[] = [];
        let activeDownloads = 0;

        for (const part of linksData.parts) {
          // Wait if we have too many concurrent downloads
          while (activeDownloads >= MAX_CONCURRENT_DOWNLOADS) {
            await Promise.race(downloadPromises);
          }

          const downloadPromise = (async () => {
            activeDownloads++;

            try {
              const response = await retryWithBackoff(async () => {
                const resp = await fetch(part.url);
                if (!resp.ok) {
                  throw new Error(`Failed to download part ${part.n}`);
                }
                return resp;
              });

              const data = await response.arrayBuffer();

              // Verify SHA256
              const { generateSHA256 } = await import("@dzajdrop/shared");
              const sha256 = await generateSHA256(data);

              if (sha256 !== part.sha256) {
                throw new Error(`Checksum mismatch for part ${part.n}`);
              }

              // Update progress
              completedParts++;
              downloadedBytes += data.byteLength;
              updateProgress();

              return { partNumber: part.n, data };
            } finally {
              activeDownloads--;
            }
          })();

          downloadPromises.push(downloadPromise);
        }

        // Wait for all downloads to complete
        const downloadedParts = await Promise.all(downloadPromises);

        // Sort parts by number and combine
        downloadedParts.sort((a, b) => a.partNumber - b.partNumber);
        const combinedData = new Uint8Array(linksData.size);

        let offset = 0;
        for (const part of downloadedParts) {
          const partData = new Uint8Array(part.data);
          combinedData.set(partData, offset);
          offset += partData.length;
        }

        // Create blob and trigger download
        const blob = new Blob([combinedData]);
        options.onSuccess?.(blob, linksData.filename);
      } catch (error) {
        console.error("Download error:", error);
        options.onError?.(
          error instanceof Error ? error.message : "Download failed"
        );
      } finally {
        setIsDownloading(false);
        setProgress(null);
      }
    },
    [options]
  );

  return {
    downloadFile,
    isDownloading,
    progress,
  };
}
