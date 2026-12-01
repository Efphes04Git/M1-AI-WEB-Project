import { describe, it, expect, vi } from 'vitest';
import { MotionAnalyzer, distance, distance3D } from '../motionAnalyzer.js';
import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { DualPinchEvent, GestureEvent, Point2D, Point3D } from '../types.js';

function makeLandmarks(
  wrist: Point2D,
  thumbTip: Point2D,
  indexTip: Point2D,
  middleMcp: Point2D
): Point2D[] {
  const points: Point2D[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  points[0] = wrist;
  points[4] = thumbTip;
  points[8] = indexTip;
  points[9] = middleMcp;
  return points;
}

function makeRockHornsLandmarks(overrides?: Partial<Record<number, Point2D>>): Point2D[] {
  const points: Point2D[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  points[0] = { x: 0.5, y: 0.8 };
  points[5] = { x: 0.4, y: 0.5 };
  points[9] = { x: 0.5, y: 0.5 };
  points[17] = { x: 0.6, y: 0.5 };
  points[4] = { x: 0.48, y: 0.52 };
  points[6] = { x: 0.38, y: 0.35 };
  points[8] = { x: 0.36, y: 0.15 };
  points[18] = { x: 0.62, y: 0.4 };
  points[20] = { x: 0.64, y: 0.2 };
  points[10] = { x: 0.5, y: 0.35 };
  points[12] = { x: 0.5, y: 0.42 };
  points[14] = { x: 0.56, y: 0.36 };
  points[16] = { x: 0.56, y: 0.43 };

  if (overrides) {
    for (const [idxStr, pt] of Object.entries(overrides)) {
      if (pt) points[Number(idxStr)] = pt;
    }
  }
  return points;
}

function makeHandResult(
  hands: Array<{
    landmarks: Point2D[];
    worldLandmarks?: Point3D[];
    handedness?: 'Left' | 'Right';
  }>
): HandLandmarkerResult {
  return {
    landmarks: hands.map((h) => h.landmarks),
    worldLandmarks: hands.map((h) => h.worldLandmarks ?? []),
    handedness: hands.map((h) =>
      h.handedness
        ? [{ categoryName: h.handedness, score: 0.99, index: 0, displayName: h.handedness }]
        : []
    ),
    handednesses: [],
  } as unknown as HandLandmarkerResult;
}

describe('MotionAnalyzer', () => {
  describe('distance & distance3D', () => {
    it('calculates 2D euclidean distance with optional aspectRatio correction', () => {
      expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBeCloseTo(5, 5);
      // On 16:9 (aspectRatio = 16/9), dx = 9/16 corresponds to physical distance 1.0
      expect(distance({ x: 0, y: 0 }, { x: 9 / 16, y: 0 }, 16 / 9)).toBeCloseTo(1, 5);
      expect(distance(undefined as unknown as Point2D, { x: 1, y: 1 })).toBe(0);
    });

    it('calculates 3D euclidean distance accurately', () => {
      expect(distance3D({ x: 0, y: 0, z: 0 }, { x: 1, y: 2, z: 2 })).toBeCloseTo(3, 5);
      expect(distance3D(null as unknown as Point3D, { x: 1, y: 1, z: 1 })).toBe(0);
    });
  });

  describe('calculatePinch & pinch hysteresis', () => {
    it('handles empty, sparse, or zero-palm landmarks safely', () => {
      expect(MotionAnalyzer.calculatePinch([])).toEqual({ pinchRatio: 1, isPinching: false });

      const sparse = new Array<Point2D>(21);
      sparse[0] = { x: 0.5, y: 0.5 };
      expect(MotionAnalyzer.calculatePinch(sparse)).toEqual({ pinchRatio: 1, isPinching: false });

      const zeroPalm = makeLandmarks(
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.5 }
      );
      expect(MotionAnalyzer.calculatePinch(zeroPalm)).toEqual({
        pinchRatio: 1,
        isPinching: false,
      });
    });

    it('calculates clamped pinch ratio and applies hysteresis to prevent threshold flicker', () => {
      const analyzer = new MotionAnalyzer({
        pinchCloseThreshold: 0.25,
        pinchOpenThreshold: 0.33,
        pinchSmoothingAlpha: 1, // isolate hysteresis behavior
      });

      // Palm length = 0.2; pinch distance = 0.04 -> ratio = 0.20 < 0.25 => isPinching = true
      const closed = makeLandmarks(
        { x: 0.5, y: 0.7 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.54 },
        { x: 0.5, y: 0.5 }
      );
      expect(analyzer.analyzeHand(closed, 0, 'Right', 1000).isPinching).toBe(true);

      // Jitter to ratio = 0.28 (between 0.25 and 0.33) -> MUST remain pinching!
      const jitter = makeLandmarks(
        { x: 0.5, y: 0.7 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.556 },
        { x: 0.5, y: 0.5 }
      );
      expect(analyzer.analyzeHand(jitter, 0, 'Right', 1033).isPinching).toBe(true);

      // Intentional open to ratio = 0.40 (> 0.33) -> releases cleanly
      const open = makeLandmarks(
        { x: 0.5, y: 0.7 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.58 },
        { x: 0.5, y: 0.5 }
      );
      expect(analyzer.analyzeHand(open, 0, 'Right', 1066).isPinching).toBe(false);
    });

    it('smooths pinchRatio via EMA to avoid audio zipper noise', () => {
      const analyzer = new MotionAnalyzer({ pinchSmoothingAlpha: 0.5 });

      const lm1 = makeLandmarks(
        { x: 0.5, y: 0.7 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.52 }, // ratio = 0.10
        { x: 0.5, y: 0.5 }
      );
      const ev1 = analyzer.analyzeHand(lm1, 0, 'Right', 1000);
      expect(ev1.pinchRatio).toBeCloseTo(0.1, 3);

      const lm2 = makeLandmarks(
        { x: 0.5, y: 0.7 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.6 }, // raw ratio = 0.50
        { x: 0.5, y: 0.5 }
      );
      const ev2 = analyzer.analyzeHand(lm2, 0, 'Right', 1033);
      expect(ev2.rawPinchRatio).toBeCloseTo(0.5, 3);
      expect(ev2.pinchRatio).toBeCloseTo(0.3, 3);
    });
  });

  describe('analyzeHand (motion, mirror correction, and anchored deadzone)', () => {
    it('initializes first frame as IMMOBILE and detects mirror-corrected directions', () => {
      const analyzer = new MotionAnalyzer();
      const lm1 = makeLandmarks(
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.55 },
        { x: 0.5, y: 0.3 }
      );
      const ev1 = analyzer.analyzeHand(lm1, 0, 'Right', 1000);
      expect(ev1.direction).toBe('IMMOBILE');
      expect(ev1.velocity).toBe(0);

      // User moves right -> raw x decreases (0.50 -> 0.45) -> deltaX = +0.05 -> DROITE
      const lmRight = makeLandmarks(
        { x: 0.45, y: 0.51 },
        { x: 0.45, y: 0.51 },
        { x: 0.45, y: 0.56 },
        { x: 0.45, y: 0.31 }
      );
      const evRight = analyzer.analyzeHand(lmRight, 0, 'Right', 1100);
      expect(evRight.direction).toBe('DROITE');
      expect(evRight.deltaX).toBeCloseTo(0.05, 4);
      expect(evRight.velocity).toBeCloseTo(Math.hypot(0.05, 0.01) / 0.1, 2);

      // User moves up -> y decreases (0.51 -> 0.45) -> HAUT
      const lmUp = makeLandmarks(
        { x: 0.45, y: 0.45 },
        { x: 0.45, y: 0.45 },
        { x: 0.45, y: 0.5 },
        { x: 0.45, y: 0.25 }
      );
      expect(analyzer.analyzeHand(lmUp, 0, 'Right', 1200).direction).toBe('HAUT');
    });

    it('filters sensor jitter while STILL detecting slow continuous movement across frames', () => {
      const analyzer = new MotionAnalyzer();

      // Anchor at x = 0.50
      const atX = (x: number) =>
        makeLandmarks({ x, y: 0.5 }, { x, y: 0.5 }, { x, y: 0.55 }, { x, y: 0.3 });

      analyzer.analyzeHand(atX(0.5), 0, 'Right', 1000);

      // Pure jitter around 0.50 -> stays IMMOBILE
      expect(analyzer.analyzeHand(atX(0.505), 0, 'Right', 1033).direction).toBe('IMMOBILE');
      expect(analyzer.analyzeHand(atX(0.496), 0, 'Right', 1066).direction).toBe('IMMOBILE');

      // Slow continuous movement rightwards (-0.008/frame, each step < 0.015 deadzone!)
      expect(analyzer.analyzeHand(atX(0.492), 0, 'Right', 1100).direction).toBe('IMMOBILE');
      // Cumulative displacement from anchor 0.50 is now 0.016 >= 0.015 -> MUST detect DROITE!
      const slowMove = analyzer.analyzeHand(atX(0.484), 0, 'Right', 1133);
      expect(slowMove.direction).toBe('DROITE');
      expect(slowMove.deltaX).toBeCloseTo(0.016, 4);
      expect(slowMove.velocity).toBeGreaterThan(0);
    });

    it('calculates velocity correctly even when deltaT >= 1.0s', () => {
      const analyzer = new MotionAnalyzer();
      const lm1 = makeLandmarks(
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.55 },
        { x: 0.5, y: 0.3 }
      );
      analyzer.analyzeHand(lm1, 0, 'Right', 1000);

      const lm2 = makeLandmarks(
        { x: 0.44, y: 0.5 },
        { x: 0.44, y: 0.5 },
        { x: 0.44, y: 0.55 },
        { x: 0.44, y: 0.3 }
      );
      const event = analyzer.analyzeHand(lm2, 0, 'Right', 2500);
      expect(event.direction).toBe('DROITE');
      expect(event.velocity).toBeCloseTo(0.04, 3);
    });
  });

  describe('isRockHorns (2D aspect-corrected, 3D worldLandmarks, & symmetric hysteresis)', () => {
    it('detects valid Rock Horns pose and rejects invalid finger/thumb poses', () => {
      const valid = makeRockHornsLandmarks();
      expect(MotionAnalyzer.isRockHorns(valid)).toBe(true);

      // Index folded
      expect(MotionAnalyzer.isRockHorns(makeRockHornsLandmarks({ 8: { x: 0.38, y: 0.42 } }))).toBe(
        false
      );
      // Pinky folded
      expect(
        MotionAnalyzer.isRockHorns(makeRockHornsLandmarks({ 20: { x: 0.62, y: 0.45 } }))
      ).toBe(false);
      // Middle extended
      expect(MotionAnalyzer.isRockHorns(makeRockHornsLandmarks({ 12: { x: 0.5, y: 0.1 } }))).toBe(
        false
      );
      // Ring extended
      expect(
        MotionAnalyzer.isRockHorns(makeRockHornsLandmarks({ 16: { x: 0.56, y: 0.12 } }))
      ).toBe(false);
      // Thumb extended outward
      expect(MotionAnalyzer.isRockHorns(makeRockHornsLandmarks({ 4: { x: 0.1, y: 0.5 } }))).toBe(
        false
      );
      // Incomplete / sparse
      expect(MotionAnalyzer.isRockHorns([])).toBe(false);
    });

    it('remains rotation-invariant on 16:9 webcams when aspectRatio is set', () => {
      const aspectRatio = 16 / 9;
      const analyzer = new MotionAnalyzer({ aspectRatio });
      const base = makeRockHornsLandmarks();

      // Rotate physical pose by 90°, then project into normalized 16:9 image coordinates (x / aspectRatio)
      const rotated16x9 = base.map((pt) => {
        const dx = pt.x - 0.5;
        const dy = pt.y - 0.5;
        const rx = -dy;
        const ry = dx;
        return {
          x: 0.5 + rx / aspectRatio,
          y: 0.5 + ry,
        };
      });

      expect(analyzer.isRockHorns(rotated16x9)).toBe(true);
    });

    it('uses 3D worldLandmarks when explicitly enabled via useWorldLandmarks: true', () => {
      const analyzer = new MotionAnalyzer({ useWorldLandmarks: true });
      const flat2D = makeRockHornsLandmarks({
        // Simulate severe 2D foreshortening where index appears folded in 2D
        8: { x: 0.38, y: 0.42 },
      });
      // But in 3D worldLandmarks (meters), index is clearly extended along Z!
      const world3D: Point3D[] = makeRockHornsLandmarks().map((p) => ({
        x: (p.x - 0.5) * 0.2,
        y: (p.y - 0.5) * 0.2,
        z: 0,
      }));
      world3D[8] = { x: world3D[6].x, y: world3D[6].y, z: -0.09 }; // extended toward camera

      const result = makeHandResult([
        { landmarks: flat2D, worldLandmarks: world3D, handedness: 'Right' },
      ]);

      for (let i = 0; i < 5; i++) {
        analyzer.processResult(result, 1000 + i * 33);
      }
      expect(analyzer.isRockHornsActiveForHand(0)).toBe(true);
    });

    it('ignores noisy monocular Z in worldLandmarks by default so pinch works reliably at a distance', () => {
      const analyzer = new MotionAnalyzer({ aspectRatio: 16 / 9 });
      // Clean 2D pinch (distance ~0.025 vs palm 0.12 => ratio ~0.21 < 0.35)
      const lm2D = makeLandmarks(
        { x: 0.5, y: 0.62 },
        { x: 0.5, y: 0.5 },
        { x: 0.514, y: 0.5 },
        { x: 0.5, y: 0.5 }
      );
      // Noisy monocular 3D worldLandmarks with 4cm Z error between thumb & index
      const noisyWorld: Point3D[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
      noisyWorld[0] = { x: 0, y: 0.08, z: 0 };
      noisyWorld[9] = { x: 0, y: 0, z: 0 };
      noisyWorld[4] = { x: 0, y: 0, z: 0.02 };
      noisyWorld[8] = { x: 0, y: 0, z: -0.025 }; // 4.5cm Z error => would break 3D pinch (> 0.55)

      const events = analyzer.processResult(
        makeHandResult([{ landmarks: lm2D, worldLandmarks: noisyWorld, handedness: 'Right' }]),
        1000
      );
      expect(events[0].isPinching).toBe(true);
    });

    it('detects Rock Horns with realistic slightly curved pinky and tilted/relaxed thumb', () => {
      // Pinky tip only 1.09x farther than PIP (used to fail strict 1.15 threshold!)
      const relaxed = makeRockHornsLandmarks({
        18: { x: 0.62, y: 0.44 }, // dist to wrist (0.5, 0.8) = ~0.380
        20: { x: 0.64, y: 0.41 }, // dist to wrist = ~0.414 (ratio = 1.09 > 1.05)
        4: { x: 0.34, y: 0.54 },  // slightly relaxed thumb toward side (dist to 9 = 0.165 < 0.326)
      });
      expect(MotionAnalyzer.isRockHorns(relaxed)).toBe(true);
    });

    it('activates after 3 valid frames, resists 1-frame noise, deactivates after 3 invalid frames, and emits GestureEvents', () => {
      const analyzer = new MotionAnalyzer();
      const gestures: GestureEvent[] = [];
      analyzer.onGesture((g) => gestures.push(g));

      const rock = makeRockHornsLandmarks();
      const notRock = makeRockHornsLandmarks({ 8: { x: 0.38, y: 0.42 } });

      // 2 frames -> not yet active
      for (let i = 0; i < 2; i++) {
        const ev = analyzer.analyze(rock, 1000 + i * 33);
        expect(ev.isRockHorns).toBe(false);
      }
      expect(gestures.filter((g) => g.gesture === 'rock-horns')).toHaveLength(0);

      // 3rd frame -> activates + emits 'start'
      const ev3 = analyzer.analyze(rock, 1066);
      expect(ev3.isRockHorns).toBe(true);
      expect(ev3.rockHornsJustActivated).toBe(true);
      const rockGestures = () => gestures.filter((g) => g.gesture === 'rock-horns');
      expect(rockGestures()).toHaveLength(1);
      expect(rockGestures()[0]).toMatchObject({
        gesture: 'rock-horns',
        phase: 'start',
        handIndex: 0,
      });

      // 1 noisy invalid frame -> MUST stay active (release hysteresis = 3 frames)
      expect(analyzer.analyze(notRock, 1099).isRockHorns).toBe(true);
      // Recover with valid frame -> resets release counter
      expect(analyzer.analyze(rock, 1132).isRockHorns).toBe(true);
      expect(rockGestures()).toHaveLength(1);

      // 3 consecutive invalid frames -> deactivates + emits 'end'
      expect(analyzer.analyze(notRock, 1165).isRockHorns).toBe(true);
      expect(analyzer.analyze(notRock, 1198).isRockHorns).toBe(true);
      expect(analyzer.analyze(notRock, 1231).isRockHorns).toBe(false);
      expect(rockGestures()).toHaveLength(2);
      expect(rockGestures()[1]).toMatchObject({
        gesture: 'rock-horns',
        phase: 'end',
        handIndex: 0,
      });
    });

    it('emits pinch start/end GestureEvents and closes active gestures if hand disappears', () => {
      const analyzer = new MotionAnalyzer();
      const gestures: GestureEvent[] = [];
      analyzer.onGesture((g) => gestures.push(g));

      const rock = makeRockHornsLandmarks();
      for (let i = 0; i < 3; i++) {
        analyzer.processResult(
          makeHandResult([{ landmarks: rock, handedness: 'Left' }]),
          1000 + i * 33
        );
      }
      expect(gestures.filter((g) => g.gesture === 'rock-horns')).toHaveLength(1);

      // Hand leaves frame -> rock-horns end emitted
      analyzer.processResult(makeHandResult([]), 1200);
      expect(gestures.filter((g) => g.gesture === 'rock-horns')).toHaveLength(2);

      // New hand appears pinching -> pinch start, then leaves -> pinch end
      const pinched = makeLandmarks(
        { x: 0.5, y: 0.7 },
        { x: 0.5, y: 0.5 },
        { x: 0.52, y: 0.5 },
        { x: 0.5, y: 0.5 }
      );
      analyzer.processResult(makeHandResult([{ landmarks: pinched, handedness: 'Right' }]), 1300);
      analyzer.processResult(makeHandResult([]), 1350);

      const pinchGestures = gestures.filter((g) => g.gesture === 'pinch');
      expect(pinchGestures).toHaveLength(2);
      expect(pinchGestures[0]).toMatchObject({ gesture: 'pinch', phase: 'start', handIndex: 0 });
      expect(pinchGestures[1]).toMatchObject({ gesture: 'pinch', phase: 'end', handIndex: 0 });
    });
  });

  describe('processResult multi-hand slot stability & handedness', () => {
    it('does not swap hands when MediaPipe inverts detection order with identical handedness', () => {
      const analyzer = new MotionAnalyzer();
      const lmA1 = makeLandmarks({ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.5 }, { x: 0.2, y: 0.55 }, { x: 0.2, y: 0.3 });
      const lmB1 = makeLandmarks({ x: 0.8, y: 0.5 }, { x: 0.8, y: 0.5 }, { x: 0.8, y: 0.55 }, { x: 0.8, y: 0.3 });

      analyzer.processResult(
        makeHandResult([
          { landmarks: lmA1, handedness: 'Right' },
          { landmarks: lmB1, handedness: 'Right' },
        ]),
        1000
      );

      const lmA2 = makeLandmarks({ x: 0.23, y: 0.5 }, { x: 0.23, y: 0.5 }, { x: 0.23, y: 0.55 }, { x: 0.23, y: 0.3 });
      const lmB2 = makeLandmarks({ x: 0.83, y: 0.5 }, { x: 0.83, y: 0.5 }, { x: 0.83, y: 0.55 }, { x: 0.83, y: 0.3 });

      const events = analyzer.processResult(
        makeHandResult([
          { landmarks: lmB2, handedness: 'Right' },
          { landmarks: lmA2, handedness: 'Right' },
        ]),
        1050
      );

      expect(events[0].handIndex).toBe(0);
      expect(Math.abs(events[0].deltaX)).toBeCloseTo(0.03, 2);
      expect(events[1].handIndex).toBe(1);
      expect(Math.abs(events[1].deltaX)).toBeCloseTo(0.03, 2);
    });

    it('reports Unknown handedness when category is missing instead of defaulting to Right', () => {
      const analyzer = new MotionAnalyzer();
      const lm = makeLandmarks({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.55 }, { x: 0.5, y: 0.3 });
      const events = analyzer.processResult(makeHandResult([{ landmarks: lm }]), 1000);
      expect(events[0].handedness).toBe('Unknown');
    });

    it('reports departure of the correct slot when 1 of 2 hands leaves', () => {
      const analyzer = new MotionAnalyzer();
      const onLost = vi.fn();
      analyzer.onHandLost(onLost);

      const lm0 = makeLandmarks({ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.5 }, { x: 0.2, y: 0.55 }, { x: 0.2, y: 0.3 });
      const lm1 = makeLandmarks({ x: 0.8, y: 0.5 }, { x: 0.8, y: 0.5 }, { x: 0.8, y: 0.55 }, { x: 0.8, y: 0.3 });

      analyzer.processResult(
        makeHandResult([
          { landmarks: lm0, handedness: 'Right' },
          { landmarks: lm1, handedness: 'Left' },
        ]),
        1000
      );

      const lm1Next = makeLandmarks({ x: 0.81, y: 0.5 }, { x: 0.81, y: 0.5 }, { x: 0.81, y: 0.55 }, { x: 0.81, y: 0.3 });
      const events = analyzer.processResult(
        makeHandResult([{ landmarks: lm1Next, handedness: 'Left' }]),
        1050
      );

      expect(onLost).toHaveBeenCalledWith(0);
      expect(events).toHaveLength(1);
      expect(events[0].handIndex).toBe(1);
    });
  });

  describe('dual pinch (scroll wheel bimane)', () => {
    const makePinchHands = (
      hands: Array<{
        pinchX: number;
        pinchY: number;
        pinching: boolean;
        handedness: 'Left' | 'Right';
        palmSize?: number;
      }>
    ) =>
      makeHandResult(
        hands.map((h) => {
          const palm = h.palmSize ?? 0.3;
          return {
            landmarks: makeLandmarks(
              { x: h.pinchX, y: h.pinchY + palm * 0.6 },
              { x: h.pinchX, y: h.pinchY },
              { x: h.pinching ? h.pinchX + palm * 0.05 : h.pinchX + palm * 0.6, y: h.pinchY },
              { x: h.pinchX, y: h.pinchY - palm * 0.4 }
            ),
            handedness: h.handedness,
          };
        })
      );

    it('tracks join -> spread -> approach -> immediate stop on pinch release and flags MotionEvent.isDualPinchActive', () => {
      const analyzer = new MotionAnalyzer();
      const dualEvents: DualPinchEvent[] = [];
      analyzer.onDualPinch((ev) => dualEvents.push(ev));

      // Frame 1: Joined pinches (rawDist ~0.04, palm = 0.3 -> normalized ~0.13 < 0.65)
      const motion1 = analyzer.processResult(
        makePinchHands([
          { pinchX: 0.48, pinchY: 0.5, pinching: true, handedness: 'Left' },
          { pinchX: 0.52, pinchY: 0.5, pinching: true, handedness: 'Right' },
        ]),
        1000
      );

      expect(dualEvents).toHaveLength(1);
      expect(dualEvents[0].phase).toBe('start');
      expect(dualEvents[0].isJoined).toBe(true);
      expect(dualEvents[0].hasJoined).toBe(true);
      expect(motion1.every((e) => e.isDualPinchActive)).toBe(true);

      // Frame 2: Spread apart -> ÉCARTEMENT, wheelDelta > 0, hasJoined stays true!
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.35, pinchY: 0.5, pinching: true, handedness: 'Left' },
          { pinchX: 0.65, pinchY: 0.5, pinching: true, handedness: 'Right' },
        ]),
        1050
      );
      expect(dualEvents[1].phase).toBe('move');
      expect(dualEvents[1].direction).toBe('ÉCARTEMENT');
      expect(dualEvents[1].wheelDelta).toBeGreaterThan(0);
      expect(dualEvents[1].isJoined).toBe(false);
      expect(dualEvents[1].hasJoined).toBe(true);

      // Frame 3: Move closer -> RAPPROCHEMENT, wheelDelta < 0
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.42, pinchY: 0.5, pinching: true, handedness: 'Left' },
          { pinchX: 0.58, pinchY: 0.5, pinching: true, handedness: 'Right' },
        ]),
        1100
      );
      expect(dualEvents[2].direction).toBe('RAPPROCHEMENT');
      expect(dualEvents[2].wheelDelta).toBeLessThan(0);

      // Frame 4: Left hand releases pinch -> ends immediately!
      const motion4 = analyzer.processResult(
        makePinchHands([
          { pinchX: 0.3, pinchY: 0.5, pinching: false, handedness: 'Left' },
          { pinchX: 0.7, pinchY: 0.5, pinching: true, handedness: 'Right' },
        ]),
        1150
      );
      expect(dualEvents[3].phase).toBe('end');
      expect(dualEvents[3].wheelDelta).toBe(0);
      expect(dualEvents[3].hasJoined).toBe(true);
      expect(analyzer.isDualPinchActive).toBe(false);
      expect(motion4.every((e) => !e.isDualPinchActive)).toBe(true);
    });

    it('is invariant to camera depth (zooming both hands closer/farther without spreading produces 0 wheelDelta)', () => {
      const analyzer = new MotionAnalyzer();
      const dualEvents: DualPinchEvent[] = [];
      analyzer.onDualPinch((ev) => dualEvents.push(ev));

      // Distance = 0.20, palm = 0.20 -> normalizedDistance = 1.0
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.4, pinchY: 0.5, pinching: true, handedness: 'Left', palmSize: 0.2 },
          { pinchX: 0.6, pinchY: 0.5, pinching: true, handedness: 'Right', palmSize: 0.2 },
        ]),
        1000
      );

      // Move both hands twice as close to camera: distance = 0.40, palm = 0.40 -> normalizedDistance still 1.0!
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.3, pinchY: 0.5, pinching: true, handedness: 'Left', palmSize: 0.4 },
          { pinchX: 0.7, pinchY: 0.5, pinching: true, handedness: 'Right', palmSize: 0.4 },
        ]),
        1050
      );

      expect(dualEvents[1].phase).toBe('move');
      expect(dualEvents[1].direction).toBe('IMMOBILE');
      expect(dualEvents[1].wheelDelta).toBe(0);
    });

    it('ends dual pinch cleanly when one hand leaves or reset() is called', () => {
      const analyzer = new MotionAnalyzer();
      const dualEvents: DualPinchEvent[] = [];
      analyzer.onDualPinch((ev) => dualEvents.push(ev));

      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.4, pinchY: 0.5, pinching: true, handedness: 'Left' },
          { pinchX: 0.6, pinchY: 0.5, pinching: true, handedness: 'Right' },
        ]),
        1000
      );
      expect(analyzer.isDualPinchActive).toBe(true);

      // Only 1 hand remains
      analyzer.processResult(
        makePinchHands([{ pinchX: 0.6, pinchY: 0.5, pinching: true, handedness: 'Right' }]),
        1050
      );
      expect(analyzer.isDualPinchActive).toBe(false);
      expect(dualEvents[dualEvents.length - 1].phase).toBe('end');

      // Re-start and test reset()
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.4, pinchY: 0.5, pinching: true, handedness: 'Left' },
          { pinchX: 0.6, pinchY: 0.5, pinching: true, handedness: 'Right' },
        ]),
        1100
      );
      analyzer.reset(1150);
      expect(analyzer.isDualPinchActive).toBe(false);
      expect(dualEvents[dualEvents.length - 1].phase).toBe('end');
      expect(dualEvents[dualEvents.length - 1].timestamp).toBe(1150);
    });

    it('sets endedJoined: true on release when pinches were joined (deselection) and provides mirror-corrected selectionBounds', () => {
      const analyzer = new MotionAnalyzer();
      const dualEvents: DualPinchEvent[] = [];
      analyzer.onDualPinch((ev) => dualEvents.push(ev));

      // Frame 1: Spread hands (raw x=0.25 and x=0.75 -> mirrored [0.25, 0.75])
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.25, pinchY: 0.5, pinching: true, handedness: 'Right' },
          { pinchX: 0.75, pinchY: 0.5, pinching: true, handedness: 'Left' },
        ]),
        1000
      );
      expect(dualEvents[0].selectionBounds).not.toBeNull();
      expect(dualEvents[0].selectionBounds![0]).toBeCloseTo(0.24, 1);
      expect(dualEvents[0].selectionBounds![1]).toBeCloseTo(0.74, 1);
      expect(dualEvents[0].endedJoined).toBe(false);

      // Frame 2: Bring both pinches together (joined)
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.48, pinchY: 0.5, pinching: true, handedness: 'Right' },
          { pinchX: 0.52, pinchY: 0.5, pinching: true, handedness: 'Left' },
        ]),
        1050
      );
      expect(dualEvents[1].isJoined).toBe(true);

      // Frame 3: Release while joined -> endedJoined === true (deselection!)
      analyzer.processResult(
        makePinchHands([
          { pinchX: 0.48, pinchY: 0.5, pinching: false, handedness: 'Right' },
          { pinchX: 0.52, pinchY: 0.5, pinching: false, handedness: 'Left' },
        ]),
        1100
      );
      expect(dualEvents[2].phase).toBe('end');
      expect(dualEvents[2].endedJoined).toBe(true);
      expect(dualEvents[2].selectionBounds).toBeNull();
    });
  });

  describe('audio editing hand poses (point, two-fingers, fist, thumb-down)', () => {
    function makeFoldedHand(overrides?: Partial<Record<number, Point2D>>): Point2D[] {
      const p: Point2D[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
      p[0] = { x: 0.5, y: 0.8 }; // wrist
      p[2] = { x: 0.42, y: 0.65 }; // thumb MCP
      p[3] = { x: 0.45, y: 0.58 }; // thumb IP
      p[4] = { x: 0.48, y: 0.52 }; // thumb TIP (tucked near palm)
      p[5] = { x: 0.4, y: 0.5 }; // index MCP
      p[6] = { x: 0.4, y: 0.38 }; // index PIP
      p[8] = { x: 0.4, y: 0.44 }; // index TIP (folded)
      p[9] = { x: 0.5, y: 0.5 }; // middle MCP
      p[10] = { x: 0.5, y: 0.36 }; // middle PIP
      p[12] = { x: 0.5, y: 0.43 }; // middle TIP (folded)
      p[14] = { x: 0.56, y: 0.37 }; // ring PIP
      p[16] = { x: 0.56, y: 0.44 }; // ring TIP (folded)
      p[17] = { x: 0.6, y: 0.5 }; // pinky MCP
      p[18] = { x: 0.62, y: 0.4 }; // pinky PIP
      p[20] = { x: 0.62, y: 0.46 }; // pinky TIP (folded)

      if (overrides) {
        for (const [k, v] of Object.entries(overrides)) {
          if (v) p[Number(k)] = v;
        }
      }
      return p;
    }

    it('distinguishes fist (Play/Pause), thumb-down (Undo), point (Fade), and two-fingers (Scrub) without overlap', () => {
      const fist = makeFoldedHand();
      expect(MotionAnalyzer.isFist(fist)).toBe(true);
      expect(MotionAnalyzer.isThumbDown(fist)).toBe(false);
      expect(MotionAnalyzer.isPointing(fist)).toBe(false);
      expect(MotionAnalyzer.isTwoFingers(fist)).toBe(false);
      expect(MotionAnalyzer.isRockHorns(fist)).toBe(false);

      const point = makeFoldedHand({ 8: { x: 0.38, y: 0.15 } });
      expect(MotionAnalyzer.isPointing(point)).toBe(true);
      expect(MotionAnalyzer.isTwoFingers(point)).toBe(false);
      expect(MotionAnalyzer.isFist(point)).toBe(false);
      expect(MotionAnalyzer.isRockHorns(point)).toBe(false);

      const twoFingers = makeFoldedHand({
        8: { x: 0.38, y: 0.15 },
        12: { x: 0.5, y: 0.12 },
      });
      expect(MotionAnalyzer.isTwoFingers(twoFingers)).toBe(true);
      expect(MotionAnalyzer.isPointing(twoFingers)).toBe(false);
      expect(MotionAnalyzer.isRockHorns(twoFingers)).toBe(false);

      // Thumb pointing clearly downward (y increases downward in image coordinates)
      const thumbDown = makeFoldedHand({
        2: { x: 0.42, y: 0.55 },
        3: { x: 0.42, y: 0.68 },
        4: { x: 0.42, y: 0.85 },
      });
      expect(MotionAnalyzer.isThumbDown(thumbDown)).toBe(true);
      expect(MotionAnalyzer.isThumbUp(thumbDown)).toBe(false);
      expect(MotionAnalyzer.isFist(thumbDown)).toBe(false);
      expect(MotionAnalyzer.isPointing(thumbDown)).toBe(false);

      // Thumb pointing clearly upward (y decreases upward in image coordinates)
      const thumbUp = makeFoldedHand({
        2: { x: 0.42, y: 0.55 },
        3: { x: 0.42, y: 0.42 },
        4: { x: 0.42, y: 0.25 },
      });
      expect(MotionAnalyzer.isThumbUp(thumbUp)).toBe(true);
      expect(MotionAnalyzer.isThumbDown(thumbUp)).toBe(false);
      expect(MotionAnalyzer.isFist(thumbUp)).toBe(false);
      expect(MotionAnalyzer.isPointing(thumbUp)).toBe(false);
    });

    it('requires holding both thumb-down hands for 1000ms before triggering dual-thumb-down', () => {
      const analyzer = new MotionAnalyzer({
        undoActivateFrames: 2,
        poseReleaseFrames: 1,
        dualThumbDownHoldMs: 1000,
      });
      const gestures: GestureEvent[] = [];
      analyzer.onGesture((g) => gestures.push(g));

      const leftThumbDown = makeFoldedHand({
        0: { x: 0.25, y: 0.8 },
        2: { x: 0.2, y: 0.55 },
        3: { x: 0.2, y: 0.68 },
        4: { x: 0.2, y: 0.85 },
        5: { x: 0.18, y: 0.5 },
        6: { x: 0.18, y: 0.38 },
        8: { x: 0.18, y: 0.44 },
        9: { x: 0.25, y: 0.5 },
        10: { x: 0.25, y: 0.36 },
        12: { x: 0.25, y: 0.43 },
        14: { x: 0.3, y: 0.37 },
        16: { x: 0.3, y: 0.44 },
        17: { x: 0.33, y: 0.5 },
        18: { x: 0.34, y: 0.4 },
        20: { x: 0.34, y: 0.46 },
      });

      const rightThumbDown = makeFoldedHand({
        0: { x: 0.75, y: 0.8 },
        2: { x: 0.7, y: 0.55 },
        3: { x: 0.7, y: 0.68 },
        4: { x: 0.7, y: 0.85 },
        5: { x: 0.68, y: 0.5 },
        6: { x: 0.68, y: 0.38 },
        8: { x: 0.68, y: 0.44 },
        9: { x: 0.75, y: 0.5 },
        10: { x: 0.75, y: 0.36 },
        12: { x: 0.75, y: 0.43 },
        14: { x: 0.8, y: 0.37 },
        16: { x: 0.8, y: 0.44 },
        17: { x: 0.83, y: 0.5 },
        18: { x: 0.84, y: 0.4 },
        20: { x: 0.84, y: 0.46 },
      });

      const bothResult = makeHandResult([
        { landmarks: leftThumbDown, handedness: 'Left' },
        { landmarks: rightThumbDown, handedness: 'Right' },
      ]);
      const dualEvents = () => gestures.filter((g) => g.gesture === 'dual-thumb-down');

      // Frame 1 & 2: both hands activate thumb-down at t=1050 (hold timer starts)
      analyzer.processResult(bothResult, 1000);
      analyzer.processResult(bothResult, 1050);
      expect(analyzer.isDualThumbDownActive).toBe(false);
      expect(analyzer.dualThumbDownProgress).toBe(0);

      // 500ms held (t=1550) -> progress = 0.5, NOT triggered yet!
      analyzer.processResult(bothResult, 1550);
      expect(analyzer.isDualThumbDownActive).toBe(false);
      expect(analyzer.dualThumbDownProgress).toBeCloseTo(0.5, 2);
      expect(dualEvents()).toHaveLength(0);

      // Early release before 1000ms -> resets progress to 0, never triggers!
      analyzer.processResult(
        makeHandResult([{ landmarks: leftThumbDown, handedness: 'Left' }]),
        1600
      );
      expect(analyzer.dualThumbDownProgress).toBe(0);
      expect(dualEvents()).toHaveLength(0);

      // Hold again for full 1000ms (starts at t=2050, reaches 1000ms at t=3050)
      analyzer.processResult(bothResult, 2000);
      analyzer.processResult(bothResult, 2050);
      analyzer.processResult(bothResult, 3050);
      expect(analyzer.isDualThumbDownActive).toBe(true);
      expect(analyzer.dualThumbDownProgress).toBe(1);
      expect(dualEvents()).toHaveLength(1);
      expect(dualEvents()[0]).toMatchObject({ gesture: 'dual-thumb-down', phase: 'start' });

      // Release after trigger -> emits 'end' and resets progress
      analyzer.processResult(
        makeHandResult([{ landmarks: leftThumbDown, handedness: 'Left' }]),
        3100
      );
      expect(analyzer.isDualThumbDownActive).toBe(false);
      expect(analyzer.dualThumbDownProgress).toBe(0);
      expect(dualEvents()).toHaveLength(2);
      expect(dualEvents()[1]).toMatchObject({ gesture: 'dual-thumb-down', phase: 'end' });
    });
  });
});
