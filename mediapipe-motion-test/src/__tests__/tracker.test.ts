import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HandTracker, WASM_CDN_PATH, MODEL_ASSET_PATH } from '../tracker.js';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

type WasmFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

function createMockLandmarker(returnValue: ReturnType<HandLandmarker['detectForVideo']> | null = null) {
  const detectForVideo = vi.fn().mockReturnValue(returnValue);
  const close = vi.fn();
  const instance = { detectForVideo, close } as unknown as HandLandmarker;
  return { instance, detectForVideo, close };
}

describe('HandTracker', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('pins WASM_CDN_PATH to an explicit version (not @latest)', () => {
    expect(WASM_CDN_PATH).not.toContain('@latest');
    expect(WASM_CDN_PATH).toContain('@1.2.3');
  });

  it('exposes static HAND_CONNECTIONS', () => {
    expect(HandTracker.HAND_CONNECTIONS).toBeDefined();
    expect(Array.isArray(HandTracker.HAND_CONNECTIONS)).toBe(true);
    expect(HandTracker.HAND_CONNECTIONS.length).toBeGreaterThan(0);
  });

  it('returns null and isReady false before init', () => {
    const tracker = new HandTracker();
    expect(tracker.isReady()).toBe(false);

    const video = document.createElement('video');
    expect(tracker.detect(video, 1000)).toBeNull();
  });

  it('initializes with GPU delegate, forwards detection, and supports custom options', async () => {
    const customWasm = '/assets/mediapipe/wasm';
    const tracker = new HandTracker({ wasmPath: customWasm, numHands: 1 });
    const mockResult = {
      landmarks: [],
      worldLandmarks: [],
      handedness: [],
      handednesses: [],
    };
    const { instance, detectForVideo, close } = createMockLandmarker(mockResult);

    vi.spyOn(FilesetResolver, 'forVisionTasks').mockResolvedValue({} as WasmFileset);
    vi.spyOn(HandLandmarker, 'createFromOptions').mockResolvedValue(instance);

    await tracker.init();

    expect(FilesetResolver.forVisionTasks).toHaveBeenCalledWith(customWasm);
    expect(HandLandmarker.createFromOptions).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        baseOptions: {
          modelAssetPath: MODEL_ASSET_PATH,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      })
    );
    expect(tracker.isReady()).toBe(true);

    const video = document.createElement('video');
    const result = tracker.detect(video, 1234.7);

    expect(detectForVideo).toHaveBeenCalledWith(video, 1234);
    expect(result).toEqual(mockResult);

    tracker.close();
    expect(close).toHaveBeenCalledTimes(1);
    expect(tracker.isReady()).toBe(false);
  });

  it('makes init() idempotent so repeated or concurrent calls do not leak WebGL contexts', async () => {
    const tracker = new HandTracker();
    const { instance } = createMockLandmarker(null);

    const resolverSpy = vi
      .spyOn(FilesetResolver, 'forVisionTasks')
      .mockResolvedValue({} as WasmFileset);
    const createSpy = vi
      .spyOn(HandLandmarker, 'createFromOptions')
      .mockResolvedValue(instance);

    await Promise.all([tracker.init(), tracker.init()]);
    await tracker.init();

    expect(resolverSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to CPU delegate when GPU delegate fails', async () => {
    const tracker = new HandTracker();
    const { instance } = createMockLandmarker(null);

    vi.spyOn(FilesetResolver, 'forVisionTasks').mockResolvedValue({} as WasmFileset);
    vi.spyOn(HandLandmarker, 'createFromOptions')
      .mockRejectedValueOnce(new Error('WebGL not supported'))
      .mockResolvedValueOnce(instance);

    await tracker.init();

    expect(HandLandmarker.createFromOptions).toHaveBeenCalledTimes(2);
    expect(HandLandmarker.createFromOptions).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        baseOptions: {
          modelAssetPath: MODEL_ASSET_PATH,
          delegate: 'CPU',
        },
      })
    );
    expect(tracker.isReady()).toBe(true);
  });

  it('enforces strictly increasing integer ms timestamps (+1ms) on duplicate or sub-ms timestamps', async () => {
    const tracker = new HandTracker();
    const { instance, detectForVideo } = createMockLandmarker(null);

    vi.spyOn(FilesetResolver, 'forVisionTasks').mockResolvedValue({} as WasmFileset);
    vi.spyOn(HandLandmarker, 'createFromOptions').mockResolvedValue(instance);

    await tracker.init();

    const video = document.createElement('video');
    tracker.detect(video, 1000.2);
    tracker.detect(video, 1000.8); // Same integer ms -> must bump to 1001
    tracker.detect(video, 999); // Regressing timestamp -> must bump to 1002

    expect(detectForVideo.mock.calls[0][1]).toBe(1000);
    expect(detectForVideo.mock.calls[1][1]).toBe(1001);
    expect(detectForVideo.mock.calls[2][1]).toBe(1002);
  });
});
