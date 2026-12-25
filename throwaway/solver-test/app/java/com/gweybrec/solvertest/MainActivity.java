package com.gweybrec.solvertest;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.DocumentsContract;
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
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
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
    private static final int FOLDER = 2;
    private static final int TIMEOUT_S = 180;
    /** In a folder test, the longest a solve may take: nobody waits longer in an app, and a folder must end one day. */
    private static final int FOLDER_TIMEOUT_S = 60;
    /** After so many timeouts in a row with no information at all, an engine is not tried that way again in the folder. */
    private static final int GIVE_UP = 3;
    private static final double RADIUS_DEG = 5;
    /** The CD matrix shear above which the desktop app refuses an ASTAP solution (server/astap.ts, MAX_CD_SKEW_DEG). */
    private static final double MAX_SKEW_DEG = 5;
    private static final String SF = "https://sourceforge.net/projects/astap-program/files/star_databases/";
    private static final Pattern OBJECT =
            Pattern.compile("(?<![A-Za-z0-9])(SH ?2|NGC|IC|LBN|LDN|M)[ _-]*0*(\\d+)(?!\\d)", Pattern.CASE_INSENSITIVE);
    private static final String CSV_HEAD =
            "device,group,file,telescope,megapixels,engine,given,solved,check,seconds,memory_mb,ra,dec,scale_arcsec_px,field_width_deg,"
                    + "hint,arcsec_from_file_wcs,detail\n";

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
    private volatile boolean visible;
    /** The app left the screen during the solve: Android slows it down then, so its time means nothing. */
    private volatile boolean left;

    /** What one engine answered. */
    private static class Result {
        boolean solved;
        double ra, dec, scale, seconds;
        long memoryMb;
        boolean timeout;
        int engine;
        String given = "", check = "", detail = "";
    }

    /** A photo copied to the cache, and what its file says. */
    private static class Photo {
        File file;
        String group = "", name, ext;
        Map<String, String> info;
        double width, height;
        final List<Result> results = new ArrayList<>();
        final Map<Result, String> hints = new HashMap<>();
    }

    private static class Entry {
        Uri uri;
        String group, name;
    }

    /** What is given to both engines; NaN when unknown. Degrees, arcseconds per pixel. */
    private static class Hint {
        double ra = Double.NaN, dec = Double.NaN, scale = Double.NaN;
        String from = "none";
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
        form.addView(button("3. Test a whole folder (ignores the fields above)", new Runnable() {
            public void run() { pickFolder(); }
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

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
    }

    @Override
    protected void onStop() {
        super.onStop();
        visible = false;
        left = true;
        if (running != null) say("WARNING: the app left the screen; the time of this solve will be wrong.");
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
                    Map<String, String> out = runSeiza(900, "prepare", stars().getPath(), seizaData().getPath());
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

    private void pickFolder() {
        if (!ready("d05")) {
            say("Prepare the star data first: 1.");
            return;
        }
        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), FOLDER);
    }

    @Override
    protected void onActivityResult(int request, int code, final Intent data) {
        if (code != RESULT_OK || data == null) return;
        final int which = engine.getSelectedItemPosition();
        if (request == FOLDER) {
            background(new Job() {
                public void run() throws Exception { testFolder(data.getData(), which); }
            });
            return;
        }
        final List<Uri> photos = new ArrayList<>();
        ClipData many = data.getClipData();
        if (many != null) for (int i = 0; i < many.getItemCount(); i++) photos.add(many.getItemAt(i).getUri());
        else if (data.getData() != null) photos.add(data.getData());
        final String typedTarget = target.getText().toString().trim();
        final String typedFov = fov.getText().toString().trim().replace(',', '.');
        final boolean noHint = blind.isChecked();
        background(new Job() {
            public void run() throws Exception {
                List<Photo> done = new ArrayList<>();
                for (Uri uri : photos) {
                    if (cancelled) break;
                    Photo p = null;
                    try {
                        p = open(uri, nameOf(uri), "");
                        if (p == null) continue;
                        Hint hint = noHint ? new Hint() : hintFor(p.name, p.info, p.width, typedTarget, typedFov);
                        solve(p, noHint ? "nothing" : "hints", hint, which, false, TIMEOUT_S);
                    } catch (IOException e) {
                        if (!cancelled) say("  ERROR: " + e.getMessage());
                    } finally {
                        if (p != null) {
                            finish(p);
                            done.add(p);
                        }
                    }
                }
                summary(done);
            }
        });
    }

    private static final String[] NAMES = {"", "Seiza", "ASTAP"};

    /** Copies a photo to the cache and reads what it says about itself; null when it cannot be tested. */
    private Photo open(Uri uri, String name, String group) throws IOException {
        say("\n" + (group.isEmpty() ? "" : group + "/") + name);
        Photo p = new Photo();
        p.name = name;
        p.group = group;
        p.ext = extension(name);
        if (p.ext.isEmpty()) {
            say("  skipped: not a JPEG, PNG, FITS, TIFF or XISF");
            return null;
        }
        p.file = new File(getCacheDir(), "photo" + (p.ext.equals(".fts") ? ".fit" : p.ext));
        boolean kept = false;
        try {
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) throw new IOException("the file cannot be opened");
                copy(in, p.file);
            }
            p.info = runSeiza(TIMEOUT_S, "info", p.file.getPath());
            p.width = number(p.info, "width");
            p.height = number(p.info, "height");
            String kind = p.info.containsKey("image_type") ? p.info.get("image_type") : "";
            if (Double.isNaN(p.width)) {
                say("  unreadable: " + (p.info.containsKey("error") ? p.info.get("error") : lastWords(p.info)));
            } else if (kind.toLowerCase(Locale.ROOT).matches(".*(dark|flat|bias|offset).*")) {
                say("  skipped: a calibration frame (" + kind + ")");
            } else {
                kept = true;
            }
        } finally {
            if (!kept) p.file.delete();
        }
        if (!kept) return null;
        say("  " + format("%.1f MP, %.0f MB", p.width * p.height / 1e6, p.file.length() / 1e6)
                + (p.info.containsKey("telescope") ? ", " + p.info.get("telescope") : ""));
        return p;
    }

    /** Solves a photo with the engines chosen (0: both), given the same hint, and adds their results to the photo's. */
    private void solve(Photo p, String given, Hint hint, int which, boolean astapFirst, int timeoutS) throws IOException {
        say("  given " + given + ": " + hint.from);
        for (int i = 1; i <= 2; i++) {
            int e = astapFirst ? 3 - i : i;
            if (cancelled || (which != 0 && which != e)) continue;
            Result r = e == 1 ? seiza(p.file, hint, timeoutS) : astap(p.file, p.ext, hint, p.width, p.height, timeoutS);
            r.engine = e;
            r.given = given;
            if (left) r.detail = "THE APP WAS NOT ON SCREEN, wrong time. " + r.detail;
            double field = hint.scale * p.width / 3600;
            if (e == 2 && ((field < 0.6 && !ready("d20")) || (field > 6 && !ready("wide")))) {
                r.detail = "Without ASTAP's extra stars for this field. " + r.detail;
            }
            p.results.add(r);
            say("    " + NAMES[e] + (r.solved ? ": SOLVED " : ": failed ") + format("%.1f s, %d MB", r.seconds, r.memoryMb)
                    + (r.solved ? format(", RA %.4f Dec %.4f, %.2f\"/px", r.ra, r.dec, r.scale) : "")
                    + (r.detail.isEmpty() ? "" : "\n      " + r.detail));
            p.hints.put(r, hint.from);
        }
    }

    /** Once all its solves are done: checks the solutions of a photo against each other, and writes its lines. */
    private void finish(Photo p) {
        p.file.delete();
        double ownRa = number(p.info, "own_ra"), ownDec = number(p.info, "own_dec");
        for (Result r : p.results) {
            double fieldDeg = r.solved ? r.scale * p.width / 3600 : Double.NaN;
            double own = r.solved ? distance(r.ra, r.dec, ownRa, ownDec) : Double.NaN;
            if (r.solved) {
                // The same place: within a tenth of the field.
                double near = fieldDeg * 360;
                boolean agrees = false, differs = false;
                for (Result o : p.results) {
                    if (!o.solved || o == r) continue;
                    if (distance(r.ra, r.dec, o.ra, o.dec) > near) differs = true;
                    else if (o.engine != r.engine) agrees = true;
                }
                if (!Double.isNaN(own)) r.check = own <= near ? "right" : agrees && !differs ? "both agree against the file" : "WRONG";
                else r.check = differs ? "DISPUTED" : agrees ? "both agree" : "unconfirmed";
                if (r.check.equals("WRONG") || r.check.equals("DISPUTED")) {
                    say("  " + r.check + ": " + NAMES[r.engine] + ", given " + r.given
                            + (Double.isNaN(own) ? "" : format(", %.1f° from the file's own solution", own / 3600)));
                }
            }
            synchronized (csv) {
                csv.append(quote(Build.MODEL)).append(',').append(quote(p.group)).append(',').append(quote(p.name)).append(',')
                        .append(quote(p.info.containsKey("telescope") ? p.info.get("telescope") : "")).append(',')
                        .append(format("%.1f", p.width * p.height / 1e6)).append(',').append(NAMES[r.engine]).append(',')
                        .append(r.given).append(',').append(r.solved ? 1 : 0).append(',').append(r.check).append(',')
                        .append(format("%.2f,%d,", r.seconds, r.memoryMb))
                        .append(r.solved ? format("%.5f,%.5f,%.4f,%.3f,", r.ra, r.dec, r.scale, fieldDeg) : ",,,,")
                        .append(quote(p.hints.get(r))).append(',').append(Double.isNaN(own) ? "" : format("%.1f", own))
                        .append(',').append(quote(r.detail)).append('\n');
            }
        }
    }

    // ── Folder test ──────────────────────────────────────────────────────────

    /**
     * Every photo of the folder and its subfolders, three times at most: given all the file says, given the scale alone
     * (the telescope is known, not the target), given nothing.
     */
    private void testFolder(Uri tree, int which) throws IOException {
        List<Entry> entries = new ArrayList<>();
        int others = list(tree, DocumentsContract.getTreeDocumentId(tree), "", entries);
        Collections.sort(entries, new java.util.Comparator<Entry>() {
            public int compare(Entry a, Entry b) { return (a.group + "/" + a.name).compareTo(b.group + "/" + b.name); }
        });
        say("\n" + entries.size() + " photo(s) to test, " + others + " other file(s) ignored.");
        if (entries.isEmpty()) return;
        say("Keep the app on screen, and the phone on its charger. Stop keeps the results so far.");
        synchronized (csv) {
            csv.setLength(0);
            csv.append(CSV_HEAD);
        }
        String results = "solver-test-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(new Date()) + ".csv";
        Uri saved = null;
        List<Photo> done = new ArrayList<>();
        int[] timeouts = new int[3];
        for (int i = 0; i < entries.size() && !cancelled; i++) {
            Entry entry = entries.get(i);
            say("\n[" + (i + 1) + "/" + entries.size() + "]");
            Photo p = null;
            try {
                p = open(entry.uri, entry.name, entry.group);
                if (p == null) continue;
                // Each engine goes first for every other photo, since the phone slows down as it warms up.
                boolean astapFirst = i % 2 == 1;
                Hint all = hintFor(p.name, p.info, p.width, "", "");
                boolean position = !Double.isNaN(all.ra), scale = !Double.isNaN(all.scale);
                if (position || scale) solve(p, "hints", all, which, astapFirst, FOLDER_TIMEOUT_S);
                if (position && scale) {
                    Hint h = new Hint();
                    h.scale = all.scale;
                    h.from = "scale only";
                    solve(p, "scale", h, which, astapFirst, FOLDER_TIMEOUT_S);
                }
                for (int n = 1; n <= 2; n++) {
                    int e = astapFirst ? 3 - n : n;
                    if (which != 0 && which != e) continue;
                    if (timeouts[e] >= GIVE_UP) {
                        say("  given nothing: " + NAMES[e] + " not tried, it timed out " + GIVE_UP + " times in a row");
                        continue;
                    }
                    int before = p.results.size();
                    solve(p, "nothing", new Hint(), e, false, FOLDER_TIMEOUT_S);
                    if (p.results.size() > before) timeouts[e] = p.results.get(before).timeout ? timeouts[e] + 1 : 0;
                }
            } catch (Exception e) {
                if (!cancelled) say("  ERROR: " + e);
            } finally {
                if (p != null) {
                    finish(p);
                    done.add(p);
                    saved = save(results, saved);
                }
            }
        }
        summary(done);
        if (saved != null) say("Results saved: Download/" + results);
    }

    /** Adds the photos under a folder to the list, and returns how many other files it holds. */
    private int list(Uri tree, String folder, String path, List<Entry> into) {
        int others = 0;
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder);
        String[] columns = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE};
        try (Cursor c = getContentResolver().query(children, columns, null, null, null)) {
            while (c != null && c.moveToNext()) {
                String name = String.valueOf(c.getString(1));
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) {
                    others += list(tree, c.getString(0), path.isEmpty() ? name : path + "/" + name, into);
                } else if (extension(name).isEmpty()) {
                    others++;
                } else {
                    Entry e = new Entry();
                    e.uri = DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0));
                    e.name = name;
                    e.group = path;
                    into.add(e);
                }
            }
        }
        return others;
    }

    /** Writes the results so far to the phone's Download folder, after each photo, so that nothing is lost. */
    private Uri save(String name, Uri uri) {
        try {
            if (uri == null) {
                ContentValues v = new ContentValues();
                v.put("_display_name", name);
                v.put("mime_type", "text/csv");
                v.put("relative_path", "Download");
                uri = getContentResolver().insert(Uri.parse("content://media/external/downloads"), v);
                if (uri == null) throw new IOException("refused by the phone");
            }
            String text;
            synchronized (csv) {
                text = csv.toString();
            }
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                out.write(text.getBytes("UTF-8"));
            }
        } catch (Exception e) {
            say("  The results could not be saved (use Copy results): " + e);
        }
        return uri;
    }

    /** By folder (else by the telescope the file names), given and engine: solved, wrong, median time, most memory. */
    private void summary(List<Photo> photos) {
        Map<String, List<Result>> groups = new LinkedHashMap<>();
        for (String given : new String[] {"hints", "scale", "nothing"}) {
            for (int e = 1; e <= 2; e++) {
                for (Photo p : photos) {
                    String group = !p.group.isEmpty() ? p.group : p.info.containsKey("telescope") ? p.info.get("telescope") : "Photos";
                    for (Result r : p.results) {
                        if (r.engine != e || !r.given.equals(given)) continue;
                        for (String g : new String[] {"ALL", group}) {
                            String key = g + "\t" + NAMES[e] + ", given " + given;
                            if (!groups.containsKey(key)) groups.put(key, new ArrayList<Result>());
                            groups.get(key).add(r);
                        }
                    }
                }
            }
        }
        List<String> names = new ArrayList<>();
        for (String key : groups.keySet()) {
            String g = key.substring(0, key.indexOf('\t'));
            if (!names.contains(g)) names.add(g);
        }
        names.remove("ALL");
        Collections.sort(names);
        if (names.size() != 1) names.add("ALL");
        say("\n" + (cancelled ? "Stopped. " : "Finished. ") + photos.size() + " photo(s) tested.");
        for (String g : names) {
            if (!groups.isEmpty()) say(g);
            for (Map.Entry<String, List<Result>> e : groups.entrySet()) {
                if (!e.getKey().startsWith(g + "\t")) continue;
                int solved = 0, wrong = 0;
                long memory = 0;
                List<Double> times = new ArrayList<>();
                for (Result r : e.getValue()) {
                    memory = Math.max(memory, r.memoryMb);
                    if (r.check.equals("WRONG") || r.check.equals("DISPUTED")) wrong++;
                    if (!r.solved) continue;
                    solved++;
                    times.add(r.seconds);
                }
                Collections.sort(times);
                say("  " + e.getKey().substring(g.length() + 1) + ": " + solved + "/" + e.getValue().size() + " solved"
                        + (wrong > 0 ? " (" + wrong + " WRONG OR DISPUTED)" : "")
                        + (times.isEmpty() ? "" : format(", median %.1f s, longest %.1f s", times.get(times.size() / 2), times.get(times.size() - 1)))
                        + ", " + memory + " MB");
            }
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

    private Map<String, String> runSeiza(int timeoutS, String... args) throws IOException {
        List<String> command = new ArrayList<>();
        command.add(program("libseiza_runner.so"));
        command.addAll(Arrays.asList(args));
        return run(command, timeoutS);
    }

    private static String orDash(double v) { return Double.isNaN(v) ? "-" : String.valueOf(v); }

    private Result seiza(File file, Hint h, int timeoutS) throws IOException {
        Map<String, String> out = runSeiza(timeoutS, "solve", file.getPath(), seizaData().getPath(), orDash(h.ra), orDash(h.dec),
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
    private Result astap(File file, String ext, Hint h, double width, double height, int timeoutS)
            throws IOException {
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
            // Without a start position, ASTAP would take the one of the file's header, which Seiza is not given.
            command.addAll(Arrays.asList("-ra", "0", "-spd", "90", "-r", "180"));
        } else {
            command.addAll(Arrays.asList("-ra", String.valueOf(h.ra / 15), "-spd", String.valueOf(h.dec + 90), "-r",
                    String.valueOf(RADIUS_DEG)));
        }
        Map<String, String> out = run(command, timeoutS);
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
        r.timeout = "timeout".equals(out.get("end"));
        return r;
    }

    private static String lastWords(Map<String, String> out) {
        String why = "timeout".equals(out.get("end")) ? "stopped after " + Long.parseLong(out.get("wall_ms")) / 1000 + " s. " : "exit code " + out.get("end") + ". ";
        return why + out.get("tail");
    }

    /** Runs a program; its key=value lines, plus wall_ms, memory (peak, MB), end (exit code) and tail (its last lines). */
    private Map<String, String> run(List<String> command, final int timeoutS) throws IOException {
        left = !visible;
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
                    SystemClock.sleep(10);
                }
            }
        };
        watch.start();
        Map<String, String> out = new HashMap<>();
        List<String> lines = new ArrayList<>();
        int code = -1;
        try {
            if (cancelled) p.destroy();
            IOException broken = null;
            try {
                readPairs(p.getInputStream(), out, lines);
            } catch (IOException e) {
                // Stopping a program closes its output.
                broken = e;
            }
            code = p.waitFor();
            watch.join();
            if (broken != null && !late[0] && !cancelled) throw broken;
        } catch (InterruptedException e) {
            throw new IOException("interrupted");
        } finally {
            p.destroy();
            running = null;
        }
        if (cancelled) throw new IOException("stopped");
        out.put("wall_ms", String.valueOf(SystemClock.elapsedRealtime() - start));
        // Seiza gives its own peak: it is often done before it could be watched.
        if (out.containsKey("peak_kb")) peakKb[0] = Math.max(peakKb[0], Long.parseLong(out.get("peak_kb")));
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
                // For an instant the new process is still a copy of this app.
                if (l.startsWith("Name:") && !l.contains("libseiza") && !l.contains("libastap")) return 0;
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

    /** The extension of a photo both engines, or Seiza alone, can read; else empty. */
    private static String extension(String name) {
        String ext = name.substring(Math.max(0, name.lastIndexOf('.'))).toLowerCase(Locale.ROOT);
        return ext.matches("\\.(jpe?g|png|fits?|fts|tiff?|xisf)") && !name.startsWith(".") ? ext : "";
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
