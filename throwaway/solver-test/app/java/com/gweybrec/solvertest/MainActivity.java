package com.gweybrec.solvertest;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * THROWAWAY: solves the photos picked with Seiza, ASTAP or both, with the same hint and the same star data (ASTAP's D05),
 * and lists time, memory and result. Nothing is sent anywhere: D05 is in the app, and the network is used only for
 * ASTAP's two optional databases.
 */
public class MainActivity extends Activity {
    private static final int PICK = 1;
    private static final int TIMEOUT_S = 180;
    private static final double RADIUS_DEG = 5;
    /** The CD matrix shear above which the desktop app refuses an ASTAP solution (server/astap.ts, MAX_CD_SKEW_DEG). */
    private static final double MAX_SKEW_DEG = 5;
    private static final String SF = "https://sourceforge.net/projects/astap-program/files/star_databases/";
    private static final Pattern OBJECT =
            Pattern.compile("(?<![A-Za-z0-9])(SH ?2|NGC|IC|LBN|LDN|M)[ _-]*0*(\\d+)(?!\\d)", Pattern.CASE_INSENSITIVE);
    private static final String CSV_HEAD =
            "file,engine,solved,seconds,memory_mb,ra,dec,scale_arcsec_px,hint,arcsec_from_file_wcs,arcsec_from_other_engine,detail\n";

    private Spinner engine;
    private EditText target;
    private EditText fov;
    private CheckBox blind;
    private TextView log;
    private ScrollView scroll;
    private final List<Button> actions = new ArrayList<>();
    private final StringBuilder csv = new StringBuilder(CSV_HEAD);
    private Map<String, double[]> objects;
    private volatile boolean cancelled;
    private volatile Process running;

    /** What one engine answered. */
    private static class Result {
        boolean solved;
        double ra, dec, scale, seconds;
        long memoryMb;
        String detail = "";
    }

    /** What is given to both engines; NaN when unknown. Degrees, arcseconds per pixel. */
    private static class Hint {
        double ra = Double.NaN, dec = Double.NaN, scale = Double.NaN;
        String from = "blind";
    }

    // ── Screen ───────────────────────────────────────────────────────────────

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setFitsSystemWindows(true);
        int pad = (int) (12 * getResources().getDisplayMetrics().density);

        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(pad, 0, pad, 0);
        form.addView(button("1. Prepare the star data (no network needed)", new Runnable() {
            public void run() { getStars("d05", new String[0]); }
        }));
        form.addView(button("ASTAP extra, download: fields under 0.6° (400 MB)", new Runnable() {
            public void run() { getStars("d20", new String[] {"d20_star_database.zip"}); }
        }));
        form.addView(button("ASTAP extra, download: fields over 6° (102 MB)", new Runnable() {
            public void run() {
                getStars("wide", new String[] {"g05_star_database.zip", "w08_star_database_mag08_astap.zip"});
            }
        }));
        engine = new Spinner(this);
        engine.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item,
                new String[] {"Both", "Seiza", "ASTAP"}));
        form.addView(engine);
        target = field("Target: M31, or RA Dec in degrees (empty: file header, then file name)");
        form.addView(target);
        fov = field("Field width in degrees (empty: file header, else unknown)");
        form.addView(fov);
        blind = new CheckBox(this);
        blind.setText("Blind: give no hint at all");
        form.addView(blind);
        form.addView(button("2. Pick photos and solve", new Runnable() {
            public void run() { pick(); }
        }));
        LinearLayout row = new LinearLayout(this);
        Button stop = button("Stop", new Runnable() {
            public void run() { stopAll(); }
        });
        actions.remove(stop);
        row.addView(stop);
        Button copy = button("Copy results (CSV)", new Runnable() {
            public void run() { copyCsv(); }
        });
        actions.remove(copy);
        row.addView(copy);
        form.addView(row);
        box.addView(form);

        log = new TextView(this);
        log.setTextIsSelectable(true);
        log.setTextSize(13);
        log.setPadding(pad, pad, pad, pad);
        scroll = new ScrollView(this);
        scroll.addView(log);
        box.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(box);
        say(Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE);
        say(ready("d05") ? "Star data ready." : "No star data yet: start with 1.");
    }

    private EditText field(String hint) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setTextSize(14);
        e.setSingleLine(true);
        return e;
    }

    private Button button(String text, final Runnable action) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { action.run(); }
        });
        actions.add(b);
        return b;
    }

    private void say(final String line) {
        runOnUiThread(new Runnable() {
            public void run() {
                log.append(line + "\n");
                scroll.post(new Runnable() {
                    public void run() { scroll.fullScroll(View.FOCUS_DOWN); }
                });
            }
        });
    }

    private void setBusy(final boolean busy) {
        runOnUiThread(new Runnable() {
            public void run() {
                for (Button b : actions) b.setEnabled(!busy);
            }
        });
    }

    private void stopAll() {
        cancelled = true;
        Process p = running;
        if (p != null) p.destroy();
    }

    private void copyCsv() {
        String text;
        synchronized (csv) {
            text = csv.toString();
        }
        ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("results", text));
        say("Copied.");
    }

    // ── Star data ────────────────────────────────────────────────────────────

    private File stars() { return new File(getFilesDir(), "stars"); }
    private File seizaData() { return new File(getFilesDir(), "seiza"); }
    private boolean ready(String set) { return new File(getFilesDir(), set + ".ok").exists(); }

    private interface Job { void run() throws Exception; }

    private void background(final Job job) {
        cancelled = false;
        setBusy(true);
        new Thread() {
            public void run() {
                try {
                    job.run();
                } catch (Exception e) {
                    say(cancelled ? "Stopped." : "ERROR: " + e);
                } finally {
                    setBusy(false);
                }
            }
        }.start();
    }

    private void getStars(final String set, final String[] zips) {
        background(new Job() {
            public void run() throws Exception {
                if (ready(set)) {
                    say("Already done.");
                    return;
                }
                stars().mkdirs();
                for (String zip : zips) {
                    say("Downloading " + zip + "…");
                    download(SF + zip + "/download");
                }
                if (set.equals("d05")) {
                    say("Unpacking the star data…");
                    try (AssetFileDescriptor zip = getAssets().openFd("d05.zip")) {
                        unpack(zip.createInputStream(), zip.getLength());
                    }
                    say("Preparing Seiza's files from the same stars…");
                    Map<String, String> out = runSeiza("prepare", stars().getPath(), seizaData().getPath());
                    if (!out.containsKey("total_ms")) throw new IOException("prepare failed: " + (out.containsKey("error") ? out.get("error") : lastWords(out)));
                    say("Prepared in " + Long.parseLong(out.get("total_ms")) / 1000 + " s, memory " + out.get("memory") + " MB, "
                            + out.get("stars") + " stars.");
                }
                new FileOutputStream(new File(getFilesDir(), set + ".ok")).close();
                say("Star data ready.");
            }
        });
    }

    private void download(String address) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        // SourceForge answers a browser with a waiting page, and a plain client with the file.
        c.setRequestProperty("User-Agent", "curl/8");
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            String length = c.getHeaderField("Content-Length");
            final long total = length == null ? 0 : Long.parseLong(length);
            unpack(c.getInputStream(), total);
        } finally {
            c.disconnect();
        }
    }

    /** Unpacks the star files of a zip while it is read, so that the zip itself is never stored. */
    private void unpack(InputStream from, final long total) throws IOException {
        final long[] seen = {0, 0};
        InputStream counted = new FilterInputStream(from) {
            public int read() throws IOException {
                int v = super.read();
                if (v >= 0) count(1);
                return v;
            }
            public int read(byte[] b, int o, int l) throws IOException {
                int n = super.read(b, o, l);
                if (n > 0) count(n);
                return n;
            }
            private void count(int n) throws IOException {
                if (cancelled) throw new IOException("stopped");
                seen[0] += n;
                long step = seen[0] / 20000000;
                if (step > seen[1]) {
                    seen[1] = step;
                    say("  " + seen[0] / 1000000 + " of " + total / 1000000 + " MB");
                }
            }
        };
        int files = 0;
        ZipInputStream zip = new ZipInputStream(counted);
        for (ZipEntry e = zip.getNextEntry(); e != null; e = zip.getNextEntry()) {
            String name = new File(e.getName()).getName();
            if (e.isDirectory() || !name.matches("[a-z0-9_]+\\.\\d{3,4}")) continue;
            copy(zip, new File(stars(), name));
            files++;
        }
        if (files == 0) throw new IOException("no star file in the zip");
    }

    private void copy(InputStream in, File to) throws IOException {
        byte[] buffer = new byte[1 << 16];
        try (OutputStream out = new FileOutputStream(to)) {
            for (int n = in.read(buffer); n > 0; n = in.read(buffer)) {
                if (cancelled) throw new IOException("stopped");
                out.write(buffer, 0, n);
            }
        }
    }

    // ── Photos ───────────────────────────────────────────────────────────────

    private void pick() {
        if (!ready("d05")) {
            say("Prepare the star data first: 1.");
            return;
        }
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(i, PICK);
    }

    @Override
    protected void onActivityResult(int request, int code, Intent data) {
        if (request != PICK || code != RESULT_OK || data == null) return;
        final List<Uri> photos = new ArrayList<>();
        ClipData many = data.getClipData();
        if (many != null) for (int i = 0; i < many.getItemCount(); i++) photos.add(many.getItemAt(i).getUri());
        else if (data.getData() != null) photos.add(data.getData());
        final int which = engine.getSelectedItemPosition();
        final String typedTarget = target.getText().toString().trim();
        final String typedFov = fov.getText().toString().trim().replace(',', '.');
        final boolean noHint = blind.isChecked();
        background(new Job() {
            public void run() throws Exception {
                int[] solved = new int[3];
                double[] seconds = new double[3];
                for (Uri photo : photos) {
                    if (cancelled) break;
                    try {
                        solvePhoto(photo, which, typedTarget, typedFov, noHint, solved, seconds);
                    } catch (IOException e) {
                        if (cancelled) break;
                        say("ERROR: " + e.getMessage());
                    }
                }
                say(cancelled ? "\nStopped." : "\nFinished: " + photos.size() + " photo(s).");
                for (int e = 1; e <= 2; e++) {
                    if (which == 0 || which == e) {
                        say(NAMES[e] + ": " + solved[e] + " solved, " + format("%.1f", seconds[e]) + " s in all");
                    }
                }
            }
        });
    }

    private static final String[] NAMES = {"", "Seiza", "ASTAP"};

    private void solvePhoto(Uri uri, int which, String typedTarget, String typedFov, boolean noHint, int[] solved,
            double[] seconds) throws IOException {
        String name = nameOf(uri);
        say("\n" + name);
        int dot = name.lastIndexOf('.');
        String ext = dot < 0 ? "" : name.substring(dot).toLowerCase(Locale.ROOT);
        if (!ext.matches("\\.(jpe?g|png|fits?|tiff?|xisf)")) {
            say("  skipped: not a JPEG, PNG, FITS, TIFF or XISF");
            return;
        }
        File file = new File(getCacheDir(), "photo" + ext);
        try {
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                copy(in, file);
            }
            Map<String, String> info = runSeiza("info", file.getPath());
            double width = number(info, "width");
            double height = number(info, "height");
            if (Double.isNaN(width)) {
                say("  unreadable: " + (info.containsKey("error") ? info.get("error") : lastWords(info)));
                return;
            }
            Hint hint = noHint ? new Hint() : hintFor(name, info, width, typedTarget, typedFov);
            say("  " + format("%.1f MP, %.0f MB, hint: %s", width * height / 1e6, file.length() / 1e6, hint.from));
            Result[] results = new Result[3];
            for (int e = 1; e <= 2; e++) {
                if (cancelled || (which != 0 && which != e)) continue;
                results[e] = e == 1 ? seiza(file, hint) : astap(file, ext, hint, width, height);
                seconds[e] += results[e].seconds;
                if (results[e].solved) solved[e]++;
            }
            for (int e = 1; e <= 2; e++) {
                if (results[e] != null && !cancelled) report(name, NAMES[e], results[e], results[3 - e], hint, info);
            }
        } finally {
            file.delete();
        }
    }

    private void report(String name, String engineName, Result r, Result other, Hint hint, Map<String, String> info) {
        double own = r.solved ? distance(r.ra, r.dec, number(info, "own_ra"), number(info, "own_dec")) : Double.NaN;
        double both = r.solved && other != null && other.solved ? distance(r.ra, r.dec, other.ra, other.dec) : Double.NaN;
        StringBuilder line = new StringBuilder("  " + engineName + (r.solved ? ": SOLVED " : ": failed "));
        line.append(format("%.1f s, %d MB", r.seconds, r.memoryMb));
        if (r.solved) line.append(format(", RA %.4f Dec %.4f, %.2f\"/px", r.ra, r.dec, r.scale));
        if (!Double.isNaN(own)) line.append(format(", %.0f\" from the file's own solution", own));
        if (!Double.isNaN(both)) line.append(format(", %.0f\" from the other engine", both));
        say(line + (r.detail.isEmpty() ? "" : "\n    " + r.detail));
        synchronized (csv) {
            csv.append(quote(name)).append(',').append(engineName).append(',').append(r.solved ? 1 : 0).append(',')
                    .append(format("%.2f,%d,", r.seconds, r.memoryMb))
                    .append(r.solved ? format("%.5f,%.5f,%.4f,", r.ra, r.dec, r.scale) : ",,,")
                    .append(quote(hint.from)).append(',').append(Double.isNaN(own) ? "" : format("%.1f", own)).append(',')
                    .append(Double.isNaN(both) ? "" : format("%.1f", both)).append(',').append(quote(r.detail)).append('\n');
        }
    }

    // ── Hints ────────────────────────────────────────────────────────────────

    /** Position: typed, else the header, else an object named in the file name. Scale: typed, else header, else EXIF. */
    private Hint hintFor(String name, Map<String, String> info, double width, String typedTarget, String typedFov)
            throws IOException {
        Hint h = new Hint();
        String from = "";
        double[] position = null;
        if (!typedTarget.isEmpty()) {
            String[] two = typedTarget.replace(',', ' ').trim().split("\\s+");
            if (two.length == 2 && two[0].matches("[+-]?[0-9.]+") && two[1].matches("[+-]?[0-9.]+")) {
                position = new double[] {Double.parseDouble(two[0]), Double.parseDouble(two[1])};
            } else {
                position = objectIn(typedTarget);
            }
            if (position == null) say("  target not understood: " + typedTarget);
            else from = "typed position";
        }
        if (position == null && info.containsKey("ra")) {
            position = new double[] {number(info, "ra"), number(info, "dec")};
            from = "header position";
        }
        if (position == null) {
            position = objectIn(name);
            if (position != null) from = "position from the file name";
        }
        if (position != null) {
            h.ra = position[0];
            h.dec = position[1];
        } else {
            from = "no position";
        }
        if (typedFov.matches("[0-9]*\\.?[0-9]+") && Double.parseDouble(typedFov) > 0) {
            h.scale = Double.parseDouble(typedFov) * 3600 / width;
            from += ", typed width";
        } else if (info.containsKey("scale")) {
            h.scale = number(info, "scale");
            from += ", header scale";
        } else if (info.containsKey("exif_scale")) {
            h.scale = number(info, "exif_scale");
            from += ", EXIF scale";
        } else {
            from += ", scale unknown";
        }
        h.from = from;
        return h;
    }

    private double[] objectIn(String text) throws IOException {
        if (objects == null) {
            Map<String, double[]> read = new HashMap<>();
            try (BufferedReader r = new BufferedReader(new InputStreamReader(getAssets().open("objects.tsv")))) {
                for (String l = r.readLine(); l != null; l = r.readLine()) {
                    String[] c = l.split("\t");
                    read.put(c[0], new double[] {Double.parseDouble(c[1]), Double.parseDouble(c[2])});
                }
            }
            objects = read;
        }
        Matcher m = OBJECT.matcher(text);
        while (m.find()) {
            String prefix = m.group(1).toUpperCase(Locale.ROOT).replace(" ", "");
            double[] found = objects.get(prefix + (prefix.equals("SH2") ? "-" : "") + m.group(2));
            if (found != null) return found;
        }
        return null;
    }

    // ── Engines ──────────────────────────────────────────────────────────────

    private String program(String name) {
        return new File(getApplicationInfo().nativeLibraryDir, name).getPath();
    }

    private Map<String, String> runSeiza(String... args) throws IOException {
        List<String> command = new ArrayList<>();
        command.add(program("libseiza_runner.so"));
        command.addAll(Arrays.asList(args));
        return run(command, args[0].equals("prepare") ? 900 : TIMEOUT_S);
    }

    private static String orDash(double v) { return Double.isNaN(v) ? "-" : String.valueOf(v); }

    private Result seiza(File file, Hint h) throws IOException {
        Map<String, String> out = runSeiza("solve", file.getPath(), seizaData().getPath(), orDash(h.ra), orDash(h.dec),
                String.valueOf(RADIUS_DEG), orDash(h.scale));
        Result r = measured(out);
        r.solved = "1".equals(out.get("solved"));
        if (r.solved) {
            r.ra = number(out, "ra");
            r.dec = number(out, "dec");
            r.scale = number(out, "scale");
            r.detail = "found by " + out.get("how") + ", " + out.get("matched") + " of " + out.get("stars") + " stars, " + format("rms %.1f\"", number(out, "rms_arcsec"));
        } else {
            r.detail = out.containsKey("error") ? out.get("error") : lastWords(out);
        }
        return r;
    }

    /** ASTAP with the desktop app's own settings (server/astap.ts). Its -fov is the height of the field; 0 tries them all. */
    private Result astap(File file, String ext, Hint h, double width, double height) throws IOException {
        if (ext.equals(".xisf")) {
            Result r = new Result();
            r.detail = "ASTAP does not read XISF";
            return r;
        }
        File base = new File(getCacheDir(), "astap");
        File ini = new File(getCacheDir(), "astap.ini");
        ini.delete();
        List<String> command = new ArrayList<>(Arrays.asList(program("libastap_cli.so"), "-f", file.getPath(), "-d",
                stars().getPath(), "-o", base.getPath(), "-z", "0", "-speed", "slow", "-s", "800"));
        command.addAll(Arrays.asList("-fov", Double.isNaN(h.scale) ? "0" : String.valueOf(h.scale * height / 3600)));
        if (Double.isNaN(h.ra)) {
            command.addAll(Arrays.asList("-r", "180"));
        } else {
            command.addAll(Arrays.asList("-ra", String.valueOf(h.ra / 15), "-spd", String.valueOf(h.dec + 90), "-r",
                    String.valueOf(RADIUS_DEG)));
        }
        Map<String, String> out = run(command, TIMEOUT_S);
        Result r = measured(out);
        Map<String, String> w = new HashMap<>();
        if (ini.exists()) {
            try (InputStream in = new FileInputStream(ini)) {
                readPairs(in, w, null);
            }
            ini.delete();
        }
        if (!"T".equals(w.get("PLTSOLVD"))) {
            r.detail = lastWords(out);
            return r;
        }
        double a = number(w, "CD1_1"), b = number(w, "CD1_2"), c = number(w, "CD2_1"), d = number(w, "CD2_2");
        double skew = Math.abs(90 - Math.toDegrees(Math.acos((a * b + c * d) / (Math.hypot(a, c) * Math.hypot(b, d)))));
        r.ra = number(w, "CRVAL1");
        r.dec = number(w, "CRVAL2");
        r.scale = Math.sqrt(Math.abs(a * d - b * c)) * 3600;
        r.solved = skew <= MAX_SKEW_DEG;
        if (!r.solved) r.detail = format("false match refused: %.0f° of shear", skew);
        else if (w.containsKey("WARNING")) r.detail = w.get("WARNING");
        return r;
    }

    private static Result measured(Map<String, String> out) {
        Result r = new Result();
        r.seconds = Long.parseLong(out.get("wall_ms")) / 1000.0;
        r.memoryMb = Long.parseLong(out.get("memory"));
        return r;
    }

    private static String lastWords(Map<String, String> out) {
        String why = "timeout".equals(out.get("end")) ? "stopped after " + TIMEOUT_S + " s. " : "exit code " + out.get("end") + ". ";
        return why + out.get("tail");
    }

    /** Runs a program; its key=value lines, plus wall_ms, memory (peak, MB), end (exit code) and tail (its last lines). */
    private Map<String, String> run(List<String> command, final int timeoutS) throws IOException {
        long start = SystemClock.elapsedRealtime();
        final Process p = new ProcessBuilder(command).directory(getCacheDir()).redirectErrorStream(true).start();
        running = p;
        final long[] peakKb = {0};
        final boolean[] late = {false};
        final long deadline = start + timeoutS * 1000L;
        Matcher pid = Pattern.compile("pid=(\\d+)").matcher(p.toString());
        final File status = pid.find() ? new File("/proc/" + pid.group(1) + "/status") : null;
        Thread watch = new Thread() {
            public void run() {
                while (alive(p)) {
                    if (status != null) peakKb[0] = Math.max(peakKb[0], peakOf(status));
                    if (SystemClock.elapsedRealtime() > deadline) {
                        late[0] = true;
                        p.destroy();
                    }
                    SystemClock.sleep(40);
                }
            }
        };
        watch.start();
        Map<String, String> out = new HashMap<>();
        List<String> lines = new ArrayList<>();
        int code = -1;
        try {
            if (cancelled) p.destroy();
            readPairs(p.getInputStream(), out, lines);
            code = p.waitFor();
            watch.join();
        } catch (InterruptedException e) {
            throw new IOException("interrupted");
        } finally {
            p.destroy();
            running = null;
        }
        if (cancelled) throw new IOException("stopped");
        out.put("wall_ms", String.valueOf(SystemClock.elapsedRealtime() - start));
        out.put("memory", String.valueOf(peakKb[0] / 1024));
        out.put("end", late[0] ? "timeout" : String.valueOf(code));
        StringBuilder tail = new StringBuilder();
        for (String l : lines.subList(Math.max(0, lines.size() - 3), lines.size())) tail.append(l).append(" / ");
        out.put("tail", tail.toString());
        return out;
    }

    private static void readPairs(InputStream in, Map<String, String> into, List<String> lines) throws IOException {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in))) {
            for (String l = r.readLine(); l != null; l = r.readLine()) {
                int eq = l.indexOf('=');
                if (eq > 0) into.put(l.substring(0, eq).trim(), l.substring(eq + 1).trim());
                if (lines != null && !l.trim().isEmpty()) lines.add(l.trim());
            }
        }
    }

    private static boolean alive(Process p) {
        try {
            p.exitValue();
            return false;
        } catch (IllegalThreadStateException e) {
            return true;
        }
    }

    private static long peakOf(File status) {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(status)))) {
            for (String l = r.readLine(); l != null; l = r.readLine()) {
                if (l.startsWith("VmHWM:")) return Long.parseLong(l.replaceAll("\\D", ""));
            }
        } catch (IOException e) {
            // The program has just ended.
        }
        return 0;
    }

    // ── Small helpers ────────────────────────────────────────────────────────

    private String nameOf(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        }
        return String.valueOf(uri.getLastPathSegment());
    }

    private static double number(Map<String, String> from, String key) {
        String v = from.get(key);
        if (v == null) return Double.NaN;
        try {
            return Double.parseDouble(v);
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }

    private static double distance(double ra1, double dec1, double ra2, double dec2) {
        double a = Math.toRadians(dec1), b = Math.toRadians(dec2), d = Math.toRadians(ra1 - ra2);
        double s = Math.pow(Math.sin((a - b) / 2), 2) + Math.cos(a) * Math.cos(b) * Math.pow(Math.sin(d / 2), 2);
        return Math.toDegrees(2 * Math.asin(Math.sqrt(s))) * 3600;
    }

    private static String format(String f, Object... args) { return String.format(Locale.ROOT, f, args); }
    private static String quote(String s) { return "\"" + s.replace("\"", "'") + "\""; }
}
