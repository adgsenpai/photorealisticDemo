package com.adgstudios.stillwater;

import android.app.Activity;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private WebView web;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xff10211f);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return !req.getUrl().toString().startsWith(ORIGIN + "forest/index.html");
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                if (url.toString().startsWith(ORIGIN)) {
                    String name = url.getPath().substring(1);
                    if (!name.contains("..") && !name.contains("\\")) {
                        try {
                            String type = mime(name);
                            return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                                200, "OK", Collections.singletonMap("Cache-Control","no-store"),
                                getAssets().open(name));
                        } catch (IOException ignored) { }
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Missing",null,
                    new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view, String url) {
                // Use the app's immersive mode and Android's photo gallery.
                view.evaluateJavascript(
                    "document.getElementById('full').onclick=()=>Stillwater.immersive();" +
                    "document.getElementById('capture').onclick=()=>requestAnimationFrame(()=>{" +
                    "const canvas=document.querySelector('canvas');" +
                    "Stillwater.save(canvas.toDataURL('image/png').split(',')[1]);});", null);
            }
        });
        web.addJavascriptInterface(new Bridge(), "Stillwater");
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        web.loadUrl(ORIGIN + "forest/index.html?detail=compact");
    }

    private static String mime(String file) {
        if (file.endsWith(".js")) return "text/javascript";
        if (file.endsWith(".css")) return "text/css";
        if (file.endsWith(".html")) return "text/html";
        if (file.endsWith(".jpg")) return "image/jpeg";
        if (file.endsWith(".webp")) return "image/webp";
        if (file.endsWith(".glb")) return "model/gltf-binary";
        return "application/octet-stream";
    }

    private void hideBars() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    public final class Bridge {
        @JavascriptInterface public void immersive() {
            runOnUiThread(() -> hideBars());
        }
        @JavascriptInterface public void save(String data) {
            if (data == null || data.length() > 24000000 || !data.startsWith("iVBORw0KGgo")) return;
            String name = "Stillwater-" + System.currentTimeMillis() + ".png";
            Uri image = null;
            try {
                byte[] png = Base64.decode(data, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues meta = new ContentValues();
                    meta.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                    meta.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                    meta.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Stillwater");
                    meta.put(MediaStore.Images.Media.IS_PENDING, 1);
                    image = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, meta);
                    if (image == null) throw new IOException();
                    try (OutputStream out = getContentResolver().openOutputStream(image)) { out.write(png); }
                    meta.clear();
                    meta.put(MediaStore.Images.Media.IS_PENDING, 0);
                    getContentResolver().update(image, meta, null, null);
                    message("Saved in Pictures/Stillwater");
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
                    try (OutputStream out = new FileOutputStream(new File(dir, name))) { out.write(png); }
                    message("Saved in the app’s Pictures folder");
                }
            } catch (Exception error) {
                if (image != null) getContentResolver().delete(image, null, null);
                message("Could not save picture");
            }
        }
    }
    private void message(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_SHORT).show());
    }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) hideBars();
    }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
