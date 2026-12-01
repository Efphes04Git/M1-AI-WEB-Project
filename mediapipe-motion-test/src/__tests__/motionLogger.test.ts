import { describe, it, expect } from 'vitest';
import { MotionLogger } from '../motionLogger.js';
import type { DualPinchEvent, MotionEvent } from '../types.js';

function makeMotionEvent(overrides: Partial<MotionEvent> = {}): MotionEvent {
  return {
    handIndex: 0,
    handedness: 'Right',
    direction: 'DROITE',
    velocity: 0.85,
    deltaX: 0.05,
    deltaY: 0,
    pinchRatio: 0.14,
    rawPinchRatio: 0.14,
    isPinching: true,
    isRockHorns: false,
    rockHornsJustActivated: false,
    activePose: 'none',
    isDualPinchActive: false,
    timestamp: 1000,
    ...overrides,
  };
}

describe('MotionLogger', () => {
  it('logs hand detection and loss with correct formats', () => {
    const logs: string[] = [];
    const logger = new MotionLogger((msg) => logs.push(msg));

    logger.onHandDetected(0);
    logger.onHandLost(0);
    logger.onHandDetected(1);
    logger.onHandLost(1);

    expect(logs).toEqual([
      '[HAND DETECTED] Main #0 détectée',
      '[HAND LOST] Main #0 perdue',
      '[HAND DETECTED] Main #1 détectée',
      '[HAND LOST] Main #1 perdue',
    ]);
  });

  it('throttles logs at 200ms per hand', () => {
    const logs: string[] = [];
    const logger = new MotionLogger((msg) => logs.push(msg));

    const event1 = makeMotionEvent({ timestamp: 1000 });
    expect(logger.logMotion(event1)).toBe(true);
    expect(logs[0]).toBe('[MOTION] Main #0 | Dir: DROITE | Vitesse: 0.85 | Pinch: 14% (FERMÉ)');

    // 50ms later -> suppressed by throttle
    expect(logger.logMotion(makeMotionEvent({ timestamp: 1050 }))).toBe(false);
    expect(logs.length).toBe(1);

    // 210ms later -> allowed
    expect(logger.logMotion(makeMotionEvent({ timestamp: 1210 }))).toBe(true);
    expect(logs.length).toBe(2);
  });

  it('does not spam IMMOBILE on first appearance and filters pinch delta <= 0.05', () => {
    const logs: string[] = [];
    const logger = new MotionLogger((msg) => logs.push(msg));

    // First frame IMMOBILE at pinch 0.50 -> initializes baseline without logging noise
    const ev1 = makeMotionEvent({
      direction: 'IMMOBILE',
      velocity: 0,
      deltaX: 0,
      pinchRatio: 0.5,
      rawPinchRatio: 0.5,
      isPinching: false,
      timestamp: 1000,
    });
    expect(logger.logMotion(ev1)).toBe(false);
    expect(logs).toHaveLength(0);

    // Small pinch change (0.02 <= 0.05) -> still suppressed
    expect(
      logger.logMotion({ ...ev1, pinchRatio: 0.52, rawPinchRatio: 0.52, timestamp: 1300 })
    ).toBe(false);
    expect(logs).toHaveLength(0);

    // Significant pinch change (0.10 > 0.05) -> logged!
    expect(
      logger.logMotion({ ...ev1, pinchRatio: 0.6, rawPinchRatio: 0.6, timestamp: 1600 })
    ).toBe(true);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toBe('[MOTION] Main #0 | Dir: IMMOBILE | Vitesse: 0.00 | Pinch: 60% (OUVERT)');
  });

  it('throttles hand #0 and hand #1 independently', () => {
    const logs: string[] = [];
    const logger = new MotionLogger((msg) => logs.push(msg));

    expect(logger.logMotion(makeMotionEvent({ handIndex: 0, timestamp: 1000 }))).toBe(true);
    expect(
      logger.logMotion(makeMotionEvent({ handIndex: 1, handedness: 'Left', timestamp: 1050 }))
    ).toBe(true);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toContain('Main #0');
    expect(logs[1]).toContain('Main #1');
  });

  it('logs rock-horns gesture transitions per hand', () => {
    const logs: string[] = [];
    const logger = new MotionLogger((msg) => logs.push(msg));

    logger.onGesture({
      gesture: 'rock-horns',
      phase: 'start',
      handIndex: 1,
      handedness: 'Left',
      timestamp: 1000,
    });
    logger.onGesture({
      gesture: 'rock-horns',
      phase: 'end',
      handIndex: 1,
      handedness: 'Left',
      timestamp: 2000,
    });

    expect(logs).toEqual([
      '[GESTURE] 🤘 Cornes du rock DÉTECTÉES (Main #1)',
      '[GESTURE] Cornes du rock relâchées (Main #1)',
    ]);
  });

  it('logs dual-pinch lifecycle and throttles move logs', () => {
    const logs: string[] = [];
    const logger = new MotionLogger((msg) => logs.push(msg));

    const base: DualPinchEvent = {
      phase: 'start',
      direction: 'IMMOBILE',
      distance: 0.1,
      normalizedDistance: 0.4,
      delta: 0,
      wheelDelta: 0,
      totalDelta: 0,
      scale: 1,
      isJoined: true,
      hasJoined: true,
      endedJoined: false,
      selectionBounds: [0.45, 0.55],
      pinchPoints: [
        { x: 0.45, y: 0.5 },
        { x: 0.55, y: 0.5 },
      ],
      timestamp: 1000,
    };

    expect(logger.onDualPinch(base, 0)).toBe(true);
    expect(logs[0]).toContain('[DUAL PINCH] START');

    // Move 50ms later -> throttled
    expect(
      logger.onDualPinch(
        { ...base, phase: 'move', direction: 'ÉCARTEMENT', delta: 0.2, wheelDelta: 50, timestamp: 1050 },
        50
      )
    ).toBe(false);

    // Move 200ms later -> logged
    expect(
      logger.onDualPinch(
        { ...base, phase: 'move', direction: 'ÉCARTEMENT', delta: 0.3, wheelDelta: 75, timestamp: 1200 },
        125
      )
    ).toBe(true);
    expect(logs[1]).toContain('ÉCARTEMENT');

    // End -> always logged
    expect(logger.onDualPinch({ ...base, phase: 'end', scale: 2.1, timestamp: 1250 }, 125)).toBe(
      true
    );
    expect(logs[2]).toContain('[DUAL PINCH] END');
  });
});
