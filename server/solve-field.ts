import { execFile } from 'child_process';
import { promisify } from 'util';
import { promises as fsp, existsSync } from 'fs';
import os from 'os';
import path from 'path';
import { SCALE_TOLERANCE } from '@myastrosky/core/domain/solve';
import { decodeTiffToFloat, tiffBitsPerSample } from '@myastrosky/core/raw-decode/tiff-decoder';
import { parseFITSHeader, wcsToCorrespondences } from './wcs-reader.js';
import { placeSolverInput } from './solver-input.js';
import type { WCSData } from './wcs-reader.js';
import { normalizeDSOAliases } from './dso-utils.js';
import { settings } from './services.js';
import { shouldUseWSL, wrapExecForWSL, wslPath } from './wsl-utils.js';
import { msg } from './messages.js';
import type { ServerLang } from './messages.js';
import { logDebug, logInfo } from '@myastrosky/core/platform/log';
import { logServerError } from './logger.js';

const execFileAsync = promisify(execFile);

// Build the raw-output snippet shown in the error-details collapsible: the command
// that was run (with the user's filename) followed by the last few non-empty lines
// of solver output. Returns undefined when there is nothing useful.
function buildDiagnostics(output: string | undefined, command?: string): string | undefined {
  const snippet = (output ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(-6)
    .join('\n');
  if (command) {
    return snippet ? `$ ${command}\n\n${snippet}` : `$ ${command}`;
  }
  return snippet || undefined;
}

const loggedVersions = new Set<string>();
async function logSolverVersion(
  bin: string,
  versionArgs: string[],
  useWSL: boolean,
): Promise<void> {
  if (loggedVersions.has(bin)) return;
  loggedVersions.add(bin);
  try {
    const exec = wrapExecForWSL(bin, versionArgs, useWSL);
    const { stdout } = await execFileAsync(exec.cmd, exec.args, { timeout: 5_000 });
    logInfo('solve-field', `version: ${stdout.trim().split('\n')[0]}`);
  } catch {
    logInfo('solve-field', `version check failed for: ${bin}`);
  }
}

interface SolveResult {
  success: boolean;
  correspondences?: Array<{
    pointIndex: number;
    photoX: number;
    photoY: number;
    starHip: number;
    starName: string;
  }>;
  error?: string;
  diagnostics?: string; // raw solver output shown in collapsible details
  dsoIds?: string[];
}

/** Rows of the FITS body built and written at a time. */
const FITS_STRIP_ROWS = 256;

/**
 * solve-field reads a TIFF through netpbm's `tifftopnm`, which takes 8 or 16 bits per sample but refuses 32
 * (the float TIFF stacking programs export). Such a TIFF is handed over as a 32-bit float FITS instead: its
 * colour channels averaged into one, rows in the TIFF's top-to-bottom order so the solution keeps the
 * picture convention. Any other TIFF is left as is (returns null). Decoded by our own TIFF decoder: sharp
 * collapses float samples (see raw-decode/index.ts).
 *
 * The FITS file comes as pieces to write one after the other (its header, then strips of rows, the last one
 * padded to a whole 2880-byte block), so that it never sits in memory whole. The TIFF is decoded at once and
 * not kept: only its decoded samples are, until the last strip is written.
 */
export function tiffToSolveFieldFits(buffer: Uint8Array): Iterable<Buffer> | null {
  if ((tiffBitsPerSample(buffer) ?? 0) <= 16) return null;
  const { width, height, channels, data } = decodeTiffToFloat(buffer);
  return floatFitsPieces(width, height, channels, data);
}

function* floatFitsPieces(
  width: number,
  height: number,
  channels: number,
  px: Float32Array,
): Generator<Buffer> {
  const card = (key: string, value: string) => `${key.padEnd(8)}= ${value.padStart(20)}`.padEnd(80);
  const cards = [
    card('SIMPLE', 'T'),
    card('BITPIX', '-32'),
    card('NAXIS', '2'),
    card('NAXIS1', String(width)),
    card('NAXIS2', String(height)),
    'END'.padEnd(80),
  ].join('');
  yield Buffer.from(cards.padEnd(Math.ceil(cards.length / 2880) * 2880), 'ascii');

  const bodyBytes = width * height * 4;
  const padding = Math.ceil(bodyBytes / 2880) * 2880 - bodyBytes;
  for (let y0 = 0; y0 < height; y0 += FITS_STRIP_ROWS) {
    const rows = Math.min(FITS_STRIP_ROWS, height - y0);
    const isLast = y0 + rows === height;
    const strip = Buffer.alloc(rows * width * 4 + (isLast ? padding : 0));
    const first = y0 * width;
    for (let i = 0; i < rows * width; i++) {
      let sum = 0;
      for (let c = 0; c < channels; c++) sum += px[(first + i) * channels + c];
      strip.writeFloatBE(sum / channels, i * 4);
    }
    yield strip;
  }
}

async function getSolveFieldBin(): Promise<string> {
  return (await settings.get('SOLVE_FIELD_PATH')) || 'solve-field';
}

function getAstrometryDataDir(): Promise<string | undefined> {
  return settings.get('ASTROMETRY_DATA_DIR');
}

async function useWSLForSolveField(): Promise<boolean> {
  return shouldUseWSL(await settings.get('USE_WSL_FOR_SOLVE_FIELD'));
}

/**
 * Solves the picture at `inputPath` (an upload on disk, moved into solve-field's temporary folder; `ext` is its
 * real extension).
 */
export async function solveWithSolveField(
  inputPath: string,
  ext: string,
  width: number,
  height: number,
  hints?: { ra?: number; dec?: number; scales?: readonly number[]; radius?: number },
  lang: ServerLang = 'en',
  signal?: AbortSignal,
  originalName?: string,
): Promise<SolveResult> {
  const bin = await getSolveFieldBin();
  const useWSL = await useWSLForSolveField();
  void logSolverVersion(bin, ['--version'], useWSL);
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'solve-field-'));
  const wcsPath = path.join(tmpDir, 'input.wcs');

  try {
    // A 32-bit TIFF goes as a float FITS (see tiffToSolveFieldFits); its rows stay top-down,
    // so `ext` (still .tif/.tiff) keeps choosing the picture Y convention below.
    const tiffFits =
      ext === '.tif' || ext === '.tiff'
        ? tiffToSolveFieldFits(await fsp.readFile(inputPath))
        : null;
    const imgPath = path.join(tmpDir, tiffFits ? 'input.fits' : `input${ext}`);

    // The original file, WITHOUT rotation: solve-field solves it in its original orientation
    if (tiffFits) await fsp.writeFile(imgPath, tiffFits);
    else await placeSolverInput(inputPath, imgPath);

    logDebug('solve-field', `Image dimensions: ${width}×${height}`);

    // Build solve-field command
    const imgArg = wslPath(imgPath, useWSL);
    const args = [
      imgArg,
      '--overwrite', // Allow overwriting output files
      '--no-plots', // Skip visualization generation for speed
      '--crpix-center', // Use image center as reference pixel
      '--no-verify', // Skip verification plots
      '--no-remove-lines', // Don't remove temp files (we do it)
      '--uniformize',
      '0', // Disable Python uniformize step (requires pyfits/astropy)
      '--dir',
      wslPath(tmpDir, useWSL), // Output directory
    ];

    // One range around the scales the photo may have.
    const scales = hints?.scales ?? [];
    if (scales.length > 0) {
      const scaleLow = Math.min(...scales) * (1 - SCALE_TOLERANCE);
      const scaleHigh = Math.max(...scales) * (1 + SCALE_TOLERANCE);

      args.push('--scale-low', String(scaleLow));
      args.push('--scale-high', String(scaleHigh));
      args.push('--scale-units', 'arcsecperpix');

      logDebug(
        'solve-field',
        `Using scale hint: ${scaleLow.toFixed(2)}-${scaleHigh.toFixed(2)} arcsec/px`,
      );
    } else {
      // Estimate scale from image dimensions (typical DSLR/CCD range)
      const estimatedScale = 2.0; // arcsec/pixel (typical for 50mm lens on APS-C)
      args.push('--scale-low', String(estimatedScale * 0.2)); // 0.4 arcsec/px
      args.push('--scale-high', String(estimatedScale * 5.0)); // 10 arcsec/px
      args.push('--scale-units', 'arcsecperpix');
      logDebug('solve-field', 'No scale hint, using wide scale range: 0.4-10 arcsec/px');
    }

    // Add position hints if provided
    if (hints?.ra !== undefined && hints?.dec !== undefined) {
      args.push('--ra', String(hints.ra));
      args.push('--dec', String(hints.dec));

      // Calculate search radius
      const radius =
        hints.radius || (scales.length > 0 ? ((Math.max(...scales) * width) / 3600) * 1.5 : 10);
      args.push('--radius', String(radius));

      logDebug(
        'solve-field',
        `Using position hints: RA=${hints.ra}°, Dec=${hints.dec}°, radius=${radius}°`,
      );
    } else {
      logDebug('solve-field', 'No position hints, searching entire sky');
    }

    // Downsample large images for speed
    if (width > 2048 || height > 2048) {
      args.push('--downsample', '2');
      logDebug('solve-field', 'Image is large, downsampling by 2x for speed');
    }

    // Add data directory if specified
    const dataDir = await getAstrometryDataDir();
    if (dataDir) {
      args.push('--config', '/etc/astrometry.cfg');
    }

    const exec = wrapExecForWSL(bin, args, useWSL);
    logDebug('solve-field', `Running: ${exec.cmd} ${exec.args.join(' ')}`);

    // Human-readable command for the error-details collapsible: substitute the
    // temp input path with the user's original filename so it's recognizable.
    const solveCommand = `${exec.cmd} ${exec.args.join(' ')}`
      .split(imgArg)
      .join(originalName || path.basename(imgArg));

    let solveStdout = '';
    // Combined solver output retained at function scope so any failure return
    // (including the success-exit path that never enters the catch below) can
    // surface raw output in the error-details collapsible.
    let solveOutput = '';
    try {
      // No timeout - let solve-field run until completion or failure
      const { stdout, stderr } = await execFileAsync(exec.cmd, exec.args, {
        maxBuffer: 10 * 1024 * 1024, // 10MB buffer for output
        env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
        signal,
      } as any);
      solveStdout = String(stdout ?? '');
      solveOutput = [solveStdout, String(stderr ?? '')].filter(Boolean).join('\n').trim();
      logDebug(
        'solve-field',
        `stdout:
${stdout}`,
      );
      if (stderr)
        logDebug(
          'solve-field',
          `stderr:
${stderr}`,
        );
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.code === 'ABORT_ERR' || signal?.aborted) {
        const abortErr = new Error('SOLVE_CANCELED');
        (abortErr as any).code = 'SOLVE_CANCELED';
        throw abortErr;
      }

      if (err?.code === 'ENOENT') {
        return { success: false, error: msg.solveField.notFound(lang, bin) };
      }

      // Check if WCS file was produced despite error exit code
      if (!existsSync(wcsPath)) {
        const stderr = err.stderr?.toString() || '';
        const stdout = err.stdout?.toString() || '';
        // Combine both streams — solve-field splits diagnostics between them
        const fullOutput = [stderr, stdout, err.message || ''].filter(Boolean).join('\n').trim();
        solveStdout = stdout;
        solveOutput = fullOutput;

        logDebug(
          'solve-field',
          `Full output:
${fullOutput}`,
        );

        // Parse output for diagnostics
        let noSolution = false;
        let fieldsExamined = 0;
        let matchesFound = 0;

        for (const line of fullOutput.split('\n')) {
          if (line.includes('Field: examined')) {
            const match = line.match(/examined (\d+)/);
            if (match) fieldsExamined = parseInt(match[1]);
          }
          if (line.includes('matches')) {
            const match = line.match(/(\d+) matches/);
            if (match) matchesFound = parseInt(match[1]);
          }
          if (line.includes('Failed to solve') || line.includes('no match found')) {
            noSolution = true;
          }
        }

        // Check for missing index files
        if (fullOutput.includes('no index files') || fullOutput.includes('Could not find index')) {
          return {
            success: false,
            error: msg.solveField.noIndexFiles(lang),
            diagnostics: buildDiagnostics(fullOutput, solveCommand),
          };
        }

        // Python uniformize dependency missing — this is handled by --uniformize 0 but
        // catch it explicitly in case another Python step fails in the future
        if (fullOutput.includes('NoPyfits') || fullOutput.includes('astrometry.util.uniformize')) {
          return {
            success: false,
            error: msg.solveField.noPyfits(lang),
            diagnostics: buildDiagnostics(fullOutput, solveCommand),
          };
        }

        // Collect raw output as diagnostics for the collapsible details section
        const diagnostics = buildDiagnostics(fullOutput, solveCommand);

        // Provide informative error message
        if (noSolution) {
          let errorMsg = msg.solveField.noSolution(lang, fieldsExamined, matchesFound);
          errorMsg += msg.solveField.noSolutionCauses(lang);

          if (!hints?.ra && scales.length === 0) {
            errorMsg += msg.solveField.noSolutionHintNone(lang);
          } else if (scales.length === 0) {
            errorMsg += msg.solveField.noSolutionHintNoFov(lang);
          } else {
            errorMsg += msg.solveField.noSolutionHintFull(lang);
          }

          return { success: false, error: errorMsg, diagnostics };
        }

        return {
          success: false,
          error: msg.solveField.failed(lang, fieldsExamined),
          diagnostics,
        };
      }
    }

    if (!existsSync(wcsPath)) {
      return {
        success: false,
        error: msg.solveField.noWcsFile(lang),
        diagnostics: buildDiagnostics(solveOutput, solveCommand),
      };
    }

    const wcsText = await fsp.readFile(wcsPath, 'utf-8');
    const parsed = parseFITSHeader(wcsText);

    const required = ['CRPIX1', 'CRPIX2', 'CRVAL1', 'CRVAL2', 'CD1_1', 'CD1_2', 'CD2_1', 'CD2_2'];
    for (const key of required) {
      if (typeof parsed[key] !== 'number') {
        return {
          success: false,
          error: msg.solveField.missingWcsKey(lang, key),
          diagnostics: buildDiagnostics(solveOutput, solveCommand),
        };
      }
    }

    const wcs: WCSData = {
      CRPIX1: parsed.CRPIX1 as number,
      CRPIX2: parsed.CRPIX2 as number,
      CRVAL1: parsed.CRVAL1 as number,
      CRVAL2: parsed.CRVAL2 as number,
      CD1_1: parsed.CD1_1 as number,
      CD1_2: parsed.CD1_2 as number,
      CD2_1: parsed.CD2_1 as number,
      CD2_2: parsed.CD2_2 as number,
      NAXIS1: width,
      NAXIS2: height,
    };

    logDebug(
      'solve-field',
      `Solution found: RA=${wcs.CRVAL1.toFixed(4)}°, Dec=${wcs.CRVAL2.toFixed(4)}°`,
    );

    // Generate correspondences from catalog stars.
    // A JPEG/PNG/TIFF (also a TIFF handed over as FITS, written top row first) is in screen/display
    // convention (pixel (1,1) = upper-left, Y increases downward: fitsYConvention=false); a FITS file
    // counts its rows from the bottom (true).
    const correspondences = wcsToCorrespondences(
      wcs,
      width,
      height,
      ext === '.fits' || ext === '.fit',
    );

    if (correspondences.length < 3) {
      return {
        success: false,
        error: msg.solveField.notEnoughStars(lang, correspondences.length),
        diagnostics: buildDiagnostics(solveOutput, solveCommand),
      };
    }

    logDebug('solve-field', `Generated ${correspondences.length} correspondences`);

    // Parse "Your field contains:" DSO list from stdout
    const dsoIds = parseSolveFieldDSOs(solveStdout, normalizeDSOAliases);

    return {
      success: true,
      correspondences,
      dsoIds,
    };
  } catch (err: any) {
    if (
      err?.name === 'AbortError' ||
      err?.code === 'ABORT_ERR' ||
      err?.code === 'SOLVE_CANCELED' ||
      signal?.aborted
    ) {
      const abortErr = new Error('SOLVE_CANCELED');
      (abortErr as any).code = 'SOLVE_CANCELED';
      throw abortErr;
    }
    logServerError('solve_field_unexpected_error', err);
    return {
      success: false,
      error: err.message || 'solve-field error',
    };
  } finally {
    // Clean up temp directory
    try {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    } catch (cleanupErr) {
      logServerError('solve_field_cleanup_failed', cleanupErr);
    }
  }
}

/**
 * Parse the "Your field contains:" block from solve-field stdout.
 * Each line may contain slash-separated aliases: "NGC 5457 / M 101"
 * Returns normalized IDs with spaces removed: ["NGC5457", "M101"]
 */
export function parseSolveFieldDSOs(
  stdout: string,
  normalize: (entries: string[]) => string[] = normalizeDSOAliases,
): string[] {
  const lineEntries: string[] = [];
  const lines = stdout.split('\n');
  let inSection = false;
  for (const line of lines) {
    if (line.trim() === 'Your field contains:') {
      inSection = true;
      continue;
    }
    if (!inSection) continue;
    const trimmed = line.trim();
    if (!trimmed) break; // blank line ends the section
    lineEntries.push(trimmed);
  }
  return normalize(lineEntries);
}
