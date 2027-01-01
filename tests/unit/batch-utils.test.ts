import { describe, it, expect } from 'vitest';
import {
  batchCounts,
  clearWcsSolution,
  commonLabels,
  commonValue,
  defaultSolver,
  isReadyToSolve,
  isSolvable,
  localSolvers,
  markChanged,
  matchesFilter,
  needsSaving,
  noneToSolveKey,
  placementChip,
  sanitizeIntegrationRows,
  saveChip,
  shownSolver,
  solvePlan,
} from '../../src/batch-utils';
import { emptySolveHint } from '@myastrosky/core/solve-hint';
import type { SolverAvailability } from '@myastrosky/core/domain/settings';
import type { BatchItem } from '../../src/batch-types';
import { makeItem } from '../helpers/batch-item';

const placed = (overrides: Partial<BatchItem> = {}) =>
  makeItem({
    status: 'success',
    placedBy: 'file',
    wcsResult: { success: true } as never,
    solveCorrespondences: [{ pointIndex: 0, photoX: 1, photoY: 1, starHip: 1, starName: '' }],
    dsoIds: ['M31'],
    labels: ['galaxy'],
    integrations: [{ frames: 10, seconds: 60, filter: 'L' }],
    observationDate: '2024-01-01T00:00:00.000Z',
    notes: 'my notes',
    ...overrides,
  });

describe('clearWcsSolution ("Retirer le placement")', () => {
  it('puts the photo back to "À résoudre" and drops what the solved file filled in', () => {
    const item = placed({ wcsFileName: 'a.fits' });
    clearWcsSolution(item);
    expect(item).toMatchObject({
      status: 'pending',
      wcsResult: null,
      solveCorrespondences: null,
      placedBy: undefined,
      wcsFileName: undefined,
      dsoIds: [],
      observationDate: '',
      integrations: [],
    });
    // What the user typed stays.
    expect(item.labels).toEqual(['galaxy']);
    expect(item.notes).toBe('my notes');
  });

  it('makes a saved photo "À réenregistrer"', () => {
    const item = placed({ saveState: 'saved', placementSaved: true });
    clearWcsSolution(item);
    expect(item.saveState).toBe('modified');
  });
});

describe('what the buttons take', () => {
  it('"Résoudre N photos" takes photos to place, failed or canceled ones', () => {
    expect(isSolvable(makeItem())).toBe(true);
    expect(isSolvable(makeItem({ status: 'failed' }))).toBe(true);
    expect(isSolvable(makeItem({ status: 'canceled' }))).toBe(true);
    for (const status of ['success', 'solving', 'waiting', 'converting'] as const) {
      expect(isSolvable(makeItem({ status }))).toBe(false);
    }
  });

  it('takes a photo astrometry.net goes on with only when a solver of this computer is chosen', () => {
    expect(isSolvable(makeItem({ status: 'unfinished', solver: 'astrometry' }))).toBe(false);
    expect(isSolvable(makeItem({ status: 'unfinished', solver: null }))).toBe(false);
    expect(isSolvable(makeItem({ status: 'unfinished', solver: 'seiza' }))).toBe(true);
    // Tried on this computer meanwhile: it is still not sent a second time.
    const online = { sentAt: 'x', submissionId: 1, fits: false };
    const tried = { status: 'failed', online } as const;
    expect(isSolvable(makeItem({ ...tried, solver: 'astrometry' }))).toBe(false);
    expect(isSolvable(makeItem({ ...tried, solver: 'astap' }))).toBe(true);
  });

  it('"Enregistrer N photos" takes photos never saved or changed since, not while they are solved or saved', () => {
    expect(needsSaving(makeItem())).toBe(true);
    expect(needsSaving(makeItem({ status: 'failed' }))).toBe(true);
    expect(needsSaving(placed({ saveState: 'modified' }))).toBe(true);
    expect(needsSaving(placed({ saveState: 'saved' }))).toBe(false);
    expect(needsSaving(makeItem({ saveState: 'saving' }))).toBe(false);
    expect(needsSaving(makeItem({ status: 'solving' }))).toBe(false);
    expect(needsSaving(makeItem({ status: 'converting' }))).toBe(false);
    // A solve going on on astrometry.net ("En cours") can be saved: its submission is kept with the photo.
    expect(needsSaving(makeItem({ status: 'unfinished' }))).toBe(true);
  });

  it('counts both buttons and each filter', () => {
    const items = [
      placed(),
      placed({ saveState: 'saved', placementSaved: true }),
      makeItem(),
      makeItem({ status: 'failed' }),
      makeItem({ status: 'solving' }),
    ];
    expect(batchCounts(items)).toEqual({
      toSolve: 2,
      toSave: 3,
      solving: 1,
      byFilter: { all: 5, toPlace: 2, failed: 1, unsaved: 4, saved: 1 },
    });
  });

  it('nothing to solve when only solved files were loaded', () => {
    expect(batchCounts([placed(), placed()]).toSolve).toBe(0);
  });
});

describe('the solve button when it takes no photo', () => {
  const by = (placedBy: BatchItem['placedBy']) => ({ ...placed(), placedBy });
  it('says what was done with the photos, and "Rien à résoudre" only without any', () => {
    expect(noneToSolveKey([])).toBe('batch.nothingToSolve');
    expect(noneToSolveKey([by('local')])).toBe('batch.alreadySolvedOne');
    expect(noneToSolveKey([by('online'), by('file')])).toBe('batch.alreadySolvedMany');
    expect(noneToSolveKey([by('hand')])).toBe('batch.alreadyPlacedOne');
    expect(noneToSolveKey([by('local'), by('stars')])).toBe('batch.alreadyPlacedMany');
    for (const status of ['solving', 'waiting', 'unfinished'] as const)
      expect(noneToSolveKey([by('local'), { ...placed(), status }])).toBe(
        'mobile.gallery.solveUnfinished',
      );
  });
});

describe('the method of each photo', () => {
  const has = (o: Partial<SolverAvailability> = {}): SolverAvailability => ({
    seiza: true,
    astap: false,
    solveField: false,
    astrometry: true,
    ...o,
  });
  const complete = { ...emptySolveHint(), targetText: 'M31', target: { ra: 10, dec: 41 } };
  const ready = { ...complete, focal: '1000', pixel: '3.76' };

  it('starts with a solver of this computer, never with astrometry.net', () => {
    expect(defaultSolver(has())).toBe('seiza');
    expect(defaultSolver(has({ seiza: false, astap: true }))).toBe('astap');
    expect(defaultSolver(has({ seiza: false, solveField: true }))).toBe('solve-field');
    expect(defaultSolver(has({ seiza: false }))).toBeNull();
  });

  it('lists the solvers there are, and Seiza (greyed out) in a copy that has none', () => {
    expect(localSolvers(has({ astap: true, solveField: true }))).toEqual([
      'seiza',
      'astap',
      'solve-field',
    ]);
    expect(localSolvers(has({ seiza: false, astap: true }))).toEqual(['astap']);
    expect(localSolvers(has({ seiza: false }))).toEqual(['seiza']);
  });

  it('can start when it is there and has what it needs', () => {
    expect(isReadyToSolve(makeItem({ solver: null }), has())).toBe(false);
    expect(isReadyToSolve(makeItem({ solver: 'seiza' }), has())).toBe(false);
    expect(isReadyToSolve(makeItem({ solver: 'seiza', hint: complete }), has())).toBe(false);
    expect(isReadyToSolve(makeItem({ solver: 'seiza', hint: ready }), has())).toBe(true);
    expect(isReadyToSolve(makeItem({ solver: 'astrometry' }), has())).toBe(true);
    expect(isReadyToSolve(makeItem({ solver: 'astrometry' }), has({ astrometry: false }))).toBe(
      false,
    );
  });

  it('says how many are solved on this computer, how many are sent, and how many cannot start', () => {
    const items = [
      makeItem({ id: 'a', solver: 'seiza', hint: ready }),
      makeItem({ id: 'b', solver: 'seiza' }),
      makeItem({ id: 'c', solver: 'astrometry' }),
      makeItem({ id: 'd', solver: 'astrometry', status: 'failed' }),
      makeItem({ id: 'e', solver: null }),
      placed({ id: 'f' }),
      makeItem({ id: 'g', solver: 'astrometry', status: 'unfinished' }),
    ];
    const plan = solvePlan(items, has());
    expect(plan).toMatchObject({ local: 1, online: 2, incomplete: 2 });
    expect(plan.run.map((i) => i.id)).toEqual(['a', 'c', 'd']);
  });

  it('counts a raw file to convert again as work of this computer, whatever its method', () => {
    const plan = solvePlan(
      [makeItem({ solver: 'astrometry', status: 'failed' })],
      has(),
      () => true,
    );
    expect(plan).toMatchObject({ local: 1, online: 0, incomplete: 0 });
  });

  it('is shown for a photo to solve or solved, not for one placed another way', () => {
    expect(shownSolver(makeItem({ solver: 'seiza' }))).toBe('seiza');
    expect(shownSolver(makeItem({ solver: null }))).toBeNull();
    expect(shownSolver(placed({ placedBy: 'online', solver: 'astrometry' }))).toBe('astrometry');
    for (const placedBy of ['file', 'hand', 'stars', 'reuse', undefined] as const)
      expect(shownSolver(placed({ placedBy }))).toBeUndefined();
  });
});

describe('markChanged', () => {
  it('turns a saved photo into "À réenregistrer", and leaves a new one new', () => {
    const saved = placed({ saveState: 'saved', placementSaved: true });
    markChanged(saved);
    expect(saved.saveState).toBe('modified');
    expect(saved.placementSaved).toBe(true);
    markChanged(saved, { placement: true });
    expect(saved.placementSaved).toBe(false);
    const fresh = makeItem();
    markChanged(fresh);
    expect(fresh.saveState).toBe('new');
  });
});

describe('chips', () => {
  it('shows where the placement stands', () => {
    expect(placementChip(makeItem()).key).toBe('batch.chipToSolve');
    expect(placementChip(makeItem(), false)).toMatchObject({
      key: 'batch.chipIncomplete',
      tone: 'warn',
    });
    // What happened to it is said first.
    expect(placementChip(makeItem({ status: 'failed' }), false).key).toBe('batch.chipFailed');
    expect(placementChip(makeItem({ status: 'solving' })).key).toBe('mobile.gallery.solving');
    expect(placementChip(makeItem({ status: 'unfinished' })).key).toBe('mobile.gallery.unfinished');
    expect(placementChip(makeItem({ status: 'failed' })).tone).toBe('fail');
    expect(placementChip(placed()).key).toBe('mobile.gallery.alreadySolved');
    expect(placementChip(placed({ placedBy: 'hand' })).key).toBe('mobile.gallery.placedByHand');
    expect(placementChip(placed({ placedBy: 'local' })).key).toBe('mobile.gallery.placedSolved');
    expect(placementChip(placed({ placedBy: 'stars' }))).toMatchObject({
      key: 'mobile.gallery.placedByStars',
      params: { n: '1' },
    });
  });

  it('shows where the saving stands', () => {
    expect(saveChip(makeItem()).key).toBe('batch.chipUnsaved');
    expect(saveChip(makeItem({ saveState: 'saved' })).key).toBe('batch.chipSaved');
    expect(saveChip(makeItem({ saveState: 'modified' })).key).toBe('batch.chipResave');
  });
});

describe('batch edit', () => {
  it('finds the value the ticked photos share, or tells they differ', () => {
    const a = makeItem({ gearSetupId: 's1' });
    const b = makeItem({ gearSetupId: 's1' });
    const c = makeItem({ gearSetupId: null });
    expect(commonValue([a, b], (i) => i.gearSetupId)).toEqual({ mixed: false, value: 's1' });
    expect(commonValue([a, c], (i) => i.gearSetupId)).toEqual({ mixed: true });
  });

  it('splits the labels into those all have and those only some have', () => {
    const a = makeItem({ labels: ['été', 'nébuleuse'] });
    const b = makeItem({ labels: ['été'] });
    expect(commonLabels([a, b])).toEqual({ all: ['été'], some: ['nébuleuse'] });
  });

  it('filters the list', () => {
    expect(matchesFilter(makeItem({ status: 'unfinished' }), 'toPlace')).toBe(true);
    expect(matchesFilter(placed(), 'toPlace')).toBe(false);
    expect(matchesFilter(makeItem({ saveState: 'modified' }), 'unsaved')).toBe(true);
  });
});

describe('sanitizeIntegrationRows', () => {
  it('keeps whole non-negative numbers and trims the filter', () => {
    expect(sanitizeIntegrationRows([{ frames: -1, seconds: 1.5, filter: ' Ha ' }])).toEqual([
      { frames: 0, seconds: 0, filter: 'Ha' },
    ]);
  });
});
