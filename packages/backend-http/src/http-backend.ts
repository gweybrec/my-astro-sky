/**
 * The backend of the desktop app and the web build: every method is one request to the Express
 * server's routes (the same ones `src/api.ts` called directly before), with the response wrappers
 * (`{ jobId }`, `{ candidates }`, ...) taken off so the result is what the service returns.
 *
 * This package may use browser APIs (`fetch`, `FormData`, `XMLHttpRequest`) but nothing of the app:
 * what it needs from the app (language, saving a file) arrives through `HttpBackendOptions`.
 */
import type { FitsCard } from '@myastrosky/core/fits-header';
import type { Backend, CancelSignal, FileSource, TransferOptions } from '@myastrosky/core/backend';
import { DomainError, type DomainErrorKind } from '@myastrosky/core/domain/errors';
import type { ErrorCode } from '@myastrosky/core/domain/error-codes';
import type {
  LocalSolverApi,
  LocalSolverName,
  LocalSolveHints,
  NovaSolveHints,
} from '@myastrosky/core/domain/solve';
import type { ConvertSolvedResult, SolveWcsResult } from '@myastrosky/core/domain/solved-import';
import {
  EXPORT_SIZE_HEADER,
  type ImportOptions,
  type ImportResult,
} from '@myastrosky/core/domain/backup';
import type { SharedSky, SharedSkyPhoto } from '@myastrosky/core/domain/shared-sky';
import type { Photo } from '@myastrosky/core/types';

/** One multipart upload to send, with progress and cancel. */
export interface UploadRequest {
  url: string;
  form: FormData;
  onProgress?: (fraction: number) => void;
  cancel?: CancelSignal;
}

/** What an upload came back with, whatever its status. */
export interface UploadReply {
  status: number;
  statusText: string;
  text: string;
}

/** Sends a multipart POST and reports its progress. A cancelled one rejects with `DOMException('Aborted', 'AbortError')`. */
export type UploadFn = (request: UploadRequest) => Promise<UploadReply>;

export interface HttpBackendOptions {
  /** Prefix of every address; '' (the page's own origin) when absent. */
  baseUrl?: string;
  /** The `fetch` to use; the global one when absent. */
  fetch?: typeof fetch;
  /** The app's language, sent as the `lang` field of the routes that translate their messages. */
  lang: () => string;
  /**
   * Hands a downloaded file to the user (the browser's save dialog). May answer where it was saved: the path, `null`
   * when the user closed the save dialog without saving, nothing when the platform does not say (a browser).
   */
  saveFile(name: string, blob: Blob): void | Promise<string | null | undefined>;
  /**
   * Lets the browser download `url` itself, straight to disk, as `name`: a shared sky can weigh several gigabytes.
   * When absent the file is fetched whole, then handed to `saveFile`.
   */
  downloadUrl?(url: string, name: string): void;
  /** Waits between two looks at an import that runs on the server; a timer when absent. */
  sleep?(ms: number): Promise<void>;
  /** Sends the two uploads that report progress (`photos.upload`, `solvedImport.convert`). `XMLHttpRequest` when absent. */
  upload?: UploadFn;
}

const KIND_BY_STATUS: Record<number, DomainErrorKind> = {
  400: 'invalid',
  // A refusal the server explains (HOST_NOT_ALLOWED, REMOTE_SOLVER_SETTINGS_REFUSED), not a failure.
  403: 'conflict',
  404: 'notFound',
  409: 'conflict',
  429: 'rateLimited',
  502: 'upstream',
};

const HTTP_CODES: Record<number, ErrorCode> = {
  400: 'HTTP_400',
  404: 'HTTP_404',
  409: 'HTTP_409',
  413: 'HTTP_413',
  429: 'HTTP_429',
  500: 'HTTP_500',
  502: 'HTTP_502',
  503: 'HTTP_503',
  504: 'HTTP_504',
};

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

const LOCAL_SOLVER_ENDPOINT: Record<LocalSolverName, string> = {
  seiza: '/api/solve-seiza',
  astap: '/api/solve-astap',
  'solve-field': '/api/solve-field',
};

const CATALOG_ROUTE = {
  telescope: '/api/telescopes',
  camera: '/api/cameras',
  accessory: '/api/accessories',
  filter: '/api/filters',
} as const;

const abortError = () => new DOMException('Aborted', 'AbortError');

/**
 * A response's body, read piece by piece so `onProgress` follows it against `expected` bytes (held below 1: the
 * estimate may be short). A body that stops arriving because of a cancel rejects with an `AbortError`.
 */
async function readBody(
  res: Response,
  expected: number,
  onProgress: ((fraction: number) => void) | undefined,
  cancelled: () => boolean,
): Promise<Blob> {
  const type = res.headers.get('Content-Type') ?? '';
  try {
    const reader = res.body?.getReader();
    if (!reader) return await res.blob();
    const pieces: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pieces.push(value);
      received += value.length;
      if (expected > 0) onProgress?.(Math.min(received / expected, 0.99));
    }
    return new Blob(pieces as BlobPart[], { type });
  } catch {
    if (cancelled()) throw abortError();
    throw networkError();
  }
}

/** A name for a restore the server follows (`/api/import/jobs/{job}`). */
const newJobName = (): string => globalThis.crypto.randomUUID();

/** How often the import of a shared sky or a restore, which run on the server, is looked at. */
const IMPORT_POLL_MS = 500;

/** What the server answers about a running import (`server/shared-sky-imports.ts`). */
interface ImportStatus {
  state: 'ready' | 'running' | 'done' | 'failed' | 'cancelled';
  done: number;
  total: number;
  sky?: SharedSky;
  error?: { kind: DomainErrorKind; code: ErrorCode; message: string; ref?: string };
}

const networkError = () => new DomainError('upstream', 'Network error', { code: 'NETWORK_ERROR' });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The error of a response that is not a success. */
function failure(reply: UploadReply): DomainError {
  const body = parseJson(reply.text) as
    { error?: unknown; code?: unknown; ref?: unknown } | undefined;
  const message =
    typeof body?.error === 'string' && body.error
      ? body.error
      : reply.statusText || `HTTP ${reply.status}`;
  const code =
    typeof body?.code === 'string' && body.code
      ? (body.code as ErrorCode)
      : (HTTP_CODES[reply.status] ?? 'HTTP_ERROR');
  const ref = typeof body?.ref === 'string' && body.ref ? body.ref : undefined;
  return new DomainError(KIND_BY_STATUS[reply.status] ?? 'upstream', message, { code, ref });
}

/** The value of a successful response; a body that is not JSON is an `upstream` error. */
function jsonOf<T>(reply: UploadReply): T {
  if (reply.status < 200 || reply.status >= 300) throw failure(reply);
  const value = parseJson(reply.text);
  if (value === undefined && reply.text.trim() !== 'null') {
    throw new DomainError('upstream', 'Invalid response', { code: 'HTTP_ERROR' });
  }
  return value as T;
}

function bytesToBlob(bytes: Uint8Array, name: string): Blob {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return new Blob([bytes as BlobPart], { type: MIME_BY_EXTENSION[extension] ?? '' });
}

/** The upload of a file as the browser would make it: the `File` itself when there is one, else its bytes. */
async function blobOf(file: FileSource): Promise<Blob> {
  if (typeof Blob !== 'undefined' && file.native instanceof Blob) return file.native;
  return bytesToBlob(await file.read(), file.name);
}

/** The default upload: `XMLHttpRequest`, the only way to learn how much of a large body has left. */
const xhrUpload: UploadFn = ({ url, form, onProgress, cancel }) =>
  new Promise((resolve, reject) => {
    if (cancel?.aborted) {
      reject(abortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(e.loaded / e.total);
      };
    }
    const onAbort = () => xhr.abort();
    cancel?.addEventListener('abort', onAbort);
    const done = () => cancel?.removeEventListener('abort', onAbort);
    xhr.onload = () => {
      done();
      resolve({ status: xhr.status, statusText: xhr.statusText, text: xhr.responseText });
    };
    xhr.onerror = () => {
      done();
      reject(networkError());
    };
    xhr.onabort = () => {
      done();
      reject(abortError());
    };
    xhr.send(form);
  });

/** An `AbortSignal` that follows a `CancelSignal`, for `fetch`. */
function followCancel(cancel: CancelSignal | undefined): { signal: AbortSignal; stop(): void } {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (cancel?.aborted) controller.abort();
  else cancel?.addEventListener('abort', onAbort);
  return { signal: controller.signal, stop: () => cancel?.removeEventListener('abort', onAbort) };
}

export function createHttpBackend(options: HttpBackendOptions): Backend {
  const baseUrl = options.baseUrl ?? '';
  const doFetch: typeof fetch = (input, init) => (options.fetch ?? fetch)(input, init);
  const sendUpload: UploadFn = (request) => (options.upload ?? xhrUpload)(request);

  /** One request, answered with its status and text; a failure to reach the server is `NETWORK_ERROR`. */
  async function raw(method: string, path: string, init: RequestInit = {}): Promise<UploadReply> {
    let res: Response;
    try {
      res = await doFetch(baseUrl + path, { ...init, method });
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') throw e;
      throw networkError();
    }
    return { status: res.status, statusText: res.statusText, text: await res.text() };
  }

  /** A request with an optional JSON body; the parsed answer. */
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const init: RequestInit =
      body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    return jsonOf<T>(await raw(method, path, init));
  }

  async function sendForm<T>(path: string, form: FormData, signal?: AbortSignal): Promise<T> {
    return jsonOf<T>(await raw('POST', path, { body: form, signal }));
  }

  const id = encodeURIComponent;

  /** A form with the file under `field`, then the given text fields (those that are defined). */
  async function formOf(
    field: string,
    file: FileSource,
    fields: Record<string, string | number | undefined>,
  ): Promise<FormData> {
    const form = new FormData();
    form.append(field, await blobOf(file), file.name);
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) form.append(key, String(value));
    }
    return form;
  }

  const hintFields = (hints: LocalSolveHints | undefined) => ({
    ra: hints?.ra,
    dec: hints?.dec,
    scales: hints?.scales?.length ? hints.scales.join(',') : undefined,
    radius: hints?.radius,
  });

  const localSolvers: LocalSolverApi = {
    async submit(solver, file, hints, opts) {
      const form = await formOf('photo', file, { ...hintFields(hints), lang: options.lang() });
      const { signal, stop } = followCancel(opts?.cancel);
      try {
        return (await sendForm<{ jobId: string }>(LOCAL_SOLVER_ENDPOINT[solver], form, signal))
          .jobId;
      } finally {
        stop();
      }
    },
    poll: (solver, jobId) => call('GET', `${LOCAL_SOLVER_ENDPOINT[solver]}/${id(jobId)}`),
    async cancel(solver, jobId) {
      await call('DELETE', `${LOCAL_SOLVER_ENDPOINT[solver]}/${id(jobId)}`);
    },
    probe: (kind, request) =>
      call(
        'POST',
        `/api/settings/probe-${kind}`,
        kind === 'data-dir'
          ? { dir: request.dir, useWSL: request.useWSL }
          : { path: request.path, useWSL: request.useWSL },
      ),
  };

  const backend: Backend = {
    capabilities: { localSolvers: true },
    files: { url: (fileName) => `${baseUrl}/uploads/${fileName}` },
    catalog: {
      async starCatalogUrl() {
        // The server says which catalogue to use (STAR_CATALOG_PATH); without an answer the default one.
        try {
          const config = await call<{ starCatalog?: unknown }>('GET', '/api/config');
          if (typeof config.starCatalog === 'string') return baseUrl + config.starCatalog;
        } catch {
          // fall through to the default
        }
        return `${baseUrl}/data/stars.14.json`;
      },
    },

    plans: {
      list: () => call('GET', '/api/plans'),
      create: (input) => call('POST', '/api/plans', { name: input.name }),
      async reorder(ids) {
        await call('PUT', '/api/plans/order', { ids });
      },
      async update(planId, changes) {
        await call('PUT', `/api/plans/${id(planId)}`, changes ?? {});
      },
      async remove(planId) {
        await call('DELETE', `/api/plans/${id(planId)}`);
      },
      addEntry: (planId, input) => call('POST', `/api/plans/${id(planId)}/entries`, input),
      async reorderEntries(planId, ids) {
        await call('PUT', `/api/plans/${id(planId)}/entries/order`, { ids });
      },
      async removeEntry(entryId, planId) {
        await call('DELETE', `/api/plans/${id(planId)}/entries/${id(entryId)}`);
      },
      async updateEntry(entryId, changes, planId) {
        await call('PATCH', `/api/plans/${id(planId)}/entries/${id(entryId)}`, changes);
      },
      createMosaic: (planId, params) => call('POST', `/api/plans/${id(planId)}/mosaics`, params),
      async updateMosaic(planId, mosaicId, params) {
        await call('PUT', `/api/plans/${id(planId)}/mosaics/${id(mosaicId)}`, params);
      },
      async updateMosaicWindows(planId, mosaicId, observationWindows) {
        await call('PUT', `/api/plans/${id(planId)}/mosaics/${id(mosaicId)}/windows`, {
          observationWindows,
        });
      },
      async removeMosaic(planId, mosaicId) {
        await call('DELETE', `/api/plans/${id(planId)}/mosaics/${id(mosaicId)}`);
      },
    },

    photos: {
      listWithSizes: () => call('GET', '/api/photos'),
      async remove(photoId) {
        await call('DELETE', `/api/photos/${id(photoId)}`);
      },
      async removeMany(ids) {
        return (await call<{ deleted: number }>('DELETE', '/api/photos', { ids })).deleted;
      },
      async removeAll() {
        return (await call<{ deleted: number }>('DELETE', '/api/photo-metadata')).deleted;
      },
      async updateMetadata(photoId, changes) {
        const reply = await call<{ originalName?: string }>(
          'PATCH',
          `/api/photos/${id(photoId)}/metadata`,
          changes,
        );
        return reply.originalName !== undefined ? { originalName: reply.originalName } : {};
      },
      async setManualPlacement(photoId, placement) {
        await call('PATCH', `/api/photos/${id(photoId)}/manual-placement`, {
          manualPlacement: placement ?? null,
        });
      },
      setPlacement: (photoId, placement) =>
        call<Photo>('PUT', `/api/photos/${id(photoId)}/placement`, {
          correspondences: placement.correspondences ?? [],
          manualPlacement: placement.manualPlacement ?? null,
        }),
      async setOnlineSolve(photoId, solve) {
        await call('PUT', `/api/photos/${id(photoId)}/online-solve`, { onlineSolve: solve });
      },
      async setOrder(photoIds) {
        await call('PATCH', '/api/photos/order', { photoIds });
      },
      async rotateRight(photoId) {
        return call<Photo>('POST', `/api/photos/${id(photoId)}/rotate`);
      },
      async getFitsHeaders(photoId) {
        return (await call<{ cards: FitsCard[] }>('GET', `/api/photos/${id(photoId)}/fits-headers`))
          .cards;
      },
      async setFitsHeaders(photoId, cards) {
        await call('PUT', `/api/photos/${id(photoId)}/fits-headers`, { cards });
      },
      async repairSizes() {
        return (await call<{ repaired: number }>('POST', '/api/photos/repair-sizes')).repaired;
      },
      async makeMissingMediums() {
        return (await call<{ made: number }>('POST', '/api/photos/make-mediums')).made;
      },
      async upload(file, fields, opts) {
        const form = await formOf('photo', file, { ...fields });
        const reply = await sendUpload({
          url: `${baseUrl}/api/photos`,
          form,
          onProgress: opts?.onProgress,
          cancel: opts?.cancel,
        });
        return jsonOf(reply);
      },
    },

    gear: {
      listCatalog: (type) => call('GET', CATALOG_ROUTE[type]),
      addCustom: (type, data) => call('POST', '/api/custom-gear', { type, data }),
      async removeCustom(gearId) {
        await call('DELETE', `/api/custom-gear/${id(gearId)}`);
      },
      async removeAllCustom() {
        return (await call<{ deleted: number }>('DELETE', '/api/custom-gear')).deleted;
      },
      listSetups: () => call('GET', '/api/gear-setups'),
      createSetup: (input) => call('POST', '/api/gear-setups', input),
      async replaceSetup(setupId, input) {
        await call('PUT', `/api/gear-setups/${id(setupId)}`, input);
      },
      async setSetupEnabled(setupId, enabled) {
        await call('PATCH', `/api/gear-setups/${id(setupId)}/enabled`, { enabled });
      },
      async removeSetup(setupId) {
        await call('DELETE', `/api/gear-setups/${id(setupId)}`);
      },
      async removeAllSetups() {
        return (await call<{ deleted: number }>('DELETE', '/api/gear-setups')).deleted;
      },
    },

    dsoOverrides: {
      getAll: () => call('GET', '/api/dso-overrides'),
      async upsert(dsoId, data) {
        await call('PUT', `/api/dso-overrides/${id(dsoId)}`, data);
      },
      async remove(dsoId) {
        await call('DELETE', `/api/dso-overrides/${id(dsoId)}`);
      },
      async removeAll() {
        return (await call<{ deleted: number }>('DELETE', '/api/dso-overrides')).deleted;
      },
    },

    poiCategories: {
      list: () => call('GET', '/api/poi-categories'),
      create: (input) => call('POST', '/api/poi-categories', input),
      async update(categoryId, changes) {
        await call('PATCH', `/api/poi-categories/${id(categoryId)}`, changes);
      },
      async remove(categoryId) {
        await call('DELETE', `/api/poi-categories/${id(categoryId)}`);
      },
    },

    skyRegions: {
      list: () => call('GET', '/api/sky-regions'),
      create: (input) => call('POST', '/api/sky-regions', input),
      async update(regionId, changes) {
        await call('PATCH', `/api/sky-regions/${id(regionId)}`, changes);
      },
      async remove(regionId) {
        await call('DELETE', `/api/sky-regions/${id(regionId)}`);
      },
    },

    clock: {
      // The answer was made about half a round trip before it arrived: the sample is taken at the midpoint.
      async sample() {
        const sentAt = performance.now();
        const reply = await call<{ utcMs: number; uncertaintyMs: number }>('GET', '/api/clock');
        const receivedAt = performance.now();
        const halfTrip = (receivedAt - sentAt) / 2;
        return {
          source: 'ntp' as const,
          utcMs: reply.utcMs + halfTrip,
          monotonicMs: receivedAt,
          uncertaintyMs: reply.uncertaintyMs + halfTrip,
        };
      },
    },

    observatories: {
      list: () => call('GET', '/api/observatories'),
      create: (input) => call('POST', '/api/observatories', input),
      async update(observatoryId, changes) {
        await call('PATCH', `/api/observatories/${id(observatoryId)}`, changes);
      },
      async remove(observatoryId) {
        await call('DELETE', `/api/observatories/${id(observatoryId)}`);
      },
      async removeAll() {
        const { deleted } = await call<{ deleted: number }>('DELETE', '/api/observatories');
        return deleted;
      },
    },

    settings: {
      readPublic: () => call('GET', '/api/settings'),
      async update(changes) {
        await call('PUT', '/api/settings', changes);
        // The route answers `{ ok: true }`; the service reports a key was written when a non-empty one was sent.
        return {
          apiKeyChanged: typeof changes.apiKey === 'string' && changes.apiKey.trim().length > 0,
        };
      },
      async removeApiKey() {
        await call('DELETE', '/api/settings/astrometry-api-key');
      },
    },

    stars: {
      search(query, limit) {
        const params = new URLSearchParams({ q: query });
        if (limit !== undefined) params.set('limit', String(limit));
        return call('GET', `/api/stars/search?${params}`);
      },
      nearby(query) {
        const params = new URLSearchParams({
          ra: String(query.ra),
          dec: String(query.dec),
          radius: String(query.radius),
          magLimit: String(query.magLimit ?? 10),
          limit: String(query.limit ?? 20),
        });
        return call('GET', `/api/stars/nearby?${params}`);
      },
      getByHip: (hip) => call('GET', `/api/stars/${id(String(hip))}`),
    },

    horizon: {
      getProfile(query) {
        const params = new URLSearchParams({ lat: String(query.lat), lon: String(query.lon) });
        if (query.radiusKm != null) params.set('radiusKm', String(query.radiusKm));
        if (query.obsHeightM != null) params.set('obsHeightM', String(query.obsHeightM));
        return call('GET', `/api/horizon?${params}`);
      },
      getElevation(query) {
        const params = new URLSearchParams({ lat: String(query.lat), lon: String(query.lon) });
        return call('GET', `/api/elevation?${params}`);
      },
    },

    identify: {
      async searchAsteroids(params) {
        return (
          await call<{ candidates: Awaited<ReturnType<Backend['identify']['searchAsteroids']>> }>(
            'POST',
            '/api/skybot/conesearch',
            {
              ...params,
              lang: options.lang(),
            },
          )
        ).candidates;
      },
      async searchTransients(params) {
        try {
          return (
            await call<{
              candidates: Awaited<ReturnType<Backend['identify']['searchTransients']>>;
            }>('POST', '/api/tns/conesearch', { ...params, lang: options.lang() })
          ).candidates;
        } catch (e) {
          // The route names the TNS limit RATE_LIMITED; the service names it TNS_RATE_LIMITED.
          if (e instanceof DomainError && e.code === 'RATE_LIMITED') {
            throw new DomainError('rateLimited', e.message, { code: 'TNS_RATE_LIMITED' });
          }
          throw e;
        }
      },
      async getCometElements() {
        return (
          await call<{ comets: Awaited<ReturnType<Backend['identify']['getCometElements']>> }>(
            'GET',
            `/api/comets/elements?lang=${encodeURIComponent(options.lang())}`,
          )
        ).comets;
      },
    },

    version: { getLatest: () => call('GET', '/api/version/latest') },

    novaSolve: {
      getJob: (jobId) => call('GET', `/api/solve-plate/${id(jobId)}`),
      listSubmissions(page) {
        const params = new URLSearchParams();
        if (page?.offset !== undefined) params.set('offset', String(page.offset));
        if (page?.limit !== undefined) params.set('limit', String(page.limit));
        const query = params.toString() ? `?${params}` : '';
        return call('GET', `/api/astrometry/submissions${query}`);
      },
      async submit(file: FileSource, hints?: NovaSolveHints) {
        const form = await formOf('photo', file, {
          ra: hints?.ra,
          dec: hints?.dec,
          radius: hints?.radius,
          scale_lower: hints?.scale_lower,
          scale_upper: hints?.scale_upper,
          lang: options.lang(),
        });
        return (await sendForm<{ jobId: string }>('/api/solve-plate', form)).jobId;
      },
      async resume(size, submissionId, opts) {
        return (
          await call<{ jobId: string }>('POST', '/api/solve-plate/resume', {
            width: size.width,
            height: size.height,
            submissionId,
            ...(opts?.fits !== undefined ? { fits: opts.fits } : {}),
            ...(opts?.budgetMs !== undefined ? { budgetMs: opts.budgetMs } : {}),
            lang: options.lang(),
          })
        ).jobId;
      },
      async reuse(file, jobId) {
        const form = await formOf('photo', file, { jobId, lang: options.lang() });
        return sendForm('/api/astrometry/reuse', form);
      },
    },

    solvedImport: {
      async solveWcs(file, target): Promise<SolveWcsResult> {
        const form = await formOf('photo', file, {
          lang: options.lang(),
          targetWidth: target?.width,
          targetHeight: target?.height,
        });
        const reply = await sendForm<Record<string, unknown>>('/api/solve-wcs', form);
        // A file without a usable solution still carries its size and header: keep all but the server's text.
        const { error: _error, ...result } = reply;
        return result as unknown as SolveWcsResult;
      },
      async convert(file, opts?: TransferOptions): Promise<ConvertSolvedResult> {
        const form = await formOf('photo', file, { lang: options.lang() });
        const reply = jsonOf<Record<string, unknown> & { pngBase64: string }>(
          await sendUpload({
            url: `${baseUrl}/api/photos/convert`,
            form,
            onProgress: opts?.onProgress,
            cancel: opts?.cancel,
          }),
        );
        const { pngBase64, error: _error, ...rest } = reply;
        const text = atob(pngBase64);
        const png = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) png[i] = text.charCodeAt(i);
        return { ...rest, png } as ConvertSolvedResult;
      },
    },

    sharedSkies: {
      async senderName() {
        return (await call<{ senderName: string }>('GET', '/api/shared-skies/sender')).senderName;
      },
      list: () => call<SharedSky[]>('GET', '/api/shared-skies'),
      listPhotos: (skyId) => call<SharedSkyPhoto[]>('GET', `/api/shared-skies/${id(skyId)}/photos`),
      remove: (skyId) => call<{ bytesFreed: number }>('DELETE', `/api/shared-skies/${id(skyId)}`),
      async makeMissingMediums() {
        return (await call<{ made: number }>('POST', '/api/shared-skies/make-mediums')).made;
      },
      async exportToUser(request) {
        const { token, fileName } = await call<{ token: string; fileName: string }>(
          'POST',
          '/api/shared-skies/export',
          request,
        );
        const url = `${baseUrl}/api/shared-skies/export/${id(token)}`;
        if (options.downloadUrl) {
          options.downloadUrl(url, fileName);
          return;
        }
        let res: Response;
        try {
          res = await doFetch(url);
        } catch {
          throw networkError();
        }
        if (!res.ok) {
          throw failure({ status: res.status, statusText: res.statusText, text: await res.text() });
        }
        options.saveFile(fileName, await res.blob());
      },
      async inspect(file, opts) {
        const form = await formOf('bundle', file, {});
        return jsonOf(
          await sendUpload({
            url: `${baseUrl}/api/shared-skies/inspect`,
            form,
            onProgress: opts?.onProgress,
            cancel: opts?.cancel,
          }),
        );
      },
      async open(ticket, opts) {
        const path = `/api/shared-skies/open/${id(ticket)}`;
        const wait = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
        let status = await call<ImportStatus>('POST', path);
        try {
          while (status.state === 'ready' || status.state === 'running') {
            if (opts?.cancel?.aborted) throw abortError();
            opts?.onProgress?.(status.total > 0 ? status.done / status.total : 0);
            await wait(IMPORT_POLL_MS);
            status = await call<ImportStatus>('GET', path);
          }
        } finally {
          // Also cancels the import when this was left before its end; the server then removes what it wrote.
          await raw('DELETE', path).catch(() => undefined);
        }
        if (status.state === 'done' && status.sky) {
          opts?.onProgress?.(1);
          return status.sky;
        }
        if (status.state === 'cancelled') throw abortError();
        throw new DomainError(
          status.error?.kind ?? 'upstream',
          status.error?.message ?? 'Import failed',
          { code: status.error?.code ?? 'INTERNAL_ERROR', ref: status.error?.ref },
        );
      },
      async discard(ticket) {
        await raw('DELETE', `/api/shared-skies/open/${id(ticket)}`);
      },
    },

    backup: {
      async exportToUser(request, transfer) {
        const cancel = transfer?.cancel;
        if (cancel?.aborted) throw abortError();
        // A stop asked for while the archive arrives ends the request: the server stops writing it.
        const controller = new AbortController();
        const onCancel = () => controller.abort();
        cancel?.addEventListener('abort', onCancel);
        try {
          let res: Response;
          try {
            res = await doFetch(`${baseUrl}/api/export`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(request),
              signal: controller.signal,
            });
          } catch {
            if (cancel?.aborted) throw abortError();
            throw networkError();
          }
          if (!res.ok) {
            throw failure({
              status: res.status,
              statusText: res.statusText,
              text: await res.text(),
            });
          }
          // The server announces about how many bytes the archive weighs; the bytes received follow it.
          const expected = Number(res.headers.get(EXPORT_SIZE_HEADER)) || 0;
          const blob = await readBody(res, expected, transfer?.onProgress, () => !!cancel?.aborted);
          transfer?.onProgress?.(1);
          // The file name comes from Content-Disposition; a sensible default when it is missing.
          const disposition = res.headers.get('Content-Disposition') ?? '';
          const match = disposition.match(/filename="?([^"]+)"?/);
          const name = match ? match[1] : 'sky-export.zip';
          const path = await options.saveFile(name, blob);
          if (path === null) return null;
          return path ? { name, path } : { name };
        } finally {
          cancel?.removeEventListener('abort', onCancel);
        }
      },
      async preview(file) {
        const form = await formOf('bundle', file, {});
        return sendForm('/api/import/preview', form);
      },
      async restore(file, opts: ImportOptions, transfer) {
        const cancel = transfer?.cancel;
        // The server follows the restore under this name: how far it has got, and the stop.
        const job = newJobName();
        const jobPath = `/api/import/jobs/${id(job)}`;
        const form = await formOf('bundle', file, {
          job,
          importMetadata: opts.importMetadata ? '1' : undefined,
          importDsoOverrides: opts.importDsoOverrides ? '1' : undefined,
          importPoiCategories: opts.importPoiCategories ? '1' : undefined,
          importSkyRegions: opts.importSkyRegions ? '1' : undefined,
          importObservatories: opts.importObservatories ? '1' : undefined,
          selectedImages: json(opts.selectedImages),
          selectedPlans: json(opts.selectedPlans),
          selectedSetups: json(opts.selectedSetups),
          selectedGear: json(opts.selectedGear),
          setupConflicts:
            opts.setupConflicts && Object.keys(opts.setupConflicts).length > 0
              ? JSON.stringify(opts.setupConflicts)
              : undefined,
          setupNames:
            opts.setupNames && Object.keys(opts.setupNames).length > 0
              ? JSON.stringify(opts.setupNames)
              : undefined,
        });
        const stop = () => void raw('DELETE', jobPath).catch(() => undefined);
        cancel?.addEventListener('abort', stop);
        // A stop asked already reaches the server before the restore does.
        if (cancel?.aborted) await raw('DELETE', jobPath).catch(() => undefined);
        let over = false;
        let shown = 0;
        const wait = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
        const follow = async () => {
          while (!over) {
            await wait(IMPORT_POLL_MS);
            if (over) return;
            const status = await call<{ fraction: number }>('GET', jobPath).catch(() => null);
            // Over on the server before its answer arrives, the restore reads 0 there again: the bar never goes back.
            if (status && !over && status.fraction > shown) {
              shown = status.fraction;
              transfer?.onProgress?.(shown);
            }
          }
        };
        if (transfer?.onProgress) void follow();
        try {
          const result = await sendForm<ImportResult>('/api/import', form);
          transfer?.onProgress?.(1);
          return result;
        } finally {
          over = true;
          cancel?.removeEventListener('abort', stop);
        }
      },
    },

    localSolvers,
  };
  return backend;
}

/** A list or object as the JSON text of a form field; a field that is `null` or absent is not sent. */
function json(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : JSON.stringify(value);
}
