import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useFileDownload } from "../hooks/useFileDownload.ts";
import { formatFileSize } from "@dzajdrop/shared";

const API_URL = import.meta.env.VITE_API_URL || "/api";

function DownloadPage() {
  const { linkId } = useParams<{ linkId: string }>();
  const [password, setPassword] = useState("");
  const [showPasswordInput, setShowPasswordInput] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { downloadFile, isDownloading, progress } = useFileDownload({
    apiUrl: API_URL,
    onProgress: (progress) => {
      console.log("Download progress:", progress);
    },
    onSuccess: (blob, filename) => {
      // Create download link
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setError(null);
    },
    onError: (error) => {
      if (error.includes("password")) {
        setShowPasswordInput(true);
      }
      setError(error);
    },
  });

  const handleDownload = async () => {
    if (!linkId) {
      setError("Invalid download link");
      return;
    }

    await downloadFile(linkId, password || undefined);
  };

  useEffect(() => {
    if (linkId && !showPasswordInput) {
      // Try to download without password first
      handleDownload();
    }
  }, [linkId]);

  if (!linkId) {
    return <div className="error">Invalid download link</div>;
  }

  return (
    <div>
      {error && <div className="error">{error}</div>}

      <div className="download-container">
        <div className="download-info">
          <h3>Download File</h3>
          <p>
            Link ID: <code>{linkId}</code>
          </p>
        </div>

        {showPasswordInput && (
          <div className="form-group">
            <label htmlFor="password">Password:</label>
            <input
              type="password"
              id="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              onKeyPress={(e) => {
                if (e.key === "Enter") {
                  handleDownload();
                }
              }}
            />
          </div>
        )}

        <button
          className="download-button"
          onClick={handleDownload}
          disabled={isDownloading}
        >
          {isDownloading ? "Downloading..." : "Download File"}
        </button>
      </div>

      {isDownloading && progress && (
        <div className="progress-container">
          <h3>Downloading: {progress.filename}</h3>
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
              {formatFileSize(progress.downloadedBytes)} /{" "}
              {formatFileSize(progress.totalSize)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default DownloadPage;
