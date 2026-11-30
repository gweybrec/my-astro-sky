package com.gweybrec.myastrosky.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.GnssClock;
import android.location.GnssMeasurement;
import android.location.GnssMeasurementsEvent;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;

/**
 * The precise time of the goto initialisation page (src/precise-clock-native.ts): an online time server (SNTP over
 * UDP, only the phone's address is sent) and, when the position is allowed, the satellites' time: raw GNSS
 * measurements (well under a millisecond) or else the time stamp of a fix (tens of milliseconds). Both are anchored
 * to `elapsedRealtimeNanos`, so a delay in delivering them does not count. While started, each sample is sent to the
 * page as `sample` with the UTC time at the moment it is sent; the page keeps the best one.
 */
@CapacitorPlugin(name = "PreciseClock")
public class PreciseClockPlugin extends Plugin {
    private static final String[] NTP_SERVERS = {"pool.ntp.org", "time.google.com"};
    private static final long NTP_EVERY_MS = 60_000L;
    private static final int NTP_TIMEOUT_MS = 3000;
    /** Seconds between 1900 (NTP) and 1970 (Unix). */
    private static final long NTP_TO_UNIX_S = 2_208_988_800L;
    private static final long GPS_EPOCH_MS = 315_964_800_000L;
    /** GPS − UTC as of 2026, used when the receiver does not give its own. */
    private static final int GPS_UTC_LEAP_SECONDS = 18;
    /**
     * A position fix dates its UTC time by when Android hands the fix over, which can lag by up to a second on some
     * receivers (0.9 s measured on a Galaxy A16): its time is good to about a second only.
     */
    private static final long FIX_UNCERTAINTY_MS = 1000L;
    /** At most one satellite sample every this many ms (the receiver gives one a second). */
    private static final long GNSS_EVERY_MS = 10_000L;

    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean running = false;
    private Thread ntpThread;
    private boolean gnssListening = false;
    private boolean hasRaw = false;
    private long lastGnssSentMs = 0;

    @PluginMethod
    public void start(PluginCall call) {
        if (!running) {
            running = true;
            startNtp();
            startGnss();
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopAll();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stopAll();
        super.handleOnDestroy();
    }

    private void stopAll() {
        running = false;
        if (ntpThread != null) ntpThread.interrupt();
        ntpThread = null;
        stopGnss();
    }

    /** Sends a sample: `utcMs` was true at `anchorMs` of the monotonic clock; the page gets the time of now. */
    private void send(String source, long utcMs, long anchorMs, long uncertaintyMs) {
        if (!running) return;
        JSObject data = new JSObject();
        data.put("source", source);
        data.put("utcNowMs", utcMs + (SystemClock.elapsedRealtime() - anchorMs));
        data.put("uncertaintyMs", uncertaintyMs);
        notifyListeners("sample", data);
    }

    // ── Online time server ───────────────────────────────────────────────────────────────────────

    private void startNtp() {
        ntpThread = new Thread(() -> {
            while (running && !Thread.currentThread().isInterrupted()) {
                for (String server : NTP_SERVERS) {
                    if (queryNtp(server)) break;
                }
                try {
                    Thread.sleep(NTP_EVERY_MS);
                } catch (InterruptedException e) {
                    return;
                }
            }
        }, "precise-clock-ntp");
        ntpThread.start();
    }

    private boolean queryNtp(String host) {
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.setSoTimeout(NTP_TIMEOUT_MS);
            byte[] buf = new byte[48];
            buf[0] = 0x23; // version 4, client
            InetAddress address = InetAddress.getByName(host);
            DatagramPacket request = new DatagramPacket(buf, buf.length, address, 123);
            long sentAt = SystemClock.elapsedRealtime();
            socket.send(request);
            DatagramPacket reply = new DatagramPacket(new byte[48], 48);
            socket.receive(reply);
            long receivedAt = SystemClock.elapsedRealtime();
            byte[] r = reply.getData();
            int mode = r[0] & 0x7;
            int stratum = r[1] & 0xff;
            if (mode != 4 || stratum == 0 || stratum > 15) return false;
            long serverReceived = ntpMs(r, 32);
            long serverSent = ntpMs(r, 40);
            long roundTrip = (receivedAt - sentAt) - (serverSent - serverReceived);
            if (roundTrip < 0) roundTrip = 0;
            // The reply left the server half a round trip before it arrived.
            send("ntp", serverSent + roundTrip / 2, receivedAt, Math.max(1, roundTrip / 2));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static long ntpMs(byte[] b, int at) {
        long seconds = 0;
        for (int i = 0; i < 4; i++) seconds = (seconds << 8) | (b[at + i] & 0xff);
        long fraction = 0;
        for (int i = 4; i < 8; i++) fraction = (fraction << 8) | (b[at + i] & 0xff);
        return (seconds - NTP_TO_UNIX_S) * 1000L + (fraction * 1000L >>> 32);
    }

    // ── Satellites ───────────────────────────────────────────────────────────────────────────────

    private LocationManager locationManager() {
        return (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
    }

    private void startGnss() {
        Context context = getContext();
        if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) return;
        LocationManager lm = locationManager();
        if (lm == null) return;
        main.post(() -> {
            if (!running || gnssListening) return;
            try {
                hasRaw = false;
                lastGnssSentMs = 0;
                lm.registerGnssMeasurementsCallback(measurements, main);
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, fixes, Looper.getMainLooper());
                gnssListening = true;
            } catch (SecurityException | IllegalArgumentException e) {
                gnssListening = false;
            }
        });
    }

    private void stopGnss() {
        LocationManager lm = locationManager();
        main.post(() -> {
            if (!gnssListening || lm == null) return;
            gnssListening = false;
            try {
                lm.unregisterGnssMeasurementsCallback(measurements);
                lm.removeUpdates(fixes);
            } catch (Exception ignored) {
                // Already stopped.
            }
        });
    }

    private boolean gnssDue(long anchorMs) {
        if (lastGnssSentMs != 0 && anchorMs - lastGnssSentMs < GNSS_EVERY_MS) return false;
        lastGnssSentMs = anchorMs;
        return true;
    }

    private final GnssMeasurementsEvent.Callback measurements = new GnssMeasurementsEvent.Callback() {
        @Override
        public void onGnssMeasurementsReceived(GnssMeasurementsEvent event) {
            GnssClock clock = event.getClock();
            // The clock's anchor on the monotonic clock exists from Android 10; older phones use the fixes.
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
            if (!clock.hasFullBiasNanos() || !clock.hasElapsedRealtimeNanos()) return;
            // The clock comes from the sky only once a satellite's time of week is known; before that (indoors) the
            // receiver runs on the time the phone gave it, which is no better than the phone's own.
            if (!towKnown(event)) return;
            int leap = clock.hasLeapSecond() ? clock.getLeapSecond() : GPS_UTC_LEAP_SECONDS;
            long gpsNanos = clock.getTimeNanos()
                    - (clock.getFullBiasNanos() + (long) (clock.hasBiasNanos() ? clock.getBiasNanos() : 0));
            long utcMs = GPS_EPOCH_MS + gpsNanos / 1_000_000L - leap * 1000L;
            long anchorMs = clock.getElapsedRealtimeNanos() / 1_000_000L;
            long uncertainty = clock.hasBiasUncertaintyNanos()
                    ? Math.max(1L, (long) (clock.getBiasUncertaintyNanos() / 1e6)) : 1L;
            // How well Android tied the receiver's clock to the monotonic one adds to it.
            if (clock.hasElapsedRealtimeUncertaintyNanos()) {
                uncertainty += (long) Math.ceil(clock.getElapsedRealtimeUncertaintyNanos() / 1e6);
            }
            boolean first = !hasRaw;
            hasRaw = true;
            if (first || gnssDue(anchorMs)) {
                lastGnssSentMs = anchorMs;
                send("gnssRaw", utcMs, anchorMs, uncertainty);
            }
        }
    };

    /** True when at least one satellite's time of week was decoded or is known. */
    private static boolean towKnown(GnssMeasurementsEvent event) {
        for (GnssMeasurement m : event.getMeasurements()) {
            int state = m.getState();
            if ((state & (GnssMeasurement.STATE_TOW_DECODED | GnssMeasurement.STATE_TOW_KNOWN)) != 0) return true;
        }
        return false;
    }

    private final LocationListener fixes = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            if (hasRaw || location.getTime() <= 0) return;
            long anchorMs = location.getElapsedRealtimeNanos() / 1_000_000L;
            if (gnssDue(anchorMs)) send("gnssFix", location.getTime(), anchorMs, FIX_UNCERTAINTY_MS);
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}
    };
}
