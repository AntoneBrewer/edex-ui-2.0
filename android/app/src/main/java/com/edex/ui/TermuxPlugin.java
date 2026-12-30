package com.edex.ui;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.TrafficStats;
import android.os.BatteryManager;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.jcraft.jsch.ChannelShell;
import com.jcraft.jsch.ChannelSftp;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.Session;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "Termux")
public class TermuxPlugin extends Plugin {
    private static final String HOST = TermuxConnectionConfig.HOST;
    private static final int PORT = TermuxConnectionConfig.PORT;
    private static final int MAX_SESSIONS = 4;
    private final Map<String, TerminalSession> sessions = new ConcurrentHashMap<>();
    private final Semaphore slots = new Semaphore(MAX_SESSIONS);
    private final ExecutorService worker = Executors.newFixedThreadPool(6);
    // Slow SFTP replies must not occupy the terminal I/O workers.
    private final ExecutorService directoryWorker = Executors.newFixedThreadPool(MAX_SESSIONS);
    private final ScheduledExecutorService directoryDeadlines = Executors.newScheduledThreadPool(MAX_SESSIONS);
    private static final long DIRECTORY_TIMEOUT_MS = 10000;
    private volatile boolean destroyed;

    private static final class TerminalSession {
        final Session ssh;
        final ChannelShell shell;
        final InputStream in;
        final OutputStream out;
        final TermuxSessionLifecycle lifecycle = new TermuxSessionLifecycle();
        final AtomicBoolean listing = new AtomicBoolean();
        TerminalSession(Session ssh, ChannelShell shell, InputStream in, OutputStream out) {
            this.ssh = ssh; this.shell = shell; this.in = in; this.out = out;
        }
        void disconnect() { try { shell.disconnect(); } finally { ssh.disconnect(); } }
    }

    private static int dimension(PluginCall call, String key, int fallback) {
        Integer value = call.getInt(key);
        return TermuxConnectionConfig.dimension(value, fallback);
    }

    private TerminalSession getSession(PluginCall call) {
        String id = call.getString("id", "");
        TerminalSession session = sessions.get(id);
        if (session == null || session.lifecycle.isClosing()) {
            call.reject("Terminal is disconnected");
            return null;
        }
        return session;
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String user = call.getString("user", "");
        String password = call.getString("password", "");
        String key = call.getString("hostKey", "").trim();
        // Only a known Termux loopback server is supported, not arbitrary remote hosts.
        // Require a public host key copied by the owner directly from Termux.
        final String knownHost;
        try { knownHost = TermuxConnectionConfig.knownHosts(user, password, key); }
        catch (IllegalArgumentException e) { call.reject(e.getMessage()); return; }
        if (destroyed || !slots.tryAcquire()) { call.reject("At most four terminal sessions"); return; }
        int cols = dimension(call, "cols", 80), rows = dimension(call, "rows", 24);
        worker.execute(() -> {
            Session ssh = null;
            ChannelShell channel = null;
            boolean added = false;
            try {
                JSch jsch = new JSch();
                jsch.setKnownHosts(new ByteArrayInputStream(knownHost.getBytes(StandardCharsets.US_ASCII)));
                ssh = jsch.getSession(user, HOST, PORT);
                ssh.setConfig("StrictHostKeyChecking", "yes");
                ssh.setConfig("server_host_key", "ecdsa-sha2-nistp256");
                ssh.setConfig("PreferredAuthentications", "password");
                ssh.setPassword(password);
                ssh.setServerAliveInterval(15000);
                ssh.setServerAliveCountMax(2);
                ssh.connect(8000);
                channel = (ChannelShell) ssh.openChannel("shell");
                channel.setPty(true);
                channel.setPtyType("xterm-256color", cols, rows, 0, 0);
                InputStream in = channel.getInputStream();
                OutputStream out = channel.getOutputStream();
                channel.connect(8000);
                String id = UUID.randomUUID().toString();
                synchronized (sessions) {
                    if (destroyed) throw new IllegalStateException("Activity closed");
                    sessions.put(id, new TerminalSession(ssh, channel, in, out));
                    added = true;
                }
                JSObject result = new JSObject(); result.put("id", id); call.resolve(result);
            } catch (Exception e) {
                if (channel != null) channel.disconnect();
                if (ssh != null) ssh.disconnect();
                call.reject("Termux connection failed. Verify sshd, password and the copied host key.");
            } finally {
                if (!added) slots.release();
            }
        });
    }

    @PluginMethod
    public void read(PluginCall call) {
        TerminalSession session = getSession(call);
        if (session == null) return;
        worker.execute(() -> {
            try {
                synchronized (session.in) {
                    int length = Math.min(65536, session.in.available());
                    byte[] bytes = new byte[length];
                    int n = length > 0 ? session.in.read(bytes) : 0;
                    JSObject result = new JSObject();
                    result.put("data", n > 0 ? Base64.encodeToString(bytes, 0, n, Base64.NO_WRAP) : "");
                    result.put("closed", (session.shell.isClosed() || !session.ssh.isConnected()) && session.in.available() == 0);
                    call.resolve(result);
                }
            } catch (Exception e) { call.reject("Terminal read failed"); }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        TerminalSession session = getSession(call);
        if (session == null) return;
        String data = call.getString("data", "");
        if (data.length() > 180000) { call.reject("Paste is too large"); return; }
        worker.execute(() -> {
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                synchronized (session.out) { session.out.write(bytes); session.out.flush(); }
                call.resolve();
            } catch (Exception e) { call.reject("Terminal write failed"); }
        });
    }

    @PluginMethod
    public void resize(PluginCall call) {
        TerminalSession session = getSession(call);
        if (session == null) return;
        int cols = dimension(call, "cols", 80), rows = dimension(call, "rows", 24);
        worker.execute(() -> {
            try { session.shell.setPtySize(cols, rows, 0, 0); call.resolve(); }
            catch (Exception e) { call.reject("Terminal resize failed"); }
        });
    }

    @PluginMethod
    public void listFiles(PluginCall call) {
        TerminalSession session = getSession(call);
        if (session == null) return;
        String path = call.getString("path", ".");
        if (path.length() > 4096 || path.indexOf('\0') >= 0) { call.reject("Invalid path"); return; }
        if (!session.listing.compareAndSet(false, true)) {
            call.reject("Directory request already in progress");
            return;
        }
        try {
            directoryWorker.execute(() -> {
                ChannelSftp sftp = null;
                TermuxListingDeadline deadline = null;
                JSObject result = null;
                boolean deliver = true;
                try {
                    if (destroyed || session.lifecycle.isClosing()) throw new IllegalStateException("Terminal closed");
                    sftp = (ChannelSftp) session.ssh.openChannel("sftp");
                    final ChannelSftp channel = sftp;
                    deadline = new TermuxListingDeadline(directoryDeadlines, DIRECTORY_TIMEOUT_MS,
                        channel::disconnect, () -> call.reject("Termux directory request timed out"));
                    sftp.connect(5000);
                    sftp.cd(TermuxConnectionConfig.literalSftpPath(path));
                    JSArray entries = new JSArray();
                    sftp.ls(".", entry -> {
                        if (entries.length() >= 500) return ChannelSftp.LsEntrySelector.BREAK;
                        String name = entry.getFilename();
                        if (!name.equals(".") && !name.equals("..")) {
                            JSObject item = new JSObject();
                            item.put("name", name); item.put("directory", entry.getAttrs().isDir());
                            item.put("size", entry.getAttrs().getSize());
                            entries.put(item);
                        }
                        return ChannelSftp.LsEntrySelector.CONTINUE;
                    });
                    JSObject listing = new JSObject();
                    listing.put("cwd", sftp.pwd()); listing.put("entries", entries);
                    listing.put("limited", entries.length() >= 500);
                    result = listing;
                } catch (Exception e) {
                    // Deliver only after releasing the channel and per-session listing guard.
                } finally {
                    if (deadline != null) deliver = deadline.finish();
                    try { if (sftp != null) sftp.disconnect(); }
                    finally { session.listing.set(false); }
                }
                if (deliver) {
                    if (result == null) call.reject("Termux directory unavailable");
                    else call.resolve(result);
                }
            });
        } catch (RejectedExecutionException e) {
            session.listing.set(false);
            call.reject("Terminal is disconnected");
        }
    }

    private void finishSession(String id, TerminalSession session) {
        session.lifecycle.finish(session::disconnect, () -> {
            if (sessions.remove(id, session)) slots.release();
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        String id = call.getString("id", "");
        TerminalSession session = sessions.get(id);
        if (session == null || !session.lifecycle.beginClose()) { call.resolve(); return; }
        // Keep the session registered until cleanup completes; destruction may cancel queued work.
        try {
            worker.execute(() -> { try { finishSession(id, session); } finally { call.resolve(); } });
        } catch (RejectedExecutionException e) {
            try { finishSession(id, session); } finally { call.resolve(); }
        }
    }

    @PluginMethod
    public void openTermux(PluginCall call) {
        Intent launch = getContext().getPackageManager().getLaunchIntentForPackage("com.termux");
        if (launch == null) { call.reject("Install Termux from its official distribution first"); return; }
        try { getActivity().startActivity(launch); call.resolve(); }
        catch (Exception e) { call.reject("Could not open Termux"); }
    }

    @PluginMethod
    public void telemetry(PluginCall call) {
        JSObject data = new JSObject();
        ActivityManager manager = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
        if (manager != null) {
            manager.getMemoryInfo(memory);
            data.put("totalRam", memory.totalMem);
            data.put("availableRam", memory.availMem);
        }
        Intent battery = getContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (battery != null) {
            int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            int temp = battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE);
            if (level >= 0 && scale > 0) data.put("battery", 100.0 * level / scale);
            if (temp != Integer.MIN_VALUE) data.put("batteryCelsius", temp / 10.0);
        }
        long rx = TrafficStats.getTotalRxBytes(), tx = TrafficStats.getTotalTxBytes();
        if (rx >= 0) data.put("rxBytes", rx);
        if (tx >= 0) data.put("txBytes", tx);
        data.put("abi", Build.SUPPORTED_ABIS.length == 0 ? "Unknown" : Build.SUPPORTED_ABIS[0]);
        data.put("android", Build.VERSION.RELEASE);
        data.put("processors", Runtime.getRuntime().availableProcessors());
        call.resolve(data);
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (sessions) {
            destroyed = true;
            for (Map.Entry<String, TerminalSession> entry : sessions.entrySet())
                finishSession(entry.getKey(), entry.getValue());
        }
        directoryWorker.shutdownNow();
        directoryDeadlines.shutdownNow();
        worker.shutdownNow();
        super.handleOnDestroy();
    }
}
