package com.qingban.mvp;

import com.getcapacitor.JSObject;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.function.Consumer;
import org.json.JSONObject;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

final class ModelHttpTransport {
  private static final class Request {
    volatile HttpURLConnection connection;
    volatile boolean cancelled;

    void cancel() {
      cancelled = true;
      HttpURLConnection active = connection;
      if (active != null) active.disconnect();
    }
  }

  private final ExecutorService executor = Executors.newCachedThreadPool();
  private final ConcurrentHashMap<String, Request> activeRequests = new ConcurrentHashMap<>();

  void request(JSObject options, Consumer<JSObject> listener) {
    String id = options.getString("id");
    String address = options.getString("url");
    String body = options.getString("body");
    if (id == null || address == null || body == null) {
      listener.accept(new JSObject().put("type", "error").put("message", "Invalid HTTP request"));
      return;
    }
    Request request = new Request();
    if (activeRequests.putIfAbsent(id, request) != null) {
      listener.accept(new JSObject().put("type", "error").put("message", "Duplicate HTTP request"));
      return;
    }
    try {
      executor.execute(() -> runRequest(options, listener, id, address, body, request));
    } catch (RejectedExecutionException error) {
      activeRequests.remove(id);
      listener.accept(new JSObject().put("type", "error").put("message", "HTTP transport stopped"));
    }
  }

  private void runRequest(JSObject options, Consumer<JSObject> listener, String id, String address, String body, Request request) {
    HttpURLConnection connection = null;
    String failure = null;
    try {
      URL url = new URL(address);
      if (!"https".equalsIgnoreCase(url.getProtocol()) && !"http".equalsIgnoreCase(url.getProtocol())) {
        throw new IllegalArgumentException("Unsupported HTTP protocol");
      }
      connection = (HttpURLConnection) url.openConnection();
      request.connection = connection;
      if (request.cancelled) return;
      connection.setRequestMethod("POST");
      connection.setInstanceFollowRedirects(false);
      connection.setConnectTimeout(Math.max(1, options.optInt("connectTimeout", 15000)));
      connection.setReadTimeout(Math.max(1, options.optInt("readTimeout", 180000)));
      connection.setDoOutput(true);
      JSONObject headers = options.optJSONObject("headers");
      if (headers == null) headers = new JSONObject();
      for (Iterator<String> keys = headers.keys(); keys.hasNext();) {
        String name = keys.next();
        connection.setRequestProperty(name, headers.getString(name));
      }
      byte[] data = body.getBytes(StandardCharsets.UTF_8);
      connection.setFixedLengthStreamingMode(data.length);
      try (OutputStream output = connection.getOutputStream()) {
        output.write(data);
      }
      if (request.cancelled) return;
      JSObject sent = new JSObject();
      sent.put("type", "sent");
      listener.accept(sent);
      int status = connection.getResponseCode();
      JSObject header = new JSObject();
      header.put("type", "headers");
      header.put("status", status);
      header.put("contentType", connection.getContentType());
      String requestId = connection.getHeaderField("X-Request-ID");
      if (requestId == null) requestId = connection.getHeaderField("Request-ID");
      header.put("requestId", requestId);
      listener.accept(header);
      InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
      if (input != null) {
        try (InputStreamReader reader = new InputStreamReader(input, StandardCharsets.UTF_8)) {
          char[] buffer = new char[4096];
          int count;
          while (!request.cancelled && (count = reader.read(buffer)) != -1) {
            JSObject chunk = new JSObject();
            chunk.put("type", "chunk");
            chunk.put("text", new String(buffer, 0, count));
            listener.accept(chunk);
          }
        }
      }
    } catch (SocketTimeoutException error) {
      failure = "Native HTTP timed out";
    } catch (UnknownHostException error) {
      failure = "Unable to resolve host";
    } catch (Exception error) {
      failure = "Network error (" + error.getClass().getSimpleName() + ")";
    } finally {
      activeRequests.remove(id, request);
      if (connection != null) connection.disconnect();
      JSObject end = new JSObject();
      end.put("type", request.cancelled ? "cancelled" : failure == null ? "done" : "error");
      if (failure != null) end.put("message", failure);
      listener.accept(end);
    }
  }

  void cancel(String id) {
    Request request = id == null ? null : activeRequests.get(id);
    if (request == null) return;
    request.cancelled = true;
    try {
      executor.execute(request::cancel);
    } catch (RejectedExecutionException ignored) {}
  }

  void close() {
    for (String id : activeRequests.keySet()) cancel(id);
    executor.shutdown();
  }
}
