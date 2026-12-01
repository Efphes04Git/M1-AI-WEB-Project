import { describe, it, expect, vi, afterEach } from 'vitest';
import { setupCamera, stopCamera } from '../camera.js';

function createFakeStream() {
  const track = { stop: vi.fn() } as unknown as MediaStreamTrack;
  const stream = new MediaStream();
  Object.defineProperty(stream, 'getTracks', {
    value: vi.fn(() => [track]),
    configurable: true,
  });
  return { stream, track };
}

describe('camera', () => {
  const originalMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: originalMediaDevices,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it('throws an error if mediaDevices is not supported', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const video = document.createElement('video');
    await expect(setupCamera(video)).rejects.toThrow(
      "L'API MediaDevices / getUserMedia n'est pas supportée"
    );
  });

  it('handles permission denied error explicitly', async () => {
    const error = new DOMException('Permission denied', 'NotAllowedError');
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockRejectedValue(error) },
      configurable: true,
      writable: true,
    });

    const video = document.createElement('video');
    await expect(setupCamera(video)).rejects.toThrow(
      'Permission refusée : Veuillez autoriser l’accès à votre caméra.'
    );
  });

  it('handles not found camera error explicitly', async () => {
    const error = new DOMException('No device', 'NotFoundError');
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockRejectedValue(error) },
      configurable: true,
      writable: true,
    });

    const video = document.createElement('video');
    await expect(setupCamera(video)).rejects.toThrow(
      'Aucune caméra détectée sur votre appareil.'
    );
  });

  it('configures video stream and dimensions when loaded and cleans up error listener', async () => {
    const { stream } = createFakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      configurable: true,
      writable: true,
    });

    const video = document.createElement('video');
    Object.defineProperty(video, 'videoWidth', { value: 1280 });
    Object.defineProperty(video, 'videoHeight', { value: 720 });
    video.play = vi.fn().mockResolvedValue(undefined);
    const removeSpy = vi.spyOn(video, 'removeEventListener');

    const promise = setupCamera(video, { idealWidth: 1280, idealHeight: 720 });
    await Promise.resolve();
    expect(video.srcObject).toBe(stream);

    video.dispatchEvent(new Event('loadeddata'));
    const result = await promise;

    expect(result).toBe(video);
    expect(video.width).toBe(1280);
    expect(video.height).toBe(720);
    expect(video.play).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalledWith('error', expect.any(Function));
  });

  it('stops acquired MediaStream tracks when video.play() fails', async () => {
    const { stream, track } = createFakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      configurable: true,
      writable: true,
    });

    const video = document.createElement('video');
    Object.defineProperty(video, 'videoWidth', { value: 640 });
    Object.defineProperty(video, 'videoHeight', { value: 480 });
    video.play = vi.fn().mockRejectedValue(new Error('Autoplay blocked'));

    const promise = setupCamera(video);
    await Promise.resolve();
    video.dispatchEvent(new Event('loadeddata'));

    await expect(promise).rejects.toThrow('Erreur lors de la lecture du flux vidéo');
    expect(track.stop).toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
  });

  it('stopCamera stops all tracks, pauses video, and clears srcObject', () => {
    const { stream, track } = createFakeStream();
    const video = document.createElement('video');
    video.srcObject = stream;
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {});

    stopCamera(video);

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
  });
});
