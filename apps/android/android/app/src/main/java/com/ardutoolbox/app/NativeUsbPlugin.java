package com.ardutoolbox.app;

import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbConfiguration;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Raw USB host access for the web layer: a thin mirror of the parts of WebUSB the
 * app uses (device list, permission, open/claim, control, bulk). The web side
 * (android-usb.ts) wraps it as navigator.usb, so the existing WebUSB serial
 * transport and DFU flasher run unchanged inside the Android WebView, which has
 * no WebUSB of its own. Transfers are base64 over the Capacitor bridge.
 */
@CapacitorPlugin(name = "NativeUsb")
public class NativeUsbPlugin extends Plugin {
    private static final String TAG = "ArduUsb";
    private static final String ACTION_PERMISSION = "com.ardutoolbox.app.USB_PERMISSION";

    private static class Session {
        final UsbDevice device;
        UsbDeviceConnection connection;
        volatile boolean closed = false;
        Session(UsbDevice device) { this.device = device; }
    }

    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private UsbManager usb;
    private final Map<String, PluginCall> permissionCalls = new HashMap<>();

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            UsbDevice device = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE);
            if (device == null) return;
            if (ACTION_PERMISSION.equals(action)) {
                PluginCall call;
                synchronized (permissionCalls) { call = permissionCalls.remove(device.getDeviceName()); }
                if (call != null) {
                    if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) {
                        call.resolve(describe(device));
                    } else {
                        call.reject("SecurityError: USB permission was denied.");
                    }
                }
            } else if (UsbManager.ACTION_USB_DEVICE_DETACHED.equals(action)) {
                Session s = sessions.remove(device.getDeviceName());
                if (s != null) { s.closed = true; if (s.connection != null) s.connection.close(); }
                JSObject event = new JSObject();
                event.put("name", device.getDeviceName());
                notifyListeners("detached", event);
            } else if (UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(action)) {
                JSObject event = new JSObject();
                event.put("name", device.getDeviceName());
                event.put("vendorId", device.getVendorId());
                event.put("productId", device.getProductId());
                event.put("permitted", usb.hasPermission(device));
                notifyListeners("attached", event);
            }
        }
    };

    @Override
    public void load() {
        usb = (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_PERMISSION);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);
        if (Build.VERSION.SDK_INT >= 33) {
            getContext().registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            getContext().registerReceiver(receiver, filter);
        }
    }

    @Override
    protected void handleOnDestroy() {
        try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) { }
        for (Session s : sessions.values()) { s.closed = true; if (s.connection != null) s.connection.close(); }
        sessions.clear();
        pool.shutdownNow();
    }

    private JSObject describe(UsbDevice d) {
        JSObject o = new JSObject();
        o.put("name", d.getDeviceName());
        o.put("vendorId", d.getVendorId());
        o.put("productId", d.getProductId());
        o.put("deviceClass", d.getDeviceClass());
        String product = null, manufacturer = null, serial = null;
        try {
            if (usb.hasPermission(d)) {
                product = d.getProductName();
                manufacturer = d.getManufacturerName();
                serial = d.getSerialNumber();
            }
        } catch (SecurityException ignored) { }
        o.put("productName", product);
        o.put("manufacturerName", manufacturer);
        o.put("serialNumber", serial);
        JSArray configs = new JSArray();
        for (int c = 0; c < d.getConfigurationCount(); c++) {
            UsbConfiguration cfg = d.getConfiguration(c);
            JSObject co = new JSObject();
            co.put("configurationValue", cfg.getId());
            Map<Integer, JSArray> byNumber = new java.util.LinkedHashMap<>();
            for (int i = 0; i < cfg.getInterfaceCount(); i++) {
                UsbInterface in = cfg.getInterface(i);
                JSObject io = new JSObject();
                io.put("alternateSetting", in.getAlternateSetting());
                io.put("interfaceClass", in.getInterfaceClass());
                io.put("interfaceSubclass", in.getInterfaceSubclass());
                io.put("interfaceProtocol", in.getInterfaceProtocol());
                // The string descriptor of the interface: for DFU this is the
                // memory layout ("@Internal Flash /0x08000000/..."), which the
                // flasher needs to plan erases.
                try { if (usb.hasPermission(d)) io.put("interfaceName", in.getName()); } catch (SecurityException ignored) { }
                JSArray eps = new JSArray();
                for (int e = 0; e < in.getEndpointCount(); e++) {
                    UsbEndpoint ep = in.getEndpoint(e);
                    JSObject eo = new JSObject();
                    eo.put("endpointNumber", ep.getEndpointNumber());
                    eo.put("direction", ep.getDirection() == UsbConstants.USB_DIR_IN ? "in" : "out");
                    String type = ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK ? "bulk"
                        : ep.getType() == UsbConstants.USB_ENDPOINT_XFER_INT ? "interrupt" : "isochronous";
                    eo.put("type", type);
                    eo.put("packetSize", ep.getMaxPacketSize());
                    eps.put(eo);
                }
                io.put("endpoints", eps);
                JSArray list = byNumber.get(in.getId());
                if (list == null) { list = new JSArray(); byNumber.put(in.getId(), list); }
                list.put(io);
            }
            JSArray interfaces = new JSArray();
            for (Map.Entry<Integer, JSArray> e : byNumber.entrySet()) {
                JSObject ifo = new JSObject();
                ifo.put("interfaceNumber", e.getKey());
                ifo.put("alternates", e.getValue());
                interfaces.put(ifo);
            }
            co.put("interfaces", interfaces);
            configs.put(co);
        }
        o.put("configurations", configs);
        return o;
    }

    private boolean matches(UsbDevice d, JSONObject f) {
        if (f.has("vendorId") && f.optInt("vendorId") != d.getVendorId()) return false;
        if (f.has("productId") && f.optInt("productId") != d.getProductId()) return false;
        if (!f.has("classCode") && !f.has("subclassCode") && !f.has("protocolCode")) return true;
        boolean deviceLevel = (!f.has("classCode") || f.optInt("classCode") == d.getDeviceClass())
            && (!f.has("subclassCode") || f.optInt("subclassCode") == d.getDeviceSubclass())
            && (!f.has("protocolCode") || f.optInt("protocolCode") == d.getDeviceProtocol());
        if (deviceLevel && d.getDeviceClass() != 0) return true;
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            UsbInterface in = d.getInterface(i);
            if ((!f.has("classCode") || f.optInt("classCode") == in.getInterfaceClass())
                && (!f.has("subclassCode") || f.optInt("subclassCode") == in.getInterfaceSubclass())
                && (!f.has("protocolCode") || f.optInt("protocolCode") == in.getInterfaceProtocol())) {
                return true;
            }
        }
        return false;
    }

    private List<UsbDevice> filtered(JSONArray filters) {
        List<UsbDevice> out = new ArrayList<>();
        for (UsbDevice d : usb.getDeviceList().values()) {
            if (filters == null || filters.length() == 0) { out.add(d); continue; }
            for (int i = 0; i < filters.length(); i++) {
                JSONObject f = filters.optJSONObject(i);
                if (f == null || matches(d, f)) { out.add(d); break; }
            }
        }
        return out;
    }

    /** Devices the app already has permission for (navigator.usb.getDevices). */
    @PluginMethod
    public void list(PluginCall call) {
        JSArray devices = new JSArray();
        for (UsbDevice d : usb.getDeviceList().values()) {
            if (usb.hasPermission(d)) devices.put(describe(d));
        }
        JSObject result = new JSObject();
        result.put("devices", devices);
        call.resolve(result);
    }

    /** navigator.usb.requestDevice: chooser if several match, then the system permission prompt. */
    @PluginMethod
    public void requestDevice(final PluginCall call) {
        JSONArray filters = call.getArray("filters");
        final List<UsbDevice> candidates = filtered(filters);
        if (candidates.isEmpty()) {
            call.reject("NotFoundError: No USB device matched.");
            return;
        }
        if (candidates.size() == 1) {
            askPermission(call, candidates.get(0));
            return;
        }
        final String[] labels = new String[candidates.size()];
        for (int i = 0; i < labels.length; i++) {
            UsbDevice d = candidates.get(i);
            String product = null;
            try { if (usb.hasPermission(d)) product = d.getProductName(); } catch (SecurityException ignored) { }
            labels[i] = (product != null ? product : "USB device") + String.format("  (%04x:%04x)", d.getVendorId(), d.getProductId());
        }
        getActivity().runOnUiThread(() -> new AlertDialog.Builder(getActivity())
            .setTitle("Select a USB device")
            .setItems(labels, (dialog, which) -> askPermission(call, candidates.get(which)))
            .setOnCancelListener(dialog -> call.reject("NotFoundError: No device selected."))
            .show());
    }

    private void askPermission(PluginCall call, UsbDevice device) {
        if (usb.hasPermission(device)) {
            call.resolve(describe(device));
            return;
        }
        synchronized (permissionCalls) { permissionCalls.put(device.getDeviceName(), call); }
        Intent intent = new Intent(ACTION_PERMISSION).setPackage(getContext().getPackageName());
        int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
        usb.requestPermission(device, PendingIntent.getBroadcast(getContext(), 0, intent, flags));
    }

    /** Ask for permission to one device by name (used when a board re-appears, e.g. in its bootloader). */
    @PluginMethod
    public void grant(PluginCall call) {
        UsbDevice device = usb.getDeviceList().get(call.getString("name", ""));
        if (device == null) { call.reject("NotFoundError: The device is gone."); return; }
        askPermission(call, device);
    }

    private Session session(PluginCall call) {
        Session s = sessions.get(call.getString("name", ""));
        if (s == null || s.connection == null) {
            call.reject("InvalidStateError: The device is not open.");
            return null;
        }
        return s;
    }

    @PluginMethod
    public void open(PluginCall call) {
        String name = call.getString("name", "");
        UsbDevice device = usb.getDeviceList().get(name);
        if (device == null) { call.reject("NotFoundError: The device is gone."); return; }
        Session existing = sessions.get(name);
        if (existing != null && existing.connection != null) { call.resolve(); return; }
        UsbDeviceConnection connection = usb.openDevice(device);
        if (connection == null) { call.reject("SecurityError: Could not open the device (permission?)."); return; }
        Session s = new Session(device);
        s.connection = connection;
        sessions.put(name, s);
        call.resolve();
    }

    @PluginMethod
    public void close(PluginCall call) {
        Session s = sessions.remove(call.getString("name", ""));
        if (s != null) { s.closed = true; if (s.connection != null) s.connection.close(); }
        call.resolve();
    }

    @PluginMethod
    public void selectConfiguration(PluginCall call) {
        Session s = session(call);
        if (s == null) return;
        int value = call.getInt("value", 1);
        for (int c = 0; c < s.device.getConfigurationCount(); c++) {
            UsbConfiguration cfg = s.device.getConfiguration(c);
            if (cfg.getId() == value) {
                if (!s.connection.setConfiguration(cfg)) { call.reject("NetworkError: setConfiguration(" + value + ") failed."); return; }
                call.resolve();
                return;
            }
        }
        call.reject("NotFoundError: No such configuration.");
    }

    private UsbInterface findInterface(UsbDevice device, int number, int alt) {
        for (int c = 0; c < device.getConfigurationCount(); c++) {
            UsbConfiguration cfg = device.getConfiguration(c);
            for (int i = 0; i < cfg.getInterfaceCount(); i++) {
                UsbInterface in = cfg.getInterface(i);
                if (in.getId() == number && in.getAlternateSetting() == alt) return in;
            }
        }
        return null;
    }

    @PluginMethod
    public void claimInterface(PluginCall call) {
        Session s = session(call);
        if (s == null) return;
        UsbInterface in = findInterface(s.device, call.getInt("number", 0), 0);
        if (in == null || !s.connection.claimInterface(in, true)) {
            call.reject("NetworkError: Unable to claim interface " + call.getInt("number", 0) + (in == null ? " (not found)." : " (claim refused)."));
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void releaseInterface(PluginCall call) {
        Session s = session(call);
        if (s == null) return;
        UsbInterface in = findInterface(s.device, call.getInt("number", 0), 0);
        if (in != null) s.connection.releaseInterface(in);
        call.resolve();
    }

    @PluginMethod
    public void selectAlternate(PluginCall call) {
        Session s = session(call);
        if (s == null) return;
        UsbInterface in = findInterface(s.device, call.getInt("number", 0), call.getInt("alternate", 0));
        if (in == null || !s.connection.setInterface(in)) {
            call.reject("NetworkError: Unable to select alternate " + call.getInt("alternate", 0) + " of interface " + call.getInt("number", 0) + (in == null ? " (not found)." : " (refused)."));
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void controlTransfer(final PluginCall call) {
        final Session s = session(call);
        if (s == null) return;
        final int requestType = call.getInt("requestType", 0);
        final int request = call.getInt("request", 0);
        final int value = call.getInt("value", 0);
        final int index = call.getInt("index", 0);
        final String data = call.getString("data");
        final int length = call.getInt("length", 0);
        pool.execute(() -> {
            byte[] buffer = data != null ? Base64.decode(data, Base64.NO_WRAP) : new byte[Math.max(length, 0)];
            int count = s.connection.controlTransfer(requestType, request, value, index, buffer, buffer.length, 5000);
            if (count < 0) { call.reject("NetworkError: Control transfer failed (type=0x" + Integer.toHexString(requestType) + " req=" + request + " value=" + value + " index=" + index + " len=" + buffer.length + ", likely a stall or the device left DFU)."); return; }
            JSObject out = new JSObject();
            out.put("bytes", count);
            if ((requestType & 0x80) != 0) out.put("data", Base64.encodeToString(buffer, 0, count, Base64.NO_WRAP));
            call.resolve(out);
        });
    }

    private UsbEndpoint findEndpoint(UsbDevice device, int address) {
        for (int c = 0; c < device.getConfigurationCount(); c++) {
            UsbConfiguration cfg = device.getConfiguration(c);
            for (int i = 0; i < cfg.getInterfaceCount(); i++) {
                UsbInterface in = cfg.getInterface(i);
                for (int e = 0; e < in.getEndpointCount(); e++) {
                    if (in.getEndpoint(e).getAddress() == address) return in.getEndpoint(e);
                }
            }
        }
        return null;
    }

    /** endpoint = the WebUSB endpointNumber; direction picks the address bit. */
    @PluginMethod
    public void transferIn(final PluginCall call) {
        final Session s = session(call);
        if (s == null) return;
        final UsbEndpoint ep = findEndpoint(s.device, 0x80 | call.getInt("endpoint", 0));
        final int length = call.getInt("length", 64);
        if (ep == null) { call.reject("NotFoundError: No such IN endpoint."); return; }
        pool.execute(() -> {
            byte[] buffer = new byte[Math.max(length, 1)];
            // Block like WebUSB: poll in slices so a closed device ends the wait.
            // A real timeout takes the whole slice; an error returns at once.
            while (!s.closed) {
                long started = System.currentTimeMillis();
                int count = s.connection.bulkTransfer(ep, buffer, buffer.length, 250);
                if (count > 0) {
                    JSObject out = new JSObject();
                    out.put("data", Base64.encodeToString(buffer, 0, count, Base64.NO_WRAP));
                    call.resolve(out);
                    return;
                }
                if (count == 0) {
                    JSObject out = new JSObject();
                    out.put("data", "");
                    call.resolve(out);
                    return;
                }
                if (System.currentTimeMillis() - started < 100) {
                    call.reject("NetworkError: The USB read failed on endpoint " + call.getInt("endpoint", 0) + ".");
                    return;
                }
            }
            call.reject("NetworkError: The device was closed.");
        });
    }

    @PluginMethod
    public void transferOut(final PluginCall call) {
        final Session s = session(call);
        if (s == null) return;
        final UsbEndpoint ep = findEndpoint(s.device, call.getInt("endpoint", 0));
        final String data = call.getString("data", "");
        if (ep == null) { call.reject("NotFoundError: No such OUT endpoint."); return; }
        pool.execute(() -> {
            byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
            int offset = 0;
            while (offset < bytes.length) {
                int chunk = Math.min(bytes.length - offset, 16384);
                byte[] part = offset == 0 && chunk == bytes.length ? bytes : java.util.Arrays.copyOfRange(bytes, offset, offset + chunk);
                int count = s.connection.bulkTransfer(ep, part, part.length, 3000);
                if (count < 0) { call.reject("NetworkError: The USB write failed on endpoint " + call.getInt("endpoint", 0) + "."); return; }
                offset += chunk;
            }
            JSObject out = new JSObject();
            out.put("bytesWritten", bytes.length);
            call.resolve(out);
        });
    }
}
