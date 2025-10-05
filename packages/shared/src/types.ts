// MongoDB Collections Schema Types
export interface LinkDocument {
  linkId: string;
  threadId: string;
  filename: string;
  size: number;
  totalParts: number;
  exp?: number; // expiration timestamp
  pwHash?: string; // password hash (optional)
  createdAt: number;
  lastAccessAt: number;
}

export interface PartDocument {
  linkId: string;
  n: number; // part number
  messageId: string;
  attachmentId: string;
  bytes: number;
  sha256: string;
}

// API Request/Response Types
export interface InitUploadRequest {
  filename: string;
  size: number;
}

export interface InitUploadResponse {
  uploadId: string;
  threadId: string;
}

export interface UploadChunkRequest {
  uploadId: string;
  partNumber: number;
  sha256: string;
  // chunk: File (FormData)
}

export interface FinalizeUploadRequest {
  uploadId: string;
  threadId: string;
  filename: string;
  size: number;
  totalParts: number;
  linkId?: string;
  exp?: number;
  pw?: string;
}

export interface FinalizeUploadResponse {
  linkId: string;
  url: string;
}

export interface GetLinksRequest {
  linkId: string;
  pw?: string;
}

export interface PartInfo {
  n: number;
  url: string;
  sha256: string;
  bytes: number;
}

export interface GetLinksResponse {
  filename: string;
  size: number;
  totalParts: number;
  parts: PartInfo[];
}

// Error Types
export interface ApiError {
  error: string;
  code?: string;
  details?: any;
}

// Upload/Download Progress
export interface UploadProgress {
  uploadId: string;
  filename: string;
  totalSize: number;
  uploadedBytes: number;
  totalParts: number;
  completedParts: number;
  progress: number; // 0-100
}

export interface DownloadProgress {
  linkId: string;
  filename: string;
  totalSize: number;
  downloadedBytes: number;
  totalParts: number;
  completedParts: number;
  progress: number; // 0-100
}

// Constants
export const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MiB - Discord safe limit
export const MAX_CONCURRENT_UPLOADS = 4;
export const MAX_CONCURRENT_DOWNLOADS = 6;
export const CACHE_TTL = 120; // seconds
export const DEFAULT_EXPIRATION_DAYS = 30;
