#!/usr/bin/env bash
# THROWAWAY: builds solver-test.apk without Gradle, the Android SDK manager or the NDK. Linux (Ubuntu) only.
# Needs: cargo with the aarch64-unknown-linux-musl target, `pip install ziglang` (its python in $ZIG_PYTHON), and
#   apt install aapt zipalign apksigner dalvik-exchange android-sdk-platform-23 openjdk-21-jdk-headless unzip
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${OUT:-$here/build}
target=aarch64-unknown-linux-musl
android_jar=/usr/lib/android-sdk/platforms/android-23/android.jar
astap_zip=https://sourceforge.net/projects/astap-program/files/android/astap_command-line_version_Android_aarch64.zip/download
astap_sha=b647c8f663a6496c1a72fedb876391f6032a0b98f68681b6562b3e5d746f15f9
mkdir -p "$out"
stage=$(mktemp -d "$out/stage.XXXX")
mkdir -p "$stage/lib/arm64-v8a" "$stage/assets" "$stage/classes"

# Seiza: a static program, so it needs nothing of Android's own C library. zig compiles its one C dependency (zstd).
printf '#!/bin/sh\nfor a; do shift; case "$a" in --target=*) ;; *) set -- "$@" "$a";; esac; done\nexec "%s" -m ziglang cc -target aarch64-linux-musl "$@"\n' \
  "${ZIG_PYTHON:-python3}" > "$out/zigcc"
printf '#!/bin/sh\nexec "%s" -m ziglang ar "$@"\n' "${ZIG_PYTHON:-python3}" > "$out/zigar"
chmod +x "$out/zigcc" "$out/zigar"
(
  cd "$here/seiza-runner"
  export CC_aarch64_unknown_linux_musl="$out/zigcc" AR_aarch64_unknown_linux_musl="$out/zigar" CFLAGS_aarch64_unknown_linux_musl=-fno-sanitize=all
  export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld
  export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_RUSTFLAGS="-C link-arg=-zmax-page-size=16384 -C link-self-contained=yes"
  CARGO_TARGET_DIR="$out/cargo" cargo build --release --locked --target $target
)
cp "$out/cargo/$target/release/seiza-runner" "$stage/lib/arm64-v8a/libseiza_runner.so"

# ASTAP: its official Android program, under the name Android needs to unpack it.
[ -f "$out/astap.zip" ] || curl -fsSL "$astap_zip" -o "$out/astap.zip"
echo "$astap_sha  $out/astap.zip" | sha256sum -c --quiet
unzip -p "$out/astap.zip" astap_cli > "$stage/lib/arm64-v8a/libastap_cli.so"

# ASTAP's star database, which both solvers use: in the APK, so the app needs no network.
stars=$("$here/fetch-stars.sh")
cp "$stars" "$stage/assets/d05.zip"

# The positions of the objects a file name can give.
node -e '
const rows = JSON.parse(require("fs").readFileSync(process.argv[1])).data;
const seen = new Map();
for (const r of rows) for (const id of new Set([r[0], ...(r[12] ?? [])]))
  if (/^(M|NGC|IC|LBN|LDN|SH2-)\d+$/.test(id) && !seen.has(id)) seen.set(id, `${id}\t${r[1]}\t${r[2]}`);
console.log([...seen.values()].join("\n"));' "$here/../../public/data/dso.json" > "$stage/assets/objects.tsv"

javac -nowarn -source 8 -target 8 -encoding UTF-8 -bootclasspath "$android_jar" -d "$stage/classes" $(find "$here/app/java" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$stage/classes.dex" "$stage/classes"
# -0 zip: the database is compressed already.
aapt package -f -0 zip -M "$here/app/AndroidManifest.xml" -I "$android_jar" -A "$stage/assets" -F "$stage/app.apk"
(cd "$stage" && aapt add app.apk classes.dex lib/arm64-v8a/libseiza_runner.so lib/arm64-v8a/libastap_cli.so > /dev/null)
zipalign -f 4 "$stage/app.apk" "$stage/aligned.apk"
[ -f "$out/debug.keystore" ] || keytool -genkeypair -keystore "$out/debug.keystore" -storepass android -keypass android \
  -alias test -dname "CN=Solver test" -keyalg RSA -keysize 2048 -validity 10000 2> /dev/null
apksigner sign --ks "$out/debug.keystore" --ks-pass pass:android --min-sdk-version 30 --v2-signing-enabled true --out "$out/solver-test.apk" "$stage/aligned.apk"
rm -r "$stage"
ls -l "$out/solver-test.apk"
