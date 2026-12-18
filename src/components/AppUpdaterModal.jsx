import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Capacitor, registerPlugin } from "@capacitor/core";

// Current local app version (bump this when you build a new APK version)
const CURRENT_VERSION_CODE = 10;
const CURRENT_VERSION_NAME = "1.0.9";

const ApkInstaller = registerPlugin("ApkInstaller");

export default function AppUpdaterModal() {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(null);
  const [cachedPath, setCachedPath] = useState("");
  const [updateError, setUpdateError] = useState("");

  const isAndroid =
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  const apkFileName = `wildcats-lounge-${
    updateInfo?.versionName || updateInfo?.versionCode || "update"
  }.apk`;

  useEffect(() => {
    // The browser build is deployed automatically; only the APK needs a custom
    // updater. Skip both the check and the modal entirely outside Android.
    if (!isAndroid) return;

    checkForUpdates();
    const interval = setInterval(checkForUpdates, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, [isAndroid]);

  // If this version's APK was already downloaded (e.g. the user backed out of
  // the installer), reuse it instead of downloading again.
  useEffect(() => {
    if (!updateInfo || !isAndroid) return;
    let active = true;
    ApkInstaller.getCached({ fileName: apkFileName })
      .then((result) => {
        if (active && result?.exists && result?.path) {
          setCachedPath(result.path);
        }
      })
      .catch(() => {
        // No cached APK yet — the download button will create one.
      });
    return () => {
      active = false;
    };
  }, [updateInfo, isAndroid, apkFileName]);

  async function checkForUpdates() {
    if (!isAndroid) return;
    try {
      setChecking(true);
      const response = await fetch(
        `https://wildcatsloungepos.onrender.com/api/app-version?t=${Date.now()}`,
        { cache: "no-store" }
      );
      if (!response.ok) return;
      const data = await response.json();
      if (data && data.versionCode > CURRENT_VERSION_CODE) {
        setUpdateInfo(data);
      }
    } catch (err) {
      console.error("Failed to check for updates:", err);
    } finally {
      setChecking(false);
    }
  }

  async function handleUpdateClick() {
    if (!updateInfo?.apkUrl || downloading) return;
    setUpdateError("");

    if (!isAndroid) {
      setUpdateError("Updates can only be installed from the Android app.");
      return;
    }

    setDownloading(true);
    setDownloadProgress(0);

    try {
      let path = cachedPath;

      if (!path) {
        const result = await ApkInstaller.download({
          url: updateInfo.apkUrl,
          fileName: apkFileName,
        });
        path = result?.path || "";
        if (!path) {
          throw new Error("Download finished without a saved file");
        }
        // Keep it cached so backing out of the installer never loses the APK.
        setCachedPath(path);
      }

      setDownloadProgress(100);
      await ApkInstaller.install({ path });
    } catch (err) {
      console.error("In-app update failed:", err);
      setUpdateError("Could not install the update. Please try again.");
      // A corrupt cached file would fail the same way; drop it so the next
      // attempt downloads a fresh copy.
      setCachedPath("");
      try {
        await ApkInstaller.clearCached({ fileName: apkFileName });
      } catch {
        // ignore cleanup failures
      }
    } finally {
      setDownloading(false);
    }
  }

  if (!isAndroid || !updateInfo) return null;

  return createPortal(
    <div className="modal-backdrop app-updater-backdrop">
      <div className="modal app-updater-modal session-enter-animation">
        <div className="app-updater-icon" aria-hidden="true">
          🚀
        </div>
        <h2 className="app-updater-title">App Update Available!</h2>
        <p className="app-updater-muted">
          Version <strong>{updateInfo.versionName}</strong> is now available (You
          are on v{CURRENT_VERSION_NAME}).
        </p>

        {updateInfo.releaseNotes && (
          <div className="app-updater-notes">
            <strong>What's New:</strong>
            <p>{updateInfo.releaseNotes}</p>
          </div>
        )}

        {downloading && (
          <p className="app-updater-status">
            Downloading update
            {typeof downloadProgress === "number"
              ? `… ${downloadProgress}%`
              : "…"}
          </p>
        )}
        {!downloading && cachedPath && (
          <p className="app-updater-status app-updater-status-ready">
            Update downloaded and saved on this device.
          </p>
        )}
        {updateError && <p className="app-updater-error">{updateError}</p>}

        <button
          type="button"
          className="btn btn-primary"
          style={{ width: "100%" }}
          onClick={handleUpdateClick}
          disabled={downloading}
        >
          {downloading
            ? "Downloading…"
            : cachedPath
              ? "Install Now"
              : "Download & Update Now"}
        </button>
      </div>
    </div>,
    document.body
  );
}
