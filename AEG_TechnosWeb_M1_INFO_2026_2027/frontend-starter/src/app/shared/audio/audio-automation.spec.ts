import { describe, expect, it } from 'vitest';
import {
  buildGainAutomationEvents,
  createDistortionCurve,
  dbToLinear,
  linearGainAt,
  mergeGainRange,
} from './audio-automation';
import { GainRange } from './audio-editor.models';

describe('audio-automation', () => {
  it('anchors previous gain at range.start and range.end for non-fade gain ranges', () => {
    const ranges: GainRange[] = [
      { start: 5, end: 10, db: 6, fadeIn: null, fadeOut: null },
    ];

    const events = buildGainAutomationEvents(0, ranges, 0, 20);
    // Expected: set(1) at 5, ramp(~2) at 5.01, set(~2) at 10, ramp(1) at 10.01
    expect(events).toHaveLength(4);
    expect(events[0]).toEqual({ time: 5, value: 1, type: 'set' });
    expect(events[1].time).toBeCloseTo(5.01, 4);
    expect(events[1].type).toBe('ramp');
    expect(events[1].value).toBeCloseTo(dbToLinear(6), 4);
    expect(events[2].time).toBe(10);
    expect(events[2].type).toBe('set');
    expect(events[2].value).toBeCloseTo(dbToLinear(6), 4);
    expect(events[3].time).toBeCloseTo(10.01, 4);
    expect(events[3].type).toBe('ramp');
    expect(events[3].value).toBeCloseTo(1, 4);
  });

  it('restores adjacent range gain after a fade-out instead of clobbering with masterDb', () => {
    const ranges: GainRange[] = [
      { start: 0, end: 5, db: 0, fadeIn: null, fadeOut: { start: 0, end: 5 } },
      { start: 5, end: 10, db: -6, fadeIn: null, fadeOut: null },
    ];

    const events = buildGainAutomationEvents(0, ranges, 0, 20);
    const restoreEvent = events.find((e) => Math.abs(e.time - 5.01) < 1e-4);
    expect(restoreEvent).toBeDefined();
    expect(restoreEvent?.value).toBeCloseTo(dbToLinear(-6), 4);
  });

  it('avoids duplicate ramp events when fade-in and fade-out share midpoint', () => {
    const ranges: GainRange[] = [
      {
        start: 2,
        end: 6,
        db: 0,
        fadeIn: { start: 2, end: 4 },
        fadeOut: { start: 4, end: 6 },
      },
    ];

    const events = buildGainAutomationEvents(0, ranges, 0, 10);
    const midpointEvents = events.filter((e) => Math.abs(e.time - 4) < 1e-6);
    expect(midpointEvents).toHaveLength(1);
    expect(midpointEvents[0]).toEqual({ time: 4, value: 1, type: 'ramp' });
  });

  it('merges overlapping ranges without leaving overlaps', () => {
    const existing: GainRange[] = [
      { start: 0, end: 10, db: -6, fadeIn: null, fadeOut: null },
    ];
    const next: GainRange = {
      start: 3,
      end: 7,
      db: 6,
      fadeIn: { start: 3, end: 7 },
      fadeOut: null,
    };

    const merged = mergeGainRange(existing, next);
    expect(merged).toHaveLength(3);
    expect(merged[0]).toMatchObject({ start: 0, end: 3, db: -6 });
    expect(merged[1]).toMatchObject({ start: 3, end: 7, db: 6 });
    expect(merged[2]).toMatchObject({ start: 7, end: 10, db: -6 });
    expect(linearGainAt(5, 0, merged)).toBeCloseTo(dbToLinear(6) * 0.5, 4);
  });

  it('generates a symmetric odd-harmonic distortion curve', () => {
    const curve = createDistortionCurve(80, 1025);
    expect(curve.length).toBe(1025);
    expect(curve[512]).toBeCloseTo(0, 5);
    expect(curve[0]).toBeLessThan(-0.9);
    expect(curve[1024]).toBeGreaterThan(0.9);
  });
});
