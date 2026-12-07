package com.qingban.mvp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class SettlementClockReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    NightlySettlementSchedule.ensureNext(context);
  }
}
