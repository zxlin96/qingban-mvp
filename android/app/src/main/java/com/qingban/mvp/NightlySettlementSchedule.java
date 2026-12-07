package com.qingban.mvp;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.work.BackoffPolicy;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import java.util.Calendar;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

final class NightlySettlementSchedule {
  private static final String TAG = "qingban-nightly-settlement";
  private static final long RETENTION_MS = TimeUnit.DAYS.toMillis(7);
  static volatile boolean foreground;

  private static SharedPreferences preferences(Context context) {
    return context.getSharedPreferences(TAG, Context.MODE_PRIVATE);
  }

  static boolean enabled(Context context) {
    return preferences(context).getBoolean("enabled", false);
  }

  static synchronized void configure(Context context, boolean enabled) {
    SharedPreferences prefs = preferences(context);
    if (prefs.getBoolean("enabled", false) != enabled) {
      prefs.edit().putBoolean("enabled", enabled).apply();
      if (!enabled) {
        WorkManager.getInstance(context).cancelAllWorkByTag(TAG);
        prefs.edit().remove("next").apply();
      }
    }
    if (enabled) ensureNext(context);
  }

  static synchronized void ensureNext(Context context) {
    if (!enabled(context)) return;
    long now = System.currentTimeMillis();
    Calendar target = Calendar.getInstance();
    target.set(Calendar.HOUR_OF_DAY, 4);
    target.set(Calendar.MINUTE, 5);
    target.set(Calendar.SECOND, 0);
    target.set(Calendar.MILLISECOND, 0);
    if (target.getTimeInMillis() <= now) target.add(Calendar.DAY_OF_MONTH, 1);
    long due = target.getTimeInMillis();
    SharedPreferences prefs = preferences(context);
    long old = prefs.getLong("next", 0);
    WorkManager manager = WorkManager.getInstance(context);
    if (old > now && old != due) manager.cancelUniqueWork(TAG + "-" + old);
    if (old != due) {
      prefs.edit().putLong("next", due).apply();
      record(context, "registered", due, 0, null);
    }
    OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(NightlySettlementWorker.class)
        .setInputData(new Data.Builder().putLong("due", due).build())
        .setInitialDelay(Math.max(0, due - now), TimeUnit.MILLISECONDS)
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.MINUTES)
        .addTag(TAG)
        .build();
    manager.enqueueUniqueWork(TAG + "-" + due, ExistingWorkPolicy.KEEP, request);
  }

  static synchronized void record(Context context, String phase, long due, int attempt, String reason) {
    SharedPreferences prefs = preferences(context);
    long now = System.currentTimeMillis();
    JSONArray previous = history(context);
    JSONArray events = new JSONArray();
    for (int i = Math.max(0, previous.length() - 79); i < previous.length(); i++) {
      JSONObject item = previous.optJSONObject(i);
      if (item != null && item.optLong("at") >= now - RETENTION_MS) events.put(item);
    }
    events.put(new JSObject().put("phase", phase).put("due", due).put("at", now)
        .put("attempt", attempt).put("reason", reason));
    prefs.edit().putString("events", events.toString()).apply();
  }

  private static JSONArray history(Context context) {
    try { return new JSONArray(preferences(context).getString("events", "[]")); }
    catch (Exception ignored) { return new JSONArray(); }
  }

  static JSObject status(Context context) {
    return new JSObject().put("next", preferences(context).getLong("next", 0)).put("events", history(context));
  }
}
