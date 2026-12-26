// Builds the Seiza solver where the apps look for it (docs/dev/distribution.md):
//
//   npm run solver:build              the desktop's, for this computer: build/solver/
//   npm run solver:build -- android   the phone's: build/solver-android/, with the star file of build/solver/ if it is there
//
// Needs Rust (rustup: it takes the version of rust-toolchain.toml). The phone's also needs zig, in the PATH or as ZIG=<its
// program> (`pip install ziglang` has one): it compiles the solver's one C library (zstd). The phone's is a static
// Linux program: it needs nothing of Android's own C library, nor its NDK.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const target = process.env.CARGO_TARGET_DIR ?? path.join(here, 'target');
const windows = process.platform === 'win32';
const stars = path.join(root, 'build/solver/gaia-stars.bin');

const cargo = (args, env = {}) =>
  execFileSync('cargo', ['build', '--release', '--locked', ...args], {
    cwd: here,
    stdio: 'inherit',
    env: { ...process.env, CARGO_TARGET_DIR: target, ...env },
  });

function put(from, to) {
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(from, to);
  console.log(path.relative(root, to));
}

/** The licences of the libraries built into the program, which must be given with it. */
function putLicences(to, triple) {
  const { packages } = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--format-version=1', '--locked', `--filter-platform=${triple}`],
      { cwd: here, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] },
    ),
  );
  const texts = packages
    .filter((p) => p.name !== 'seiza-solver')
    .map((p) => {
      const folder = path.dirname(p.manifest_path);
      const files = readdirSync(folder).filter((f) =>
        /^(licen[cs]e|copying|notice|copyright)/i.test(f),
      );
      const own = files
        .filter((f) => statSync(path.join(folder, f)).isFile())
        .map((f) => readFileSync(path.join(folder, f), 'utf8').trim());
      return [`${p.name} ${p.version}: ${p.license}`, p.repository ?? '', ...own].join('\n\n');
    });
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, texts.join(`\n\n${'='.repeat(80)}\n\n`) + '\n');
  console.log(path.relative(root, to));
}

/** The desktop's; CARGO_BUILD_TARGET, Rust's own setting, builds it for another kind of computer. */
function desktop() {
  const name = windows ? 'seiza-solver.exe' : 'seiza-solver';
  const triple = process.env.CARGO_BUILD_TARGET;
  const out = path.join(root, 'build/solver');
  cargo([]);
  put(path.join(target, triple ?? '', 'release', name), path.join(out, name));
  const host = /^host: (.+)$/m.exec(
    execFileSync('rustc', ['-vV'], { cwd: here, encoding: 'utf8' }),
  );
  putLicences(path.join(out, 'seiza-solver-licences.txt'), triple ?? host[1].trim());
}

/** A program Rust can call as a C tool: zig's, without the `--target` it gives, which zig does not know. */
function zigTool(tool) {
  const script = path.join(target, 'zig.mjs');
  mkdirSync(target, { recursive: true });
  writeFileSync(
    script,
    `import { spawnSync } from 'node:child_process';
const [tool, ...args] = process.argv.slice(2);
const kept = tool === 'cc' ? ['-target', 'aarch64-linux-musl', ...args.filter((a) => !a.startsWith('--target='))] : args;
const run = spawnSync(${JSON.stringify(process.env.ZIG ?? 'zig')}, [tool, ...kept], { stdio: 'inherit' });
if (run.error) console.error('zig did not start: ' + run.error.message);
process.exit(run.status ?? 1);
`,
  );
  const wrapper = path.join(target, windows ? `zig-${tool}.cmd` : `zig-${tool}`);
  writeFileSync(
    wrapper,
    windows
      ? `@"${process.execPath}" "${script}" ${tool} %*\r\n`
      : `#!/bin/sh\nexec "${process.execPath}" "${script}" ${tool} "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
  return wrapper;
}

function android() {
  const triple = 'aarch64-unknown-linux-musl';
  cargo(['--target', triple], {
    CC_aarch64_unknown_linux_musl: zigTool('cc'),
    AR_aarch64_unknown_linux_musl: zigTool('ar'),
    CFLAGS_aarch64_unknown_linux_musl: '-fno-sanitize=all',
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER: 'rust-lld',
    // Android's newer phones have memory pages of 16 KB.
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_RUSTFLAGS:
      '-C link-arg=-zmax-page-size=16384 -C link-self-contained=yes',
  });
  const out = path.join(root, 'build/solver-android');
  // Android unpacks at install only the programs named like a library.
  put(
    path.join(target, triple, 'release/seiza-solver'),
    path.join(out, 'jniLibs/arm64-v8a/libseiza_solver.so'),
  );
  putLicences(path.join(out, 'assets/seiza-solver-licences.txt'), triple);
  if (existsSync(stars)) put(stars, path.join(out, 'assets/gaia.stars'));
  else
    console.warn(
      'build/solver/gaia-stars.bin is not there: the phone app will not offer the solver',
    );
}

const [what = 'desktop'] = process.argv.slice(2);
if (what === 'android') android();
else if (what === 'desktop') desktop();
else throw new Error(`Unknown: ${what} (desktop or android)`);
