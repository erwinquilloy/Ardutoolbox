package com.ardutoolbox.app;

import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native UDP / TCP for MAVLink, the Android counterpart of the desktop app's
 * NativeSocketManager. The web layer drives it through the same open / send /
 * close calls and gets frames and status back as events.
 *
 * UDP: with a remote host + port the socket is "connected" (it sends there and
 * also learns the peer from each datagram); with no remote it binds localPort
 * (14550 by default) and learns the peer from the first datagram, the ELRS /
 * Mission Planner style. TCP: a client connection to remoteHost:remotePort.
 */
@CapacitorPlugin(name = "NativeSockets")
public class NativeSocketsPlugin extends Plugin {
    private static final int UDP_BUFFER = 4096;
    private static final int TCP_BUFFER = 4096;
    private static final int TCP_CONNECT_TIMEOUT_MS = 5000;

    private abstract static class Conn {
        final String id;
        volatile boolean closed = false;
        final ExecutorService writer = Executors.newSingleThreadExecutor();
        Conn(String id) { this.id = id; }
        abstract void send(byte[] data) throws IOException;
        abstract void close();
    }

    private final Map<String, Conn> conns = new ConcurrentHashMap<>();

    // Diagnostics, logged once a second to logcat (tag ArduSock).
    private static final String TAG = "ArduSock";
    private final java.util.concurrent.atomic.AtomicLong rxPackets = new java.util.concurrent.atomic.AtomicLong();
    private final java.util.concurrent.atomic.AtomicLong rxBytes = new java.util.concurrent.atomic.AtomicLong();
    private final java.util.concurrent.atomic.AtomicLong txPackets = new java.util.concurrent.atomic.AtomicLong();
    private final java.util.concurrent.atomic.AtomicLong txErrors = new java.util.concurrent.atomic.AtomicLong();
    private Thread statsThread;
    private final Map<Integer, java.util.concurrent.atomic.AtomicLong> rxIds = new ConcurrentHashMap<>();
    private final Map<Integer, java.util.concurrent.atomic.AtomicLong> txIds = new ConcurrentHashMap<>();

    /** Counts MAVLink message ids in a datagram (debug only; v1 and v2 framing). */
    private void countIds(Map<Integer, java.util.concurrent.atomic.AtomicLong> into, byte[] d, int len) {
        int i = 0;
        while (i < len) {
            int b = d[i] & 0xFF;
            if (b == 0xFD && i + 10 <= len) {
                int plen = d[i + 1] & 0xFF, incompat = d[i + 2] & 0xFF;
                int id = (d[i + 7] & 0xFF) | ((d[i + 8] & 0xFF) << 8) | ((d[i + 9] & 0xFF) << 16);
                into.computeIfAbsent(id, k -> new java.util.concurrent.atomic.AtomicLong()).incrementAndGet();
                i += 12 + plen + ((incompat & 1) != 0 ? 13 : 0);
            } else if (b == 0xFE && i + 6 <= len) {
                int plen = d[i + 1] & 0xFF, id = d[i + 5] & 0xFF;
                into.computeIfAbsent(id, k -> new java.util.concurrent.atomic.AtomicLong()).incrementAndGet();
                i += 8 + plen;
            } else {
                i++;
            }
        }
    }

    private String dumpIds(Map<Integer, java.util.concurrent.atomic.AtomicLong> m) {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<Integer, java.util.concurrent.atomic.AtomicLong> e : m.entrySet()) {
            sb.append(e.getKey()).append('=').append(e.getValue().get()).append(' ');
        }
        return sb.toString();
    }

    private void startStats() {
        if (statsThread != null) return;
        statsThread = new Thread(() -> {
            long lastRx = 0, lastTx = 0;
            int statsTick = 0;
            while (!conns.isEmpty()) {
                try { Thread.sleep(1000); } catch (InterruptedException e) { return; }
                long rx = rxPackets.get(), tx = txPackets.get();
                Log.i(TAG, "rx=" + rx + " (+" + (rx - lastRx) + ") bytes=" + rxBytes.get() + " tx=" + tx + " (+" + (tx - lastTx) + ") txErr=" + txErrors.get());
                lastRx = rx; lastTx = tx;
                if (++statsTick % 5 == 0) {
                    Log.i(TAG, "RXIDS " + dumpIds(rxIds));
                    Log.i(TAG, "TXIDS " + dumpIds(txIds));
                }
            }
            statsThread = null;
        }, "ardusock-stats");
        statsThread.setDaemon(true);
        statsThread.start();
    }

    private void emitStatus(String id, String kind, String text) {
        JSObject status = new JSObject();
        status.put("kind", kind);
        if ("error".equals(kind)) status.put("message", text);
        if ("disconnected".equals(kind)) status.put("reason", text);
        JSObject event = new JSObject();
        event.put("id", id);
        event.put("status", status);
        notifyListeners("status", event);
    }

    private void emitFrame(String id, byte[] data, int length) {
        JSObject event = new JSObject();
        event.put("id", id);
        event.put("data", Base64.encodeToString(data, 0, length, Base64.NO_WRAP));
        notifyListeners("frame", event);
        rxPackets.incrementAndGet();
        countIds(rxIds, data, length);
        rxBytes.addAndGet(length);
    }

    @PluginMethod
    public void open(final PluginCall call) {
        final String id = call.getString("id");
        final String kind = call.getString("kind", "udp");
        final Integer localPort = call.getInt("localPort");
        final String remoteHost = call.getString("remoteHost");
        final Integer remotePort = call.getInt("remotePort");
        if (id == null) {
            call.reject("Missing socket id.");
            return;
        }
        new Thread(() -> {
            try {
                Conn conn;
                if ("tcp".equals(kind)) {
                    if (remoteHost == null || remotePort == null) {
                        call.reject("TCP sockets need a remote host and port.");
                        return;
                    }
                    conn = openTcp(id, remoteHost, remotePort);
                } else {
                    conn = openUdp(id, localPort, remoteHost, remotePort);
                }
                conns.put(id, conn);
                Log.i(TAG, "open " + kind + " id=" + id + " local=" + localPort + " remote=" + remoteHost + ":" + remotePort);
                startStats();
                call.resolve();
                emitStatus(id, "connected", null);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Failed to open socket." : error.getMessage());
            }
        }, "native-socket-open-" + id).start();
    }

    private Conn openUdp(final String id, Integer localPort, String remoteHost, Integer remotePort) throws IOException {
        final boolean connected = remoteHost != null && !remoteHost.isEmpty() && remotePort != null;
        final int bindPort = localPort != null ? localPort : (connected ? 0 : 14550);
        final DatagramSocket socket = new DatagramSocket(null);
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(bindPort));
        final InetSocketAddress[] remote = new InetSocketAddress[1];
        if (connected) {
            remote[0] = new InetSocketAddress(InetAddress.getByName(remoteHost), remotePort);
        }
        final Conn conn = new Conn(id) {
            @Override void send(byte[] data) throws IOException {
                InetSocketAddress target = remote[0];
                if (target == null) throw new IOException("UDP has not seen a remote endpoint yet.");
                socket.send(new DatagramPacket(data, data.length, target));
            }
            @Override void close() {
                closed = true;
                socket.close();
                writer.shutdownNow();
            }
        };
        Thread reader = new Thread(() -> {
            byte[] buffer = new byte[UDP_BUFFER];
            while (!conn.closed) {
                try {
                    DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                    socket.receive(packet);
                    InetSocketAddress seen = new InetSocketAddress(packet.getAddress(), packet.getPort());
                    if (remote[0] == null || !remote[0].equals(seen)) {
                        Log.i(TAG, "UDP peer is now " + seen + " (local port " + socket.getLocalPort() + ")");
                    }
                    remote[0] = seen;
                    emitFrame(id, buffer, packet.getLength());
                } catch (IOException error) {
                    Log.w(TAG, "udp reader ended: " + error);
                    if (!conn.closed) {
                        emitStatus(id, "error", error.getMessage() == null ? "UDP socket error." : error.getMessage());
                    }
                    break;
                }
            }
        }, "native-udp-" + id);
        reader.setDaemon(true);
        reader.start();
        return conn;
    }

    private Conn openTcp(final String id, String host, int port) throws IOException {
        final Socket socket = new Socket();
        socket.setTcpNoDelay(true);
        socket.connect(new InetSocketAddress(host, port), TCP_CONNECT_TIMEOUT_MS);
        final OutputStream out = socket.getOutputStream();
        final Conn conn = new Conn(id) {
            @Override void send(byte[] data) throws IOException {
                synchronized (out) {
                    out.write(data);
                    out.flush();
                }
            }
            @Override void close() {
                closed = true;
                try { socket.close(); } catch (IOException ignored) { }
                writer.shutdownNow();
            }
        };
        Thread reader = new Thread(() -> {
            byte[] buffer = new byte[TCP_BUFFER];
            try {
                InputStream in = socket.getInputStream();
                int read;
                while (!conn.closed && (read = in.read(buffer)) >= 0) {
                    if (read > 0) emitFrame(id, buffer, read);
                }
                if (!conn.closed) emitStatus(id, "disconnected", "The TCP connection was closed by the peer.");
            } catch (IOException error) {
                if (!conn.closed) emitStatus(id, "error", error.getMessage() == null ? "TCP socket error." : error.getMessage());
            }
        }, "native-tcp-" + id);
        reader.setDaemon(true);
        reader.start();
        return conn;
    }

    @PluginMethod
    public void send(final PluginCall call) {
        final Conn conn = conns.get(call.getString("id", ""));
        String data = call.getString("data");
        if (conn == null || data == null) {
            call.reject("Unknown native socket.");
            return;
        }
        final byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
        conn.writer.execute(() -> {
            try {
                conn.send(bytes);
                txPackets.incrementAndGet();
                countIds(txIds, bytes, bytes.length);
                call.resolve();
            } catch (Exception error) {
                txErrors.incrementAndGet();
                Log.w(TAG, "send failed: " + error);
                call.reject(error.getMessage() == null ? "Send failed." : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        Conn conn = conns.remove(call.getString("id", ""));
        if (conn != null) conn.close();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (Conn conn : conns.values()) conn.close();
        conns.clear();
    }
}
