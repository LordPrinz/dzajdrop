import { useState, useCallback, useEffect } from "react";
import { useFileUpload } from "../hooks/useFileUpload.ts";
import { FinalizeUploadResponse, formatFileSize } from "@dzajdrop/shared";

const API_URL = import.meta.env.VITE_API_URL || "/api";

function UploadPage() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadResult, setUploadResult] =
    useState<FinalizeUploadResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Upload options
  const [customLinkId, setCustomLinkId] = useState("");
  const [linkIdStatus, setLinkIdStatus] = useState<{
    checking: boolean;
    available: boolean | null;
    message: string;
  }>({ checking: false, available: null, message: "" });
  const [expirationDays, setExpirationDays] = useState(30);
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);

  const { uploadFile, isUploading, progress } = useFileUpload({
    apiUrl: API_URL,
    onProgress: (progress) => {
      console.log("Upload progress:", progress);
    },
    onSuccess: (result) => {
      setUploadResult(result);
      setError(null);
      setSelectedFile(null);
    },
    onError: (error) => {
      setError(error);
      setUploadResult(null);
    },
  });

  // Check linkId availability
  const checkLinkId = async (linkId: string) => {
    if (!linkId.trim()) {
      setLinkIdStatus({ checking: false, available: null, message: "" });
      return;
    }

    setLinkIdStatus({
      checking: true,
      available: null,
      message: "Checking...",
    });

    try {
      const response = await fetch(
        `${API_URL}/api/check-linkid?linkId=${encodeURIComponent(linkId)}`
      );
      const data = await response.json();

      if (response.ok) {
        setLinkIdStatus({
          checking: false,
          available: data.available,
          message: data.available ? "✅ Available" : "❌ Already exists",
        });
      } else {
        setLinkIdStatus({
          checking: false,
          available: null,
          message: "Error checking availability",
        });
      }
    } catch (error) {
      setLinkIdStatus({
        checking: false,
        available: null,
        message: "Error checking availability",
      });
    }
  };

  // Debounced linkId checking
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      checkLinkId(customLinkId);
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [customLinkId]);

  const handleFileSelect = useCallback((files: FileList | null) => {
    if (files && files.length > 0) {
      setSelectedFile(files[0]);
      setError(null);
      setUploadResult(null);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      handleFileSelect(e.dataTransfer.files);
    },
    [handleFileSelect]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  const handleUpload = useCallback(async () => {
    if (!selectedFile) return;

    // Check if custom linkId is available
    if (customLinkId.trim() && linkIdStatus.available === false) {
      setError(
        "Custom Link ID is already taken. Please choose a different one."
      );
      return;
    }

    const linkOptions = {
      customLinkId: customLinkId.trim() || undefined,
      expirationDays,
      password: usePassword ? password : undefined,
    };

    await uploadFile(selectedFile, linkOptions);
  }, [
    selectedFile,
    customLinkId,
    linkIdStatus.available,
    expirationDays,
    password,
    usePassword,
    uploadFile,
  ]);

  const copyToClipboard = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
  }, []);

  return (
    <div>
      {error && <div className="error">{error}</div>}

      {uploadResult && (
        <div className="link-result">
          <h3>Upload Complete!</h3>
          <p>Your file is ready for download:</p>
          <a href={uploadResult.url} target="_blank" rel="noopener noreferrer">
            {uploadResult.url}
          </a>
          <button
            className="upload-button"
            onClick={() => copyToClipboard(uploadResult.url)}
            style={{ marginLeft: "10px", padding: "5px 10px" }}
          >
            Copy Link
          </button>
        </div>
      )}

      {!isUploading && (
        <>
          <div
            className={`upload-area ${isDragOver ? "dragover" : ""}`}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
          >
            {selectedFile ? (
              <div className="file-info">
                <h4>Selected File:</h4>
                <div className="file-details">
                  <strong>{selectedFile.name}</strong>
                  <br />
                  Size: {formatFileSize(selectedFile.size)}
                  <br />
                  Type: {selectedFile.type || "Unknown"}
                </div>
              </div>
            ) : (
              <div>
                <p>Drag and drop a file here, or click to select</p>
                <input
                  type="file"
                  className="file-input"
                  id="file-input"
                  onChange={(e) => handleFileSelect(e.target.files)}
                />
                <label htmlFor="file-input" className="upload-button">
                  Choose File
                </label>
              </div>
            )}
          </div>

          {selectedFile && (
            <div
              style={{
                background: "white",
                padding: "20px",
                borderRadius: "8px",
                marginBottom: "20px",
              }}
            >
              <h3>Upload Options</h3>

              <div className="form-group">
                <label htmlFor="custom-link">Custom Link ID (optional):</label>
                <input
                  type="text"
                  id="custom-link"
                  value={customLinkId}
                  onChange={(e) => setCustomLinkId(e.target.value)}
                  placeholder="e.g., my-file-2024"
                  style={{
                    borderColor:
                      linkIdStatus.available === false
                        ? "#dc3545"
                        : linkIdStatus.available === true
                        ? "#28a745"
                        : undefined,
                  }}
                />
                {customLinkId && (
                  <div
                    style={{
                      fontSize: "12px",
                      marginTop: "4px",
                      color:
                        linkIdStatus.available === false
                          ? "#dc3545"
                          : linkIdStatus.available === true
                          ? "#28a745"
                          : "#666",
                    }}
                  >
                    {linkIdStatus.message}
                  </div>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="expiration">Expiration (days):</label>
                <input
                  type="number"
                  id="expiration"
                  value={expirationDays}
                  onChange={(e) =>
                    setExpirationDays(parseInt(e.target.value) || 30)
                  }
                  min="1"
                  max="365"
                />
              </div>

              <div className="form-group">
                <div className="checkbox-group">
                  <input
                    type="checkbox"
                    id="use-password"
                    checked={usePassword}
                    onChange={(e) => setUsePassword(e.target.checked)}
                  />
                  <label htmlFor="use-password">Protect with password</label>
                </div>
              </div>

              {usePassword && (
                <div className="form-group">
                  <label htmlFor="password">Password:</label>
                  <input
                    type="password"
                    id="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                  />
                </div>
              )}

              <button
                className="upload-button"
                onClick={handleUpload}
                disabled={!selectedFile}
              >
                Upload File
              </button>

              <button
                className="upload-button"
                onClick={() => setSelectedFile(null)}
                style={{ marginLeft: "10px", background: "#e74c3c" }}
              >
                Clear
              </button>
            </div>
          )}
        </>
      )}

      {isUploading && progress && (
        <div className="progress-container">
          <h3>Uploading: {progress.filename}</h3>
          <div className="progress-bar">
            <div
              className="progress-fill"
              style={{ width: `${progress.progress}%` }}
            />
          </div>
          <div className="progress-text">
            <span>
              Part {progress.completedParts} of {progress.totalParts}
            </span>
            <span>{progress.progress}%</span>
          </div>
          <div className="progress-text">
            <span>
              {formatFileSize(progress.uploadedBytes)} /{" "}
              {formatFileSize(progress.totalSize)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default UploadPage;
