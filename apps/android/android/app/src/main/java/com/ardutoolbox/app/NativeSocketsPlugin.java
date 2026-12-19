package com.ardutoolbox.app;

import android.util.Base64;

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
                    remote[0] = new InetSocketAddress(packet.getAddress(), packet.getPort());
                    emitFrame(id, buffer, packet.getLength());
                } catch (IOException error) {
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
                call.resolve();
            } catch (Exception error) {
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
