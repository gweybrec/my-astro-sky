package com.gweybrec.myastrosky.app;

import android.content.res.AssetFileDescriptor;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Runs the Seiza solver on a photo (src/seiza-native.ts). It is a separate program packed in the APK like a library, the
 * only place Android lets an app run one from, and it reads its star file in place inside the APK, so that the phone
 * keeps it once. An app built without them answers that it is not available.
 */
@CapacitorPlugin(name = "Seiza")
public class SeizaPlugin extends Plugin {
    private static final String STARS = "gaia.stars";

    private File program() {
        return new File(getContext().getApplicationInfo().nativeLibraryDir, "libseiza_solver.so");
    }

    /** Where the star file starts inside the APK; fails when the app has none. */
    private long starsOffset() throws IOException {
        try (AssetFileDescriptor stars = getContext().getAssets().openFd(STARS)) {
            return stars.getStartOffset();
        }
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        boolean available = program().exists();
        try {
            starsOffset();
        } catch (IOException e) {
            available = false;
        }
        call.resolve(new JSObject().put("available", available));
    }

    /** Solves the photo at `photo` (a file address): resolves with what the program printed (`output`). */
    @PluginMethod
    public void solve(PluginCall call) {
        String photo = Uri.parse(call.getString("photo", "")).getPath();
        String ra = call.getString("ra");
        String dec = call.getString("dec");
        String scales = call.getString("scales");
        long timeoutMs = call.getInt("timeoutMs", 120_000);
        if (photo == null || ra == null || dec == null || scales == null) {
            call.reject("photo, ra, dec and scales are required");
            return;
        }
        new Thread(() -> {
            File temp = new File(getContext().getCacheDir(), "seiza-" + UUID.randomUUID());
            ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
            try {
                if (!temp.mkdirs()) throw new IOException("No temporary folder");
                Process process = new ProcessBuilder(
                    program().getPath(), photo, getContext().getApplicationInfo().sourceDir, temp.getPath(),
                    ra, dec, scales, String.valueOf(starsOffset())).redirectErrorStream(true).start();
                timer.schedule(process::destroyForcibly, timeoutMs, TimeUnit.MILLISECONDS);
                String output = readAll(process.getInputStream());
                process.waitFor();
                call.resolve(new JSObject().put("output", output));
            } catch (IOException | InterruptedException e) {
                call.reject(e.getMessage(), e);
            } finally {
                timer.shutdownNow();
                File[] files = temp.listFiles();
                if (files != null) for (File file : files) file.delete();
                temp.delete();
            }
        }, "seiza").start();
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        return out.toString("UTF-8");
    }
}
