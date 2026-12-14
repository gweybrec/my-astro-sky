import { describe, expect, it } from 'vitest';
import { heldPoint } from '../journeys/lib/steps.mjs';

describe('heldPoint', () => {
  const upright = { width: 412, height: 915 };
  const sideways = { width: 915, height: 412 };

  it('takes the point of the way the phone is held', () => {
    const at = { portrait: [0.3, 0.4], landscape: [0.5, 0.6] };
    expect(heldPoint(at, upright)).toEqual([0.3, 0.4]);
    expect(heldPoint(at, sideways)).toEqual([0.5, 0.6]);
  });

  it('takes one point both ways, and none when the step names none', () => {
    expect(heldPoint([0.3, 0.4], sideways)).toEqual([0.3, 0.4]);
    expect(heldPoint(undefined, upright)).toBeUndefined();
  });
});
