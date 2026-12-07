package com.qingban.mvp;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.annotation.NonNull;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.capacitorjs.plugins.localnotifications.LocalNotification;
import com.capacitorjs.plugins.localnotifications.LocalNotificationManager;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;

public class NightlySettlementWorker extends Worker {
  private static final String ORIGIN = "https://localhost";
  private static final String PAGE = ORIGIN + "/public/settlement.html";
  private static final long MAX_MS = TimeUnit.MINUTES.toMillis(8);
  private final Handler main = new Handler(Looper.getMainLooper());
  private final CountDownLatch finished = new CountDownLatch(1);
  private final AtomicReference<String> outcome = new AtomicReference<>();
  private final ModelHttpTransport transport = new ModelHttpTransport();
  private WebView web;
  private String modelEndpoint;
  private long deadline;
  private long due;

  public NightlySettlementWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
    super(context, parameters);
  }

  @NonNull
  @Override
  public Result doWork() {
    Context context = getApplicationContext();
    if (!NightlySettlementSchedule.enabled(context)) return Result.success();
    NightlySettlementSchedule.ensureNext(context);
    long now = System.currentTimeMillis();
    due = getInputData().getLong("due", 0);
    if (now < due) return Result.retry();
    int attempt = getRunAttemptCount();
    NightlySettlementSchedule.record(context, "worker-start", due, attempt, null);
    deadline = now + MAX_MS - 5000;
    main.post(() -> {
      if (isStopped() || outcome.get() != null) return;
      if (NightlySettlementSchedule.foreground) finish("foreground-active");
      else {
        try { openPage(context); }
        catch (RuntimeException error) { finish("failed"); }
      }
    });
    try {
      if (!finished.await(MAX_MS, TimeUnit.MILLISECONDS)) finish("budget");
    } catch (InterruptedException error) {
      finish("interrupted");
      Thread.currentThread().interrupt();
    } finally {
      transport.close();
      main.post(this::destroyPage);
    }
    String reason = outcome.get();
    NightlySettlementSchedule.record(context, "worker-stop", due, attempt, reason);
    if ("done".equals(reason) || "model-config".equals(reason) || "unsupported-webview".equals(reason)) return Result.success();
    return attempt < 5 ? Result.retry() : Result.success();
  }

  private void openPage(Context context) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
      finish("unsupported-webview");
      return;
    }
    WebViewAssetLoader assets = new WebViewAssetLoader.Builder().setDomain("localhost")
        .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(context)).build();
    web = new WebView(context);
    web.getSettings().setJavaScriptEnabled(true);
    web.getSettings().setDomStorageEnabled(true);
    web.getSettings().setAllowFileAccess(false);
    web.getSettings().setAllowContentAccess(false);
    web.setWebViewClient(new WebViewClient() {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if ("https".equals(url.getScheme()) && "localhost".equals(url.getAuthority())
            && url.getPath() != null && url.getPath().startsWith("/public/")) {
          WebResourceResponse local = assets.shouldInterceptRequest(url);
          if (local != null) return local;
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(),
            new ByteArrayInputStream(new byte[0]));
      }

      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return true;
      }

      @Override
      public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        finish("interrupted");
        destroyPage();
        return true;
      }
    });
    WebViewCompat.addWebMessageListener(web, "NightlyHost", Collections.singleton(ORIGIN),
        (view, message, origin, isMainFrame, reply) -> {
          if (!isMainFrame || !PAGE.equals(view.getUrl()) || outcome.get() != null) return;
          try { handleMessage(new JSObject(message.getData()), reply); }
          catch (Exception error) { finish("failed"); }
        });
    web.loadUrl(PAGE);
  }

  private void handleMessage(JSObject input, JavaScriptReplyProxy reply) throws Exception {
    String command = input.optString("command");
    String id = input.optString("id");
    switch (command) {
      case "ready":
        NightlySettlementSchedule.record(getApplicationContext(), "worker-page", due, getRunAttemptCount(), null);
        respond(reply, id, new JSObject().put("deadline", deadline).put("online", hasNetwork()));
        break;
      case "storage":
        NightlySettlementSchedule.record(getApplicationContext(), "worker-storage", due, getRunAttemptCount(), null);
        break;
      case "endpoint": {
        modelEndpoint = modelEndpoint(input.optString("url"));
        respond(reply, id, new JSObject().put("allowed", modelEndpoint != null));
        break;
      }
      case "request": {
        if (modelEndpoint == null || !modelEndpoint.equals(input.optString("url"))) {
          respond(reply, id, new JSObject().put("type", "error").put("message", "Model endpoint unavailable"));
          break;
        }
        int remaining = (int) Math.max(1, deadline - System.currentTimeMillis());
        input.put("readTimeout", Math.max(1, Math.min(remaining, input.optInt("readTimeout", remaining))));
        input.put("connectTimeout", Math.max(1, Math.min(remaining, input.optInt("connectTimeout", 15000))));
        transport.request(input, event -> main.post(() -> respond(reply, id, event)));
        break;
      }
      case "cancel":
        transport.cancel(input.optString("requestId"));
        respond(reply, id, new JSObject());
        break;
      case "notifications":
        try { respond(reply, id, notifications(input)); }
        catch (Exception error) { respond(reply, id, new JSObject().put("failed", true)); }
        break;
      case "finish":
        String reason = input.optString("reason");
        switch (reason) {
          case "done": case "model-config": case "budget": case "offline":
          case "waiting": case "partial": case "interrupted": case "storage": case "unsupported-webview": finish(reason); break;
          default: finish("failed");
        }
        break;
      default: finish("failed");
    }
  }

  private static String modelEndpoint(String value) {
    try {
      URI uri = URI.create(value);
      String path = uri.getPath();
      if (uri.getHost() != null && uri.getUserInfo() == null && uri.getFragment() == null && path != null
          && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))
          && (path.endsWith("/chat/completions") || path.endsWith("/v1/messages"))) return value;
    } catch (IllegalArgumentException ignored) {}
    return null;
  }

  private JSObject notifications(JSObject input) throws Exception {
    Context context = getApplicationContext();
    NotificationStorage storage = new NotificationStorage(context);
    LocalNotificationManager manager = new LocalNotificationManager(storage, null, context, CapConfig.loadDefault(context));
    String action = input.optString("action");
    if ("permissions".equals(action)) return new JSObject().put("display", manager.areNotificationsEnabled() ? "granted" : "denied");
    JSONArray raw = input.optJSONArray("notifications");
    if (raw == null) return new JSObject().put("failed", true);
    if ("cancel".equals(action)) {
      manager.cancel(new PluginCall(null, "NightlyHost", "-1", "cancel", input) {
        @Override public void resolve() {}
      });
    } else if ("schedule".equals(action)) {
      List<LocalNotification> list = new ArrayList<>();
      for (int i = 0; i < raw.length(); i++) {
        list.add(LocalNotification.Companion.buildNotificationFromJSObject(JSObject.fromJSONObject(raw.getJSONObject(i))));
      }
      manager.createNotificationChannel();
      if (manager.schedule(null, list) == null) return new JSObject().put("failed", true);
      storage.appendNotifications(list);
    } else return new JSObject().put("failed", true);
    return new JSObject();
  }

  private boolean hasNetwork() {
    ConnectivityManager manager = getApplicationContext().getSystemService(ConnectivityManager.class);
    NetworkCapabilities capabilities = manager == null ? null : manager.getNetworkCapabilities(manager.getActiveNetwork());
    return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
  }

  private void respond(JavaScriptReplyProxy reply, String id, JSONObject value) {
    if (web != null && outcome.get() == null) reply.postMessage(new JSObject().put("id", id).put("value", value).toString());
  }

  private void finish(String reason) {
    if (outcome.compareAndSet(null, reason)) finished.countDown();
  }

  private void destroyPage() {
    if (web == null) return;
    web.stopLoading();
    web.destroy();
    web = null;
  }

  @Override
  public void onStopped() {
    finish("interrupted");
    transport.close();
    main.post(this::destroyPage);
  }
}
