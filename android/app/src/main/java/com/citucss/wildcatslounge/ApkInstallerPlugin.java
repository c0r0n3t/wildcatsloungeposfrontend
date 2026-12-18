package com.citucss.wildcatslounge;

import android.content.Intent;
import android.net.Uri;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {

    /**
     * Stable cache location. The file name includes the version, so a new
     * release never reuses an older release's cached APK.
     */
    private File cachedApk(String fileName) {
        if (fileName == null || fileName.isEmpty()) {
            fileName = "app-update.apk";
        }
        fileName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!fileName.endsWith(".apk")) {
            fileName = fileName + ".apk";
        }
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, fileName);
    }

    /** Download the APK into the app cache. Does NOT launch the installer. */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("Missing 'url'");
            return;
        }

        final File outFile = cachedApk(call.getString("fileName"));
        getBridge().execute(() -> {
            HttpURLConnection connection = null;
            File tmpFile = new File(outFile.getAbsolutePath() + ".part");
            try {
                // Download to a temp file so an interrupted download can never
                // leave behind a half-written "cached" APK.
                if (tmpFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                }

                URL downloadUrl = new URL(url);
                connection = (HttpURLConnection) downloadUrl.openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(60000);
                connection.setInstanceFollowRedirects(true);
                connection.connect();

                int code = connection.getResponseCode();
                if (code < 200 || code >= 300) {
                    call.reject("Download failed with HTTP " + code);
                    return;
                }

                try (InputStream in = connection.getInputStream();
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                    out.flush();
                }

                if (outFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.delete();
                }
                if (!tmpFile.renameTo(outFile)) {
                    call.reject("Could not save the downloaded APK");
                    return;
                }

                JSObject ret = new JSObject();
                ret.put("path", outFile.getAbsolutePath());
                ret.put("bytes", outFile.length());
                ret.put("fileName", outFile.getName());
                call.resolve(ret);
            } catch (Exception e) {
                if (tmpFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tmpFile.delete();
                }
                call.reject("Failed to download APK: " + e.getMessage(), e);
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        });
    }

    /** Check whether an APK for this version is already cached on the device. */
    @PluginMethod
    public void getCached(PluginCall call) {
        File file = cachedApk(call.getString("fileName"));
        boolean exists = file.exists() && file.length() > 0;
        JSObject ret = new JSObject();
        ret.put("exists", exists);
        if (exists) {
            ret.put("path", file.getAbsolutePath());
            ret.put("bytes", file.length());
        }
        call.resolve(ret);
    }

    /** Remove a cached APK (e.g. if it is corrupt). */
    @PluginMethod
    public void clearCached(PluginCall call) {
        File file = cachedApk(call.getString("fileName"));
        if (file.exists() && !file.delete()) {
            call.reject("Could not delete the cached APK");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("cleared", true);
        call.resolve(ret);
    }

    /** Launch the Android package installer for a previously downloaded APK. */
    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("Missing 'path'");
            return;
        }

        try {
            Uri uri = Uri.parse(path);
            File file;

            if ("file".equals(uri.getScheme())) {
                file = new File(uri.getPath());
            } else if (uri.getScheme() == null) {
                file = new File(path);
            } else {
                launchInstaller(uri, call);
                return;
            }

            if (!file.exists()) {
                call.reject("APK file not found: " + file.getAbsolutePath());
                return;
            }

            Uri contentUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    file
            );

            launchInstaller(contentUri, call);
        } catch (Exception e) {
            call.reject("Failed to launch installer: " + e.getMessage(), e);
        }
    }

    private void launchInstaller(Uri contentUri, PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getContext().startActivity(intent);
        call.resolve();
    }
}
