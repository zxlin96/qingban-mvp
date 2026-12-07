package com.qingban.mvp;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "HabitHttp")
public class HabitHttpPlugin extends Plugin {
  private final ModelHttpTransport transport = new ModelHttpTransport();

  @PluginMethod(returnType = PluginMethod.RETURN_CALLBACK)
  public void request(PluginCall call) {
    call.setKeepAlive(true);
    transport.request(call.getData(), event -> {
      String type = event.getString("type");
      if ("done".equals(type) || "error".equals(type) || "cancelled".equals(type)) call.setKeepAlive(false);
      call.resolve(event);
    });
  }

  @PluginMethod
  public void cancel(PluginCall call) {
    transport.cancel(call.getString("id"));
    call.resolve();
  }

  @Override
  protected void handleOnDestroy() {
    transport.close();
  }
}
