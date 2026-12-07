package com.qingban.mvp;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NightlySettlement")
public class NightlySettlementPlugin extends Plugin {
  @PluginMethod
  public void configure(PluginCall call) {
    NightlySettlementSchedule.configure(getContext(), Boolean.TRUE.equals(call.getBoolean("enabled")));
    call.resolve(NightlySettlementSchedule.status(getContext()));
  }

  @PluginMethod
  public void getStatus(PluginCall call) {
    call.resolve(NightlySettlementSchedule.status(getContext()));
  }

  @Override
  protected void handleOnResume() {
    NightlySettlementSchedule.ensureNext(getContext());
    notifyListeners("resume", new JSObject());
  }
}
