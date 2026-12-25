/**
 * Tests for the HTTP layer of the online-solving service (packages/core/src/services/nova-solve.ts),
 * run on a fake `HttpClient` (no network):
 *  - login request payload and response handling
 *  - submit upload payload (with/without hints)
 *  - submit response handling (success, rejection, network error)
 *  - listSubmissions (success, empty, non-ok, network error)
 *  - reuse (job failure, WCS path, calibration fallback, network error)
 *
 * vi.useFakeTimers() is used so the background polling timers only fire when a test advances them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Module mocks (hoisted before imports) ───────────────────────────────────

vi.mock('@myastrosky/core/wcs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@myastrosky/core/wcs')>()),
  wcsToCorrespondences: vi.fn(() => []),
  parseFITSHeader: vi.fn(() => ({
    CRPIX1: 960,
    CRPIX2: 540,
    CRVAL1: 84.05,
    CRVAL2: -1.2,
    CD1_1: -0.001,
    CD1_2: 0,
    CD2_1: 0,
    CD2_2: 0.001,
  })),
}));

vi.mock('@myastrosky/core/dso-aliases', () => ({
  normalizeDSOAliases: vi.fn((ids: string[]) => ids),
}));

import { isDomainError } from '@myastrosky/core/domain/errors';
import type { HttpRequest, HttpResponse } from '@myastrosky/core/ports/http-client';
import type { NovaSolveHints } from '@myastrosky/core/domain/solve';
import { createNovaSolveService } from '@myastrosky/core/services/nova-solve';
import { wcsToCorrespondences, parseFITSHeader } from '@myastrosky/core/wcs';

const mockWcsCorrs = vi.mocked(wcsToCorrespondences);
const mockParseFITSHeader = vi.mocked(parseFITSHeader);

const API_BASE = 'https://nova.astrometry.net/api';
const LOGIN_URL = `${API_BASE}/login`;
const UPLOAD_URL = `${API_BASE}/upload`;

// ─── Fake HTTP helpers ────────────────────────────────────────────────────────

function resp(status: number, text: string): HttpResponse {
  return {
    status,
    headers: {},
    text: async () => text,
    bytes: async () => new Uint8Array(),
  };
}

function jsonResp(data: unknown) {
  return resp(200, JSON.stringify(data));
}

function textResp(text: string) {
  return resp(200, text);
}

function failResp(status = 500) {
  return resp(status, '');
}

// ─── Test setup ───────────────────────────────────────────────────────────────

let fetchMock: ReturnType<typeof vi.fn<(req: HttpRequest) => Promise<HttpResponse>>>;
let getSetting: ReturnType<typeof vi.fn<(key: string) => Promise<string | undefined>>>;
let probe: ReturnType<typeof vi.fn>;
let clock: number;
let ids: number;
let service: ReturnType<typeof createNovaSolveService>;

const mockGetSetting = {
  mockReturnValue: (v: string | null) => getSetting.mockResolvedValue(v ?? undefined),
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fetchMock = vi.fn();
  getSetting = vi.fn();
  probe = vi.fn();
  clock = 1_000;
  ids = 0;
  service = createNovaSolveService({
    http: fetchMock,
    settings: { get: getSetting },
    // The pictures of these tests are any bytes: converting them gives them back.
    images: { probe, bakeOrientation: async (bytes: Uint8Array) => bytes } as never,
    now: () => clock,
    newId: () => `job-${++ids}`,
  });
  // Restore default mock implementations cleared by clearAllMocks
  mockWcsCorrs.mockReturnValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

const bytesOf = (s: string) => new TextEncoder().encode(s);

// The picture handed to the service is `w` x `h` pixels, whatever its bytes.
function submitJob(
  bytes: Uint8Array,
  fileName: string,
  w: number,
  h: number,
  hints?: NovaSolveHints,
) {
  probe.mockResolvedValue({ width: w, height: h });
  return service.submit({ fileName, bytes }, hints);
}
const getJobStatus = (id: string) => service.getJob(id);
const listUserSubmissions = () => service.listSubmissions();
const reuseSubmission = (jobId: number, w: number, h: number) => {
  getSetting.mockResolvedValue('test-key'); // a reuse needs a key, though it never logs in
  probe.mockResolvedValue({ width: w, height: h });
  return service.reuse({ fileName: 'photo.jpg', bytes: new Uint8Array([1]) }, jobId);
};
/** The `request-json` text of an upload request. */
const requestJsonOf = (req: HttpRequest): string => {
  const body = req.body as { form: Array<{ name: string; value?: string }> };
  return body.form.find((p) => p.name === 'request-json')!.value!;
};
// ─── isConfigured ─────────────────────────────────────────────────────────────

describe('isConfigured()', () => {
  it('returns false when API key is not set', async () => {
    mockGetSetting.mockReturnValue(null);
    expect(await service.isConfigured()).toBe(false);
  });

  it('returns true when API key is configured', async () => {
    mockGetSetting.mockReturnValue('mykey123');
    expect(await service.isConfigured()).toBe(true);
    expect(getSetting).toHaveBeenCalledWith('ASTROMETRY_API_KEY');
  });
});

// ─── getJobStatus ─────────────────────────────────────────────────────────────

describe('getJobStatus()', () => {
  it('throws notFound JOB_NOT_FOUND for an unknown localId', async () => {
    const err = await getJobStatus('nonexistent-id').catch((e) => e);
    expect(isDomainError(err)).toBe(true);
    expect([err.kind, err.code, err.body]).toEqual([
      'notFound',
      'JOB_NOT_FOUND',
      { error: 'Job introuvable', code: 'JOB_NOT_FOUND' },
    ]);
  });
});

// ─── login — request payload ──────────────────────────────────────────────────

describe('login — request payload', () => {
  it('sends POST to /api/login with form-encoded request-json body containing apikey', async () => {
    mockGetSetting.mockReturnValue('test-api-key');
    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 'sess-abc' }))
      .mockResolvedValueOnce(jsonResp({ status: 'success', subid: 1 }));

    await submitJob(bytesOf('img'), 'test.jpg', 800, 600);

    const loginOpts = fetchMock.mock.calls[0][0];
    expect(loginOpts.url).toBe(LOGIN_URL);
    expect(loginOpts.method).toBe('POST');
    expect(loginOpts.headers!['Content-Type']).toBe('application/x-www-form-urlencoded');

    const body = loginOpts.body as string;
    expect(body).toMatch(/^request-json=/);
    const payload = JSON.parse(decodeURIComponent(body.replace('request-json=', '')));
    expect(payload.apikey).toBe('test-api-key');
  });
});

// ─── login — response handling ────────────────────────────────────────────────

describe('login — response handling', () => {
  it('caches the session key — subsequent submitJob calls do not re-login', async () => {
    mockGetSetting.mockReturnValue('my-key');
    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 'sess-xyz' }))
      .mockResolvedValueOnce(jsonResp({ status: 'success', subid: 42 }))
      // Second submitJob — only upload, no login
      .mockResolvedValueOnce(jsonResp({ status: 'success', subid: 43 }));

    await submitJob(bytesOf('img'), 'test.jpg', 100, 100);
    await submitJob(bytesOf('img'), 'test.jpg', 100, 100);

    // login (1) + upload (1) + upload (1) = 3 total calls
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0].url).toBe(LOGIN_URL);
    expect(fetchMock.mock.calls[1][0].url).toBe(UPLOAD_URL);
    expect(fetchMock.mock.calls[2][0].url).toBe(UPLOAD_URL);
  });

  it('throws when API returns status != success', async () => {
    mockGetSetting.mockReturnValue('bad-key');
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'error', errormessage: 'bad apikey' }));
    await expect(submitJob(bytesOf('img'), 'test.jpg', 100, 100)).rejects.toThrow('bad apikey');
  });

  it('throws with "unknown" when errormessage is absent', async () => {
    mockGetSetting.mockReturnValue('some-key');
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'error' }));
    await expect(submitJob(bytesOf('img'), 'test.jpg', 100, 100)).rejects.toThrow(/unknown/);
  });

  it('propagates network error from login', async () => {
    mockGetSetting.mockReturnValue('some-key');
    fetchMock.mockRejectedValueOnce(new Error('DNS failure'));
    await expect(submitJob(bytesOf('img'), 'test.jpg', 100, 100)).rejects.toThrow('DNS failure');
  });
});

// ─── submitJob — upload payload ───────────────────────────────────────────────

describe('submitJob — upload request payload', () => {
  beforeEach(() => {
    mockGetSetting.mockReturnValue('api-key');
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', session: 'session-token' }));
  });

  it('multipart body includes session and privacy flags', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', subid: 1 }));
    await submitJob(bytesOf('fake-image'), 'photo.jpg', 1920, 1080);

    const uploadOpts = fetchMock.mock.calls[1][0];
    expect(uploadOpts.url).toBe(UPLOAD_URL);
    expect(uploadOpts.method).toBe('POST');
    // The multipart body is a form: the request, then the file part (the adapter sets the boundary).
    const form = (uploadOpts.body as { form: Array<Record<string, unknown>> }).form;
    expect(form.map((p) => p.name)).toEqual(['request-json', 'file']);
    expect(form[1]).toMatchObject({
      fileName: 'photo.jpg',
      type: 'application/octet-stream',
      bytes: bytesOf('fake-image'),
    });

    const body = requestJsonOf(uploadOpts);
    expect(body).toContain('"session":"session-token"');
    expect(body).toContain('"publicly_visible":"n"');
    expect(body).toContain('"allow_modifications":"n"');
    expect(body).toContain('"allow_commercial_use":"n"');
  });

  it('asks for a field from 0.1 to 180 degrees wide, both parities and a downsample of 2, when no hints given', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', subid: 1 }));
    await submitJob(bytesOf('fake-image'), 'photo.jpg', 1920, 1080);

    const body = requestJsonOf(fetchMock.mock.calls[1][0]);
    expect(body).toContain('"scale_units":"degwidth"');
    expect(body).toContain('"scale_type":"ul"');
    expect(body).toContain('"scale_lower":0.1');
    expect(body).toContain('"scale_upper":180');
    expect(body).toContain('"parity":2');
    expect(body).toContain('"downsample_factor":2');
    expect(body).not.toContain('"center_ra"');
  });

  it('includes center_ra/center_dec/radius when position hints provided', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', subid: 1 }));
    await submitJob(bytesOf('img'), 'photo.jpg', 1920, 1080, {
      ra: 84.05,
      dec: -1.2,
      radius: 1.5,
    });

    const body = requestJsonOf(fetchMock.mock.calls[1][0]);
    expect(body).toContain('"center_ra":84.05');
    expect(body).toContain('"center_dec":-1.2');
    expect(body).toContain('"radius":1.5');
  });

  it('uses default radius of 2 when ra/dec given without radius', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', subid: 1 }));
    await submitJob(bytesOf('img'), 'photo.jpg', 800, 600, { ra: 10, dec: 20 });

    const body = requestJsonOf(fetchMock.mock.calls[1][0]);
    expect(body).toContain('"radius":2');
  });

  it('uses explicit scale hints, in degrees of field width, without the default range', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', subid: 1 }));
    await submitJob(bytesOf('img'), 'photo.jpg', 800, 600, {
      scale_lower: 0.5,
      scale_upper: 1.5,
    });

    const body = requestJsonOf(fetchMock.mock.calls[1][0]);
    expect(body).toContain('"scale_lower":0.5');
    expect(body).toContain('"scale_upper":1.5');
    expect(body).toContain('"scale_units":"degwidth"');
  });
});

// ─── submitJob — response handling ────────────────────────────────────────────

describe('submitJob — upload response handling', () => {
  beforeEach(() => {
    mockGetSetting.mockReturnValue('api-key');
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', session: 'sess' }));
  });

  it('job.status becomes "solving" and submissionId is set on success', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'success', subid: 12345 }));
    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);

    const job = await getJobStatus(localId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('solving');
  });

  it('job.status becomes "failed" when API rejects upload', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResp({ status: 'error', errormessage: 'bad image format' }),
    );
    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);

    const job = await getJobStatus(localId);
    expect(job!.status).toBe('failed');
    expect(job!.error).toBe('bad image format');
  });

  it('job.status becomes "failed" on network error during upload', async () => {
    fetchMock.mockRejectedValueOnce(new Error('connection refused'));
    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);

    const job = await getJobStatus(localId);
    expect(job!.status).toBe('failed');
    expect(job!.error).toContain('connection refused');
  });

  it('job.error falls back to "Upload rejected" when errormessage absent', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'error' }));
    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);

    expect((await getJobStatus(localId)).error).toBe('Upload rejected');
  });

  it('polling marks job as timeout when submission never yields a job ID', async () => {
    fetchMock.mockReset();
    fetchMock
      // login
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 'sess' }))
      // upload
      .mockResolvedValueOnce(jsonResp({ status: 'success', subid: 123 }))
      // submissions/<id> checks for all retries: jobs remains null
      .mockResolvedValue(jsonResp({ jobs: [null] }));

    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);
    await vi.advanceTimersByTimeAsync(14 * 60 * 1000);
    expect((await getJobStatus(localId))!.status).toBe('solving');
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000);

    const job = await getJobStatus(localId);
    expect(job).toBeDefined();
    // Not a failure: astrometry.net goes on solving.
    expect(job!.status).toBe('timeout');
    expect(job!.error).toBeUndefined();
  });

  it('polling marks job as failed when astrometry job status is failure', async () => {
    fetchMock.mockReset();
    fetchMock
      // login
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 'sess' }))
      // upload
      .mockResolvedValueOnce(jsonResp({ status: 'success', subid: 321 }))
      // submissions/<id>: returns job id
      .mockResolvedValueOnce(jsonResp({ jobs: [999] }))
      // jobs/<id>: failure
      .mockResolvedValueOnce(jsonResp({ status: 'failure' }));

    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);
    await vi.advanceTimersByTimeAsync(200000);

    const job = await getJobStatus(localId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('failed');
    expect(job!.error).toBeTruthy();
  });

  it('polling marks job as solved via WCS path and stores correspondences', async () => {
    fetchMock.mockReset();
    const THREE_CORRS = [
      { pointIndex: 0, photoX: 10, photoY: 20, starHip: 1, starName: 'A' },
      { pointIndex: 1, photoX: 30, photoY: 40, starHip: 2, starName: 'B' },
      { pointIndex: 2, photoX: 50, photoY: 60, starHip: 3, starName: 'C' },
    ];
    mockWcsCorrs.mockReturnValueOnce(THREE_CORRS as any);
    mockParseFITSHeader.mockReturnValueOnce({
      CRPIX1: 960,
      CRPIX2: 540,
      CRVAL1: 84.05,
      CRVAL2: -1.2,
      CD1_1: -0.0004,
      CD1_2: 0,
      CD2_1: 0,
      CD2_2: 0.0004,
      AP_ORDER: 0,
      BP_ORDER: 0,
    } as any);

    fetchMock
      // login
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 'sess' }))
      // upload
      .mockResolvedValueOnce(jsonResp({ status: 'success', subid: 111 }))
      // submissions/<id>
      .mockResolvedValueOnce(jsonResp({ jobs: [222] }))
      // jobs/<id>
      .mockResolvedValueOnce(jsonResp({ status: 'success' }))
      // wcs_file/<id>
      .mockResolvedValueOnce(textResp('CRPIX1 = 960\nCRPIX2 = 540'))
      // objects_in_field
      .mockResolvedValueOnce(jsonResp({ objects_in_field: ['M 42'] }));

    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);
    await vi.advanceTimersByTimeAsync(200000);

    const job = await getJobStatus(localId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('solved');
    expect(job!.correspondences).toHaveLength(3);
    expect(job!.dsoIds).toEqual(['M 42']);
  });

  it('polling falls back to calibration when WCS parse is incomplete and succeeds', async () => {
    fetchMock.mockReset();
    const THREE_CORRS = [
      { pointIndex: 0, photoX: 10, photoY: 20, starHip: 1, starName: 'A' },
      { pointIndex: 1, photoX: 30, photoY: 40, starHip: 2, starName: 'B' },
      { pointIndex: 2, photoX: 50, photoY: 60, starHip: 3, starName: 'C' },
    ];
    // hasAll=false means wcsToCorrespondences is called only once in calibration path.
    mockWcsCorrs.mockReturnValueOnce(THREE_CORRS as any);
    // Missing CD2_2 in parsed WCS forces hasAll=false and calibration fallback
    mockParseFITSHeader.mockReturnValueOnce({
      CRPIX1: 960,
      CRPIX2: 540,
      CRVAL1: 84.05,
      CRVAL2: -1.2,
      CD1_1: -0.0004,
      CD1_2: 0,
      CD2_1: 0,
    } as any);

    fetchMock
      // login
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 'sess' }))
      // upload
      .mockResolvedValueOnce(jsonResp({ status: 'success', subid: 444 }))
      // submissions/<id>
      .mockResolvedValueOnce(jsonResp({ jobs: [555] }))
      // jobs/<id>
      .mockResolvedValueOnce(jsonResp({ status: 'success' }))
      // wcs_file/<id>
      .mockResolvedValueOnce(textResp('CRPIX1 = 960\nCRPIX2 = 540'))
      // jobs/<id>/calibration
      .mockResolvedValueOnce(
        jsonResp({ ra: 84.05, dec: -1.2, pixscale: 1.5, orientation: 0, parity: 1 }),
      )
      // objects_in_field
      .mockResolvedValueOnce(jsonResp({ objects_in_field: ['NGC 1976'] }));

    const localId = await submitJob(bytesOf('img'), 'photo.jpg', 800, 600);
    await vi.advanceTimersByTimeAsync(200000);

    const job = await getJobStatus(localId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('solved');
    expect(job!.correspondences).toHaveLength(3);
    expect(job!.dsoIds).toEqual(['NGC 1976']);
  });
});

// ─── listUserSubmissions ──────────────────────────────────────────────────────

describe('listUserSubmissions()', () => {
  it('returns submissions sorted by descending job ID with filenames', async () => {
    mockGetSetting.mockReturnValue('api-key');
    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 's' }))
      .mockResolvedValueOnce(jsonResp({ jobs: [101, 200] }))
      // The ids are sorted before the details are asked for: 200 first.
      .mockResolvedValueOnce(jsonResp({ status: 'success', original_filename: 'M31.jpg' }))
      .mockResolvedValueOnce(jsonResp({ status: 'success', original_filename: 'M42.jpg' }));

    const { submissions: result, total } = await listUserSubmissions();
    expect(total).toBe(2);
    expect(result).toHaveLength(2);
    // sorted descending by jobId
    expect(result[0].jobId).toBe(200);
    expect(result[0].filename).toBe('M31.jpg');
    expect(result[1].jobId).toBe(101);
    expect(result[1].filename).toBe('M42.jpg');
  });

  it('returns empty array when response has no "jobs" field', async () => {
    mockGetSetting.mockReturnValue('api-key');
    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 's' }))
      .mockResolvedValueOnce(jsonResp({ something: 'else' }));

    expect(await listUserSubmissions()).toEqual({ submissions: [], total: 0 });
  });

  it('returns empty array when jobs array is empty', async () => {
    mockGetSetting.mockReturnValue('api-key');
    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 's' }))
      .mockResolvedValueOnce(jsonResp({ jobs: [] }));

    expect(await listUserSubmissions()).toEqual({ submissions: [], total: 0 });
  });

  it('returns empty array when myjobs endpoint returns non-ok', async () => {
    mockGetSetting.mockReturnValue('api-key');
    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success', session: 's' }))
      .mockResolvedValueOnce(failResp(403));

    expect(await listUserSubmissions()).toEqual({ submissions: [], total: 0 });
  });

  it('returns empty array on network error', async () => {
    mockGetSetting.mockReturnValue('api-key');
    fetchMock.mockRejectedValue(new Error('network error'));

    expect(await listUserSubmissions()).toEqual({ submissions: [], total: 0 });
  });
});

// ─── reuseSubmission ─────────────────────────────────────────────────────────

describe('reuseSubmission()', () => {
  // reuseSubmission does NOT call getSession() — fetches directly

  it('returns failure when job status is not "success"', async () => {
    fetchMock.mockResolvedValueOnce(jsonResp({ status: 'failure' }));

    const result = await reuseSubmission(99999, 1920, 1080);
    expect(result.success).toBe(false);
    expect(result.error).toContain('99999');
  });

  it('returns success via WCS file path when correspondences found', async () => {
    const THREE_CORRS = [
      {
        pointIndex: 0,
        photoX: 100,
        photoY: 200,
        starHip: 1,
        starName: 'A',
        starRa: 10,
        starDec: 20,
      },
      {
        pointIndex: 1,
        photoX: 300,
        photoY: 400,
        starHip: 2,
        starName: 'B',
        starRa: 15,
        starDec: 25,
      },
      {
        pointIndex: 2,
        photoX: 500,
        photoY: 600,
        starHip: 3,
        starName: 'C',
        starRa: 20,
        starDec: 30,
      },
    ];
    mockWcsCorrs.mockReturnValueOnce(THREE_CORRS as any);

    fetchMock
      // job status
      .mockResolvedValueOnce(jsonResp({ status: 'success' }))
      // job details: the name of the file solved (a JPEG: rows from the top)
      .mockResolvedValueOnce(jsonResp({ original_filename: 'photo.jpg' }))
      // WCS file — must include 'CRPIX1' so the code parses it
      .mockResolvedValueOnce(textResp('CRPIX1 = 960 / Reference pixel\nCRPIX2 = 540'))
      // objects_in_field
      .mockResolvedValueOnce(jsonResp({ objects_in_field: ['NGC5457', 'M101'] }));

    const result = await reuseSubmission(10001, 1920, 1080);
    expect(result.success).toBe(true);
    expect(result.correspondences).toHaveLength(3);
  });

  it('falls back to calibration when WCS text has no CRPIX1', async () => {
    const THREE_CORRS = [
      {
        pointIndex: 0,
        photoX: 100,
        photoY: 200,
        starHip: 1,
        starName: 'A',
        starRa: 10,
        starDec: 20,
      },
      {
        pointIndex: 1,
        photoX: 300,
        photoY: 400,
        starHip: 2,
        starName: 'B',
        starRa: 15,
        starDec: 25,
      },
      {
        pointIndex: 2,
        photoX: 500,
        photoY: 600,
        starHip: 3,
        starName: 'C',
        starRa: 20,
        starDec: 30,
      },
    ];
    mockWcsCorrs.mockReturnValueOnce(THREE_CORRS as any);

    fetchMock
      // job status
      .mockResolvedValueOnce(jsonResp({ status: 'success' }))
      // job details: the name of the file solved (a JPEG: rows from the top)
      .mockResolvedValueOnce(jsonResp({ original_filename: 'photo.jpg' }))
      // WCS file — no CRPIX1, so fallback triggers
      .mockResolvedValueOnce(textResp('SIMPLE = T / no WCS keywords here'))
      // calibration endpoint
      .mockResolvedValueOnce(
        jsonResp({ ra: 84.05, dec: -1.2, pixscale: 1.5, orientation: 0, parity: 1.0 }),
      )
      // objects_in_field
      .mockResolvedValueOnce(jsonResp({ objects_in_field: ['M42'] }));

    const result = await reuseSubmission(10002, 1920, 1080);
    expect(result.success).toBe(true);
  });

  it('returns failure when no correspondences can be derived', async () => {
    mockWcsCorrs.mockReset();
    mockWcsCorrs.mockReturnValue([] as any);
    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success' }))
      // job details: the name of the file solved (a JPEG: rows from the top)
      .mockResolvedValueOnce(jsonResp({ original_filename: 'photo.jpg' }))
      .mockResolvedValueOnce(textResp('SIMPLE = T'))
      .mockResolvedValueOnce(
        jsonResp({ ra: 84.05, dec: -1.2, pixscale: 1.5, orientation: 0, parity: 1.0 }),
      );

    const result = await reuseSubmission(10003, 1920, 1080);
    expect(result.success).toBe(false);
  });

  it('falls back to calibration when WCS parse is incomplete and succeeds', async () => {
    mockParseFITSHeader.mockReturnValueOnce({
      CRPIX1: 960,
      CRPIX2: 540,
      CRVAL1: 84.05,
      CRVAL2: -1.2,
      CD1_1: -0.0004,
      CD1_2: 0,
      CD2_1: 0,
      // missing CD2_2 => hasAll false
    } as any);
    mockWcsCorrs.mockReset();
    mockWcsCorrs.mockReturnValueOnce([
      { pointIndex: 0, photoX: 10, photoY: 20, starHip: 1, starName: 'A' },
      { pointIndex: 1, photoX: 30, photoY: 40, starHip: 2, starName: 'B' },
      { pointIndex: 2, photoX: 50, photoY: 60, starHip: 3, starName: 'C' },
    ] as any);

    fetchMock
      .mockResolvedValueOnce(jsonResp({ status: 'success' }))
      // job details: the name of the file solved (a JPEG: rows from the top)
      .mockResolvedValueOnce(jsonResp({ original_filename: 'photo.jpg' }))
      .mockResolvedValueOnce(textResp('CRPIX1 = 960'))
      .mockResolvedValueOnce(
        jsonResp({ ra: 84.05, dec: -1.2, pixscale: 1.5, orientation: 0, parity: 1 }),
      )
      .mockResolvedValueOnce(jsonResp({ objects_in_field: ['M 42'] }));

    const result = await reuseSubmission(10004, 1920, 1080);
    expect(result.success).toBe(true);
    expect(result.correspondences).toHaveLength(3);
  });

  it('returns failure on network error', async () => {
    fetchMock.mockRejectedValueOnce(new Error('timeout'));

    const result = await reuseSubmission(99, 800, 600);
    expect(result.success).toBe(false);
    expect(result.error).toContain('timeout');
  });
});
