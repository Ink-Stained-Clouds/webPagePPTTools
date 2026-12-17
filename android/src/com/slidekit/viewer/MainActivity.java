package com.slidekit.viewer;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * SlideKit for Android: an HTML opener.
 *  - A SlideKit project (an HTML file with the project data block) opens in the editor.
 *  - Any other HTML file is shown full-screen, as a presentation or web page.
 * Files are copied into the app's cache and loaded as file:// pages so relative assets inside
 * the cache folder and the editor's file:// code paths both work.
 */
public class MainActivity extends Activity {
    private static final String MARKER = "id=\"slidekit-project-v1\"";
    private static final int PICK_HTML = 1, PICK_FOR_PAGE = 2, SAVE_FILE = 3;

    private WebView web;
    private FrameLayout root;
    private View home;
    private ValueCallback<Uri[]> pendingChooser;
    private byte[] pendingSave;
    private View fullscreenView;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED, WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(6, 11, 20));
        setContentView(root);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        if (!handle(getIntent())) showHome();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent);
    }

    /* ---------------- Opening ---------------- */
    private boolean handle(Intent intent) {
        if (intent == null) return false;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) return false;
        open(uri);
        return true;
    }

    private void open(Uri uri) {
        try {
            byte[] bytes = read(uri);
            String name = displayName(uri);
            if (!name.toLowerCase().matches(".*\\.html?$")) name = name + ".html";
            // Each opened file gets its own folder so names never clash.
            File dir = new File(getCacheDir(), "open/" + System.currentTimeMillis());
            dir.mkdirs();
            File file = new File(dir, name.replaceAll("[\\\\/:*?\"<>|]", "_"));
            try (OutputStream out = new FileOutputStream(file)) { out.write(bytes); }
            boolean project = isProject(bytes);
            String url = Uri.fromFile(file).toString() + (project ? "#sk-edit" : "");
            showPage(url, project);
            Toast.makeText(this, project ? "SlideKit 工程 · 编辑器模式" : "放映模式", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            new AlertDialog.Builder(this).setTitle("无法打开").setMessage(String.valueOf(e.getMessage())).setPositiveButton("确定", null).show();
        }
    }

    /** The project data sits after the inlined CSS and scripts: look in the first 8 MB. */
    static boolean isProject(byte[] bytes) {
        int n = Math.min(bytes.length, 8 * 1024 * 1024);
        return new String(bytes, 0, n, StandardCharsets.UTF_8).contains(MARKER);
    }

    private byte[] read(Uri uri) throws Exception {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new Exception("读不到文件");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    private String displayName(Uri uri) {
        if ("content".equals(uri.getScheme())) {
            try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
            } catch (Exception ignored) { }
        }
        String last = uri.getLastPathSegment();
        return last == null ? "slidekit.html" : last;
    }

    /* ---------------- Web view ---------------- */
    private void showPage(String url, boolean editor) {
        if (web == null) web = createWebView();
        if (home != null) { root.removeView(home); home = null; }
        if (web.getParent() == null) root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        // Presentations use the whole screen; the editor keeps the status bar for orientation.
        setFullscreen(!editor);
        web.loadUrl(url);
    }

    @SuppressWarnings("deprecation")
    private WebView createWebView() {
        WebView view = new WebView(this);
        view.setBackgroundColor(Color.rgb(6, 11, 20));
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        // Local decks load images/video next to them and the editor fetches its own file.
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(false); // presenter/show windows open in place
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        view.addJavascriptInterface(new Native(), "SlideKitNative");
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme();
                if ("file".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme) || "about".equals(scheme)) return false;
                // Web links leave the app for the browser.
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingChooser != null) pendingChooser.onReceiveValue(null);
                pendingChooser = callback;
                try {
                    Intent pick = params.createIntent();
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(Intent.createChooser(pick, "选择文件"), PICK_FOR_PAGE);
                } catch (Exception e) {
                    pendingChooser = null;
                    return false;
                }
                return true;
            }

            // Fullscreen video.
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                fullscreenView = view;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                setFullscreen(true);
            }

            @Override
            public void onHideCustomView() {
                if (fullscreenView != null) root.removeView(fullscreenView);
                fullscreenView = null;
            }
        });
        return view;
    }

    private void setFullscreen(boolean on) {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(on
            ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
              | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            : View.SYSTEM_UI_FLAG_VISIBLE);
    }

    /** Called from the page: window.SlideKitNative.saveFile(name, mime, base64). */
    class Native {
        @JavascriptInterface
        public void saveFile(final String name, final String mime, final String base64) {
            final byte[] data = Base64.decode(base64, Base64.DEFAULT);
            runOnUiThread(() -> {
                pendingSave = data;
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                save.addCategory(Intent.CATEGORY_OPENABLE);
                save.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                save.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(save, SAVE_FILE);
            });
        }

        @JavascriptInterface
        public boolean isApp() { return true; }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FOR_PAGE) {
            if (pendingChooser != null) pendingChooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            pendingChooser = null;
        } else if (request == PICK_HTML && result == RESULT_OK && data != null && data.getData() != null) {
            open(data.getData());
        } else if (request == SAVE_FILE) {
            byte[] bytes = pendingSave;
            pendingSave = null;
            if (result != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out == null) throw new Exception("无法写入");
                out.write(bytes);
                Toast.makeText(this, "已保存", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "保存失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        }
    }

    /* ---------------- Home screen ---------------- */
    private void showHome() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(64, 160, 64, 64);
        TextView title = new TextView(this);
        title.setText("SlideKit");
        title.setTextSize(34);
        title.setTextColor(Color.rgb(242, 247, 255));
        TextView help = new TextView(this);
        help.setText("打开 HTML 文件：\n· SlideKit 工程直接进入编辑器\n· 其他网页和演示全屏放映\n\n也可以在文件管理器或聊天软件里点开 .html 文件，选择用 SlideKit 打开。");
        help.setTextSize(16);
        help.setTextColor(Color.rgb(170, 186, 208));
        help.setPadding(0, 24, 0, 48);
        Button pick = new Button(this);
        pick.setText("选择 HTML 文件");
        pick.setOnClickListener(v -> {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"text/html", "application/xhtml+xml", "application/octet-stream"});
            startActivityForResult(intent, PICK_HTML);
        });
        Button blank = new Button(this);
        blank.setText("新建演示（编辑器）");
        blank.setOnClickListener(v -> showPage("file:///android_asset/editor/editor.html", true));
        box.addView(title);
        box.addView(help);
        box.addView(pick);
        box.addView(blank);
        home = box;
        root.addView(box);
    }

    @Override
    public void onBackPressed() {
        if (fullscreenView != null) { root.removeView(fullscreenView); fullscreenView = null; return; }
        if (web != null && web.getParent() != null) {
            if (web.canGoBack()) { web.goBack(); return; }
            root.removeView(web);
            setFullscreen(false);
            showHome();
            return;
        }
        super.onBackPressed();
    }
}
