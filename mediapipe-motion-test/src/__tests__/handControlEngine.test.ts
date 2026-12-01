import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HandControlEngine } from '../handControlEngine.js';
import { MotionAnalyzer } from '../motionAnalyzer.js';
import type { HandTracker } from '../tracker.js';
import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { EngineStatus } from '../types.js';

function createMockVideo(width = 1280, height = 720) {
  const video = document.createElement('video');
  let currentTime = 0;
  Object.defineProperty(video, 'videoWidth', { value: width, configurable: true });
  Object.defineProperty(video, 'videoHeight', { value: height, configurable: true });
  Object.defineProperty(video, 'readyState', { value: 4, configurable: true });
  Object.defineProperty(video, 'currentTime', {
    get: () => currentTime,
    set: (v: number) => {
      currentTime = v;
    },
    configurable: true,
  });
  return video;
}

describe('HandControlEngine', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 42));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  it('starts cleanly, syncs aspect ratio, processes frames, and disposes all resources', async () => {
    const mockTracker = {
      init: vi.fn().mockResolvedValue(undefined),
      detect: vi.fn().mockReturnValue({
        landmarks: [Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }))],
        worldLandmarks: [],
        handedness: [[{ categoryName: 'Right', score: 0.99, index: 0, displayName: 'Right' }]],
        handednesses: [],
      } as unknown as HandLandmarkerResult),
      close: vi.fn(),
      isReady: vi.fn().mockReturnValue(true),
    } as unknown as HandTracker;

    const setupCameraFn = vi.fn().mockImplementation(async (v: HTMLVideoElement) => v);
    const stopCameraFn = vi.fn();

    const engine = new HandControlEngine(
      {},
      { tracker: mockTracker, analyzer: new MotionAnalyzer(), setupCameraFn, stopCameraFn }
    );

    const statuses: EngineStatus[] = [];
    const onFrame = vi.fn();
    engine.onStatusChange((s) => statuses.push(s));
    engine.onFrame(onFrame);

    const video = createMockVideo(1280, 720);
    await engine.start(video);

    expect(engine.isRunning).toBe(true);
    expect(engine.analyzer.aspectRatio).toBeCloseTo(16 / 9, 4);
    expect(statuses).toEqual(['initializing', 'ready']);

    // Advance video time and process frame
    video.currentTime = 0.033;
    engine.processVideoFrame(1000);

    expect(mockTracker.detect).toHaveBeenCalledTimes(1);
    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(engine.status).toBe('active');

    // Same video currentTime -> skipped (no duplicate inference)
    engine.processVideoFrame(1016);
    expect(mockTracker.detect).toHaveBeenCalledTimes(1);

    // Dispose cleans up RAF, camera, and MediaPipe tracker
    engine.dispose();
    expect(engine.isRunning).toBe(false);
    expect(cancelAnimationFrame).toHaveBeenCalledWith(42);
    expect(stopCameraFn).toHaveBeenCalledWith(video);
    expect(mockTracker.close).toHaveBeenCalledTimes(1);
  });

  it('ignores transient null detection frames without losing active hands', async () => {
    const handResult = {
      landmarks: [Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }))],
      worldLandmarks: [],
      handedness: [[{ categoryName: 'Left', score: 0.99, index: 0, displayName: 'Left' }]],
      handednesses: [],
    } as unknown as HandLandmarkerResult;

    const detect = vi.fn().mockReturnValueOnce(handResult).mockReturnValueOnce(null);
    const mockTracker = {
      init: vi.fn().mockResolvedValue(undefined),
      detect,
      close: vi.fn(),
      isReady: vi.fn().mockReturnValue(true),
    } as unknown as HandTracker;

    const engine = new HandControlEngine(
      {},
      {
        tracker: mockTracker,
        setupCameraFn: vi.fn().mockImplementation(async (v: HTMLVideoElement) => v),
        stopCameraFn: vi.fn(),
      }
    );

    const onLost = vi.fn();
    engine.onHandLost(onLost);

    const video = createMockVideo();
    await engine.start(video);

    video.currentTime = 0.033;
    engine.processVideoFrame(1000);
    expect(engine.status).toBe('active');

    // Transient null from tracker.detect -> hand must NOT be marked lost!
    video.currentTime = 0.066;
    engine.processVideoFrame(1033);
    expect(onLost).not.toHaveBeenCalled();
    expect(engine.status).toBe('active');
  });

  it('stops camera cleanly if tracker.init() fails during start()', async () => {
    const mockTracker = {
      init: vi.fn().mockRejectedValue(new Error('WASM load failed')),
      detect: vi.fn(),
      close: vi.fn(),
      isReady: vi.fn().mockReturnValue(false),
    } as unknown as HandTracker;

    const stopCameraFn = vi.fn();
    const engine = new HandControlEngine(
      {},
      {
        tracker: mockTracker,
        setupCameraFn: vi.fn().mockImplementation(async (v: HTMLVideoElement) => v),
        stopCameraFn,
      }
    );

    const video = createMockVideo();
    await expect(engine.start(video)).rejects.toThrow('WASM load failed');
    expect(stopCameraFn).toHaveBeenCalledWith(video);
    expect(engine.status).toBe('error');
    expect(engine.isRunning).toBe(false);
  });

  it('bindActions routes gestures cleanly, suppresses single-hand onMove during dual pinch, and unbinds cleanly', () => {
    const analyzer = new MotionAnalyzer();
    const engine = new HandControlEngine({}, { analyzer });

    const onPinchStart = vi.fn();
    const onPinchEnd = vi.fn();
    const onDualPinchStart = vi.fn();
    const onDualPinchWheel = vi.fn();
    const onDualPinchEnd = vi.fn();
    const onMove = vi.fn();

    const unbind = engine.bindActions({
      onPinchStart,
      onPinchEnd,
      onDualPinchStart,
      onDualPinchWheel,
      onDualPinchEnd,
      onMove,
    });

    const makePinch = (x: number, pinching: boolean) => {
      const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
      lm[0] = { x, y: 0.7 };
      lm[4] = { x, y: 0.5 };
      lm[8] = { x: pinching ? x + 0.01 : x + 0.18, y: 0.5 };
      lm[9] = { x, y: 0.4 };
      return lm;
    };

    const frame = (hands: Array<{ x: number; pinching: boolean; side: 'Left' | 'Right' }>) =>
      ({
        landmarks: hands.map((h) => makePinch(h.x, h.pinching)),
        worldLandmarks: [],
        handedness: hands.map((h) => [
          { categoryName: h.side, score: 0.99, index: 0, displayName: h.side },
        ]),
        handednesses: [],
      }) as unknown as HandLandmarkerResult;

    // 2 hands pinching close together -> starts dual pinch
    analyzer.processResult(
      frame([
        { x: 0.45, pinching: true, side: 'Left' },
        { x: 0.55, pinching: true, side: 'Right' },
      ]),
      1000
    );
    expect(onPinchStart).toHaveBeenCalledTimes(2);
    expect(onDualPinchStart).toHaveBeenCalledTimes(1);

    // Spread hands apart -> emits onDualPinchWheel and SUPPRESSES single-hand onMove!
    analyzer.processResult(
      frame([
        { x: 0.3, pinching: true, side: 'Left' },
        { x: 0.7, pinching: true, side: 'Right' },
      ]),
      1050
    );
    expect(onDualPinchWheel).toHaveBeenCalledTimes(1);
    expect(onMove).not.toHaveBeenCalled();

    // Release one pinch -> ends dual pinch and emits onPinchEnd
    analyzer.processResult(
      frame([
        { x: 0.3, pinching: false, side: 'Left' },
        { x: 0.7, pinching: true, side: 'Right' },
      ]),
      1100
    );
    expect(onDualPinchEnd).toHaveBeenCalledTimes(1);
    expect(onPinchEnd).toHaveBeenCalledTimes(1);

    // Unbind stops all further callbacks
    unbind();
    analyzer.processResult(frame([]), 1150);
    expect(onPinchEnd).toHaveBeenCalledTimes(1);
  });

  it('bindActions routes volume, fade in/out, scrub, play/pause, undo, and selection clear', () => {
    const analyzer = new MotionAnalyzer({
      poseActivateFrames: 1,
      undoActivateFrames: 1,
    });
    const engine = new HandControlEngine({}, { analyzer });

    const onVolumeChange = vi.fn();
    const onFadeIn = vi.fn();
    const onFadeOut = vi.fn();
    const onScrub = vi.fn();
    const onPlayPause = vi.fn();
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onRevertAll = vi.fn();

    engine.bindActions({
      onVolumeChange,
      onFadeIn,
      onFadeOut,
      onScrub,
      onPlayPause,
      onUndo,
      onRedo,
      onRevertAll,
      guard: {
        discreteCooldownMs: 0,
        revertAllCooldownMs: 0,
        sessionReleaseCooldownMs: 0,
        undoGraceMs: 0,
        fadeMinDelta: 0,
      },
    });

    const basePose = (wx: number, wy: number, overrides: Partial<Record<number, { x: number; y: number }>> = {}) => {
      const p = Array.from({ length: 21 }, () => ({ x: wx, y: wy - 0.3 }));
      p[0] = { x: wx, y: wy };
      p[2] = { x: wx - 0.08, y: wy - 0.15 };
      p[3] = { x: wx - 0.05, y: wy - 0.22 };
      p[4] = { x: wx - 0.02, y: wy - 0.28 };
      p[5] = { x: wx - 0.1, y: wy - 0.3 };
      p[6] = { x: wx - 0.1, y: wy - 0.42 };
      p[8] = { x: wx - 0.1, y: wy - 0.36 };
      p[9] = { x: wx, y: wy - 0.3 };
      p[10] = { x: wx, y: wy - 0.44 };
      p[12] = { x: wx, y: wy - 0.37 };
      p[14] = { x: wx + 0.06, y: wy - 0.43 };
      p[16] = { x: wx + 0.06, y: wy - 0.36 };
      p[17] = { x: wx + 0.1, y: wy - 0.3 };
      p[18] = { x: wx + 0.12, y: wy - 0.4 };
      p[20] = { x: wx + 0.12, y: wy - 0.34 };
      for (const [k, v] of Object.entries(overrides)) {
        if (v) p[Number(k)] = v;
      }
      return p;
    };

    const send = (lm: { x: number; y: number }[], t: number) =>
      analyzer.processResult(
        {
          landmarks: [lm],
          worldLandmarks: [],
          handedness: [[{ categoryName: 'Right', score: 0.99, index: 0, displayName: 'Right' }]],
          handednesses: [],
        } as unknown as HandLandmarkerResult,
        t
      );

    // 1. Fist -> Play/Pause
    send(basePose(0.5, 0.8), 1000);
    expect(onPlayPause).toHaveBeenCalledTimes(1);

    // 2. Thumb down -> Undo
    send(
      basePose(0.5, 0.8, {
        2: { x: 0.42, y: 0.55 },
        3: { x: 0.42, y: 0.68 },
        4: { x: 0.42, y: 0.85 },
      }),
      1050
    );
    expect(onUndo).toHaveBeenCalledTimes(1);

    // 2b. Thumb up -> Redo
    send(
      basePose(0.5, 0.8, {
        2: { x: 0.42, y: 0.55 },
        3: { x: 0.42, y: 0.42 },
        4: { x: 0.42, y: 0.25 },
      }),
      1070
    );
    expect(onRedo).toHaveBeenCalledTimes(1);

    // 2c. Both hands thumb down -> must hold for 1000ms to trigger Revert All Changes
    analyzer.reset(1075);
    const dualThumbResult = {
      landmarks: [
        basePose(0.25, 0.8, {
          2: { x: 0.2, y: 0.55 },
          3: { x: 0.2, y: 0.68 },
          4: { x: 0.2, y: 0.85 },
        }),
        basePose(0.75, 0.8, {
          2: { x: 0.7, y: 0.55 },
          3: { x: 0.7, y: 0.68 },
          4: { x: 0.7, y: 0.85 },
        }),
      ],
      worldLandmarks: [],
      handedness: [
        [{ categoryName: 'Left', score: 0.99, index: 0, displayName: 'Left' }],
        [{ categoryName: 'Right', score: 0.99, index: 1, displayName: 'Right' }],
      ],
      handednesses: [],
    } as unknown as HandLandmarkerResult;

    analyzer.processResult(dualThumbResult, 1080);
    expect(onRevertAll).not.toHaveBeenCalled();
    analyzer.processResult(dualThumbResult, 2080); // 1000ms held
    expect(onRevertAll).toHaveBeenCalledTimes(1);

    // 3. Point + move right (raw x decreases) -> Fade In; then move left -> Fade Out
    const pointing = (wx: number) =>
      basePose(wx, 0.8, {
        4: { x: wx + 0.05, y: 0.55 },
        8: { x: wx - 0.12, y: 0.15 },
      });
    analyzer.reset(1080);
    send(pointing(0.5), 1100);
    send(pointing(0.42), 1150); // right -> Fade In
    expect(onFadeIn).toHaveBeenCalledTimes(1);
    send(pointing(0.52), 1200); // left -> Fade Out
    expect(onFadeOut).toHaveBeenCalledTimes(1);

    // 4. Two fingers + move right -> Scrub
    const twoFingers = (wx: number) =>
      basePose(wx, 0.8, {
        4: { x: wx + 0.05, y: 0.55 },
        8: { x: wx - 0.12, y: 0.15 },
        12: { x: wx, y: 0.12 },
      });
    analyzer.reset(1220);
    send(twoFingers(0.5), 1250);
    send(twoFingers(0.42), 1300);
    expect(onScrub).toHaveBeenCalledTimes(1);

    // 5. Pinch + move up -> Volume (+dB)
    const pinchAtY = (wy: number) =>
      basePose(0.5, wy, {
        4: { x: 0.45, y: wy - 0.3 },
        8: { x: 0.46, y: wy - 0.3 },
        12: { x: 0.5, y: wy - 0.65 }, // middle extended so it's NOT a fist
      });
    analyzer.reset(1320);
    send(pinchAtY(0.8), 1350);
    send(pinchAtY(0.7), 1400); // up -> +dB
    expect(onVolumeChange).toHaveBeenCalledTimes(1);
    expect(onVolumeChange.mock.calls[0][0].deltaDb).toBeGreaterThan(0);
  });

  it('guard enforces discrete global cooldown and fade minimum amplitude', () => {
    const analyzer = new MotionAnalyzer({
      poseActivateFrames: 1,
      poseReleaseFrames: 1,
      undoActivateFrames: 1,
    });
    const engine = new HandControlEngine({}, { analyzer });

    const onPlayPause = vi.fn();
    const onRedo = vi.fn();
    const onFadeIn = vi.fn();

    engine.bindActions({
      onPlayPause,
      onRedo,
      onFadeIn,
      // defaults: discreteCooldownMs = 700, fadeMinDelta = 0.06
    });

    const basePose = (wx: number, wy: number, overrides: Partial<Record<number, { x: number; y: number }>> = {}) => {
      const p = Array.from({ length: 21 }, () => ({ x: wx, y: wy - 0.3 }));
      p[0] = { x: wx, y: wy };
      p[2] = { x: wx - 0.08, y: wy - 0.15 };
      p[3] = { x: wx - 0.05, y: wy - 0.22 };
      p[4] = { x: wx - 0.02, y: wy - 0.28 };
      p[5] = { x: wx - 0.1, y: wy - 0.3 };
      p[6] = { x: wx - 0.1, y: wy - 0.42 };
      p[8] = { x: wx - 0.1, y: wy - 0.36 };
      p[9] = { x: wx, y: wy - 0.3 };
      p[10] = { x: wx, y: wy - 0.44 };
      p[12] = { x: wx, y: wy - 0.37 };
      p[14] = { x: wx + 0.06, y: wy - 0.43 };
      p[16] = { x: wx + 0.06, y: wy - 0.36 };
      p[17] = { x: wx + 0.1, y: wy - 0.3 };
      p[18] = { x: wx + 0.12, y: wy - 0.4 };
      p[20] = { x: wx + 0.12, y: wy - 0.34 };
      for (const [k, v] of Object.entries(overrides)) {
        if (v) p[Number(k)] = v;
      }
      return p;
    };

    const send = (lm: { x: number; y: number }[], t: number) =>
      analyzer.processResult(
        {
          landmarks: [lm],
          worldLandmarks: [],
          handedness: [[{ categoryName: 'Right', score: 0.99, index: 0, displayName: 'Right' }]],
          handednesses: [],
        } as unknown as HandLandmarkerResult,
        t
      );

    const thumbUp = () =>
      basePose(0.5, 0.8, {
        2: { x: 0.42, y: 0.55 },
        3: { x: 0.42, y: 0.42 },
        4: { x: 0.42, y: 0.25 },
      });

    const pointing = (wx: number) =>
      basePose(wx, 0.8, {
        4: { x: wx + 0.05, y: 0.55 },
        8: { x: wx - 0.12, y: 0.15 },
      });

    // 1. Fist fires at t=1000 -> starts 700ms cooldown (until t=1700)
    send(basePose(0.5, 0.8), 1000);
    expect(onPlayPause).toHaveBeenCalledTimes(1);

    // 2. Thumb up at t=1300 is blocked by cooldown
    send(thumbUp(), 1300);
    expect(onRedo).not.toHaveBeenCalled();

    // 3. Return to neutral (2 frames to clear debounce), then thumb up at t=1750 (after cooldown) -> fires!
    send(pointing(0.5), 1600);
    send(pointing(0.5), 1650);
    send(thumbUp(), 1750);
    expect(onRedo).toHaveBeenCalledTimes(1);

    // 4. Fade In after cooldown (t=2500): small movement (< 0.06) does NOT trigger
    send(pointing(0.5), 2500);
    send(pointing(0.475), 2550); // delta = 0.025 < 0.06
    expect(onFadeIn).not.toHaveBeenCalled();

    // Continuing right reaches cumulative >= 0.06 -> triggers ONCE and starts cooldown
    send(pointing(0.43), 2600); // cumulative = 0.07 >= 0.06
    expect(onFadeIn).toHaveBeenCalledTimes(1);

    // Immediate further movement during cooldown does NOT re-trigger
    send(pointing(0.32), 2650);
    expect(onFadeIn).toHaveBeenCalledTimes(1);
  });

  it('guard keeps continuous sessions fluid, upgrades volume to selection, and applies post-release cooldown', () => {
    const analyzer = new MotionAnalyzer({
      poseActivateFrames: 1,
      undoActivateFrames: 1,
    });
    const engine = new HandControlEngine({}, { analyzer });

    const onVolumeChange = vi.fn();
    const onSelectionChange = vi.fn();
    const onDualPinchStart = vi.fn();
    const onDualPinchEnd = vi.fn();
    const onPlayPause = vi.fn();

    engine.bindActions({
      onVolumeChange,
      onSelectionChange,
      onDualPinchStart,
      onDualPinchEnd,
      onPlayPause,
      // defaults: sessionReleaseCooldownMs = 450
    });

    const basePose = (wx: number, wy: number, overrides: Partial<Record<number, { x: number; y: number }>> = {}) => {
      const p = Array.from({ length: 21 }, () => ({ x: wx, y: wy - 0.3 }));
      p[0] = { x: wx, y: wy };
      p[2] = { x: wx - 0.08, y: wy - 0.15 };
      p[3] = { x: wx - 0.05, y: wy - 0.22 };
      p[4] = { x: wx - 0.02, y: wy - 0.28 };
      p[5] = { x: wx - 0.1, y: wy - 0.3 };
      p[6] = { x: wx - 0.1, y: wy - 0.42 };
      p[8] = { x: wx - 0.1, y: wy - 0.36 };
      p[9] = { x: wx, y: wy - 0.3 };
      p[10] = { x: wx, y: wy - 0.44 };
      p[12] = { x: wx, y: wy - 0.37 };
      p[14] = { x: wx + 0.06, y: wy - 0.43 };
      p[16] = { x: wx + 0.06, y: wy - 0.36 };
      p[17] = { x: wx + 0.1, y: wy - 0.3 };
      p[18] = { x: wx + 0.12, y: wy - 0.4 };
      p[20] = { x: wx + 0.12, y: wy - 0.34 };
      for (const [k, v] of Object.entries(overrides)) {
        if (v) p[Number(k)] = v;
      }
      return p;
    };

    const pinchHand = (wx: number, wy: number) =>
      basePose(wx, wy, {
        4: { x: wx - 0.05, y: wy - 0.3 },
        8: { x: wx - 0.04, y: wy - 0.3 },
        12: { x: wx, y: wy - 0.65 },
      });

    const sendHands = (hands: Array<{ lm: { x: number; y: number }[]; side: 'Left' | 'Right' }>, t: number) =>
      analyzer.processResult(
        {
          landmarks: hands.map((h) => h.lm),
          worldLandmarks: [],
          handedness: hands.map((h) => [
            { categoryName: h.side, score: 0.99, index: 0, displayName: h.side },
          ]),
          handednesses: [],
        } as unknown as HandLandmarkerResult,
        t
      );

    // 1. Start 1-hand pinch + move up across multiple consecutive frames -> fluid (0 cooldown)
    sendHands([{ lm: pinchHand(0.5, 0.8), side: 'Right' }], 1000);
    sendHands([{ lm: pinchHand(0.5, 0.72), side: 'Right' }], 1040);
    sendHands([{ lm: pinchHand(0.5, 0.64), side: 'Right' }], 1080);
    expect(onVolumeChange).toHaveBeenCalledTimes(2);

    // 2. While volume session is locked, another hand making a fist is blocked
    sendHands(
      [
        { lm: pinchHand(0.5, 0.6), side: 'Right' },
        { lm: basePose(0.25, 0.8), side: 'Left' },
      ],
      1120
    );
    expect(onPlayPause).not.toHaveBeenCalled();

    // 3. Second hand pinches -> seamlessly upgrades volume session to selection session
    sendHands(
      [
        { lm: pinchHand(0.55, 0.6), side: 'Right' },
        { lm: pinchHand(0.45, 0.6), side: 'Left' },
      ],
      1160
    );
    expect(onDualPinchStart).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenCalledTimes(1);

    // 4. Spreading hands stays fluid every frame
    sendHands(
      [
        { lm: pinchHand(0.65, 0.6), side: 'Right' },
        { lm: pinchHand(0.35, 0.6), side: 'Left' },
      ],
      1200
    );
    expect(onSelectionChange).toHaveBeenCalledTimes(2);

    // 5. Release hands -> ends selection and applies 450ms post-release cooldown (until t=1700)
    sendHands([], 1250);
    expect(onDualPinchEnd).toHaveBeenCalledTimes(1);

    // Fist during post-release cooldown (t=1500) is blocked
    sendHands([{ lm: basePose(0.5, 0.8), side: 'Right' }], 1500);
    expect(onPlayPause).not.toHaveBeenCalled();

    // Clear and try fist after cooldown (t=1750) -> succeeds!
    sendHands([], 1650);
    sendHands([{ lm: basePose(0.5, 0.8), side: 'Right' }], 1750);
    expect(onPlayPause).toHaveBeenCalledTimes(1);
  });

  it('guard uses 250ms grace window so Revert All never triggers a false Undo first', () => {
    const analyzer = new MotionAnalyzer({
      poseActivateFrames: 1,
      undoActivateFrames: 1,
    });
    const engine = new HandControlEngine({}, { analyzer });

    const onUndo = vi.fn();
    const onRevertAll = vi.fn();

    engine.bindActions({
      onUndo,
      onRevertAll,
      // defaults: undoGraceMs = 250, discreteCooldownMs = 700, revertAllCooldownMs = 1200
    });

    const thumbDownHand = (wx: number) => {
      const wy = 0.8;
      const p = Array.from({ length: 21 }, () => ({ x: wx, y: wy - 0.3 }));
      p[0] = { x: wx, y: wy };
      p[2] = { x: wx - 0.05, y: 0.55 };
      p[3] = { x: wx - 0.05, y: 0.68 };
      p[4] = { x: wx - 0.05, y: 0.85 };
      p[5] = { x: wx - 0.1, y: wy - 0.3 };
      p[6] = { x: wx - 0.1, y: wy - 0.42 };
      p[8] = { x: wx - 0.1, y: wy - 0.36 };
      p[9] = { x: wx, y: wy - 0.3 };
      p[10] = { x: wx, y: wy - 0.44 };
      p[12] = { x: wx, y: wy - 0.37 };
      p[14] = { x: wx + 0.06, y: wy - 0.43 };
      p[16] = { x: wx + 0.06, y: wy - 0.36 };
      p[17] = { x: wx + 0.1, y: wy - 0.3 };
      p[18] = { x: wx + 0.12, y: wy - 0.4 };
      p[20] = { x: wx + 0.12, y: wy - 0.34 };
      return p;
    };

    const sendHands = (hands: Array<{ lm: { x: number; y: number }[]; side: 'Left' | 'Right' }>, t: number) =>
      analyzer.processResult(
        {
          landmarks: hands.map((h) => h.lm),
          worldLandmarks: [],
          handedness: hands.map((h) => [
            { categoryName: h.side, score: 0.99, index: 0, displayName: h.side },
          ]),
          handednesses: [],
        } as unknown as HandLandmarkerResult,
        t
      );

    // Case A: Single hand thumb-down held past 250ms grace window -> fires onUndo
    sendHands([{ lm: thumbDownHand(0.5), side: 'Right' }], 1000);
    expect(onUndo).not.toHaveBeenCalled();

    sendHands([{ lm: thumbDownHand(0.5), side: 'Right' }], 1200);
    expect(onUndo).not.toHaveBeenCalled();

    sendHands([{ lm: thumbDownHand(0.5), side: 'Right' }], 1260);
    expect(onUndo).toHaveBeenCalledTimes(1);

    // Release and wait past cooldown
    sendHands([], 1400);

    // Case B: 1st hand thumb-down at t=3000, 2nd hand joins at t=3100 (within 250ms)
    // -> cancels pending Undo, enters Revert All hold, triggers onRevertAll at t=4100 with NO extra onUndo!
    sendHands([{ lm: thumbDownHand(0.75), side: 'Right' }], 3000);
    expect(onUndo).toHaveBeenCalledTimes(1);

    sendHands(
      [
        { lm: thumbDownHand(0.25), side: 'Left' },
        { lm: thumbDownHand(0.75), side: 'Right' },
      ],
      3100
    );
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRevertAll).not.toHaveBeenCalled();

    // Even after 250ms from 3000 (t=3400), onUndo must NOT fire
    sendHands(
      [
        { lm: thumbDownHand(0.25), side: 'Left' },
        { lm: thumbDownHand(0.75), side: 'Right' },
      ],
      3400
    );
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRevertAll).not.toHaveBeenCalled();

    // At t=4100 (1000ms held since 3100), Revert All fires with ZERO false Undo!
    sendHands(
      [
        { lm: thumbDownHand(0.25), side: 'Left' },
        { lm: thumbDownHand(0.75), side: 'Right' },
      ],
      4100
    );
    expect(onRevertAll).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});
