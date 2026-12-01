/**
 * Wrapper configurable autour de MediaPipe HandLandmarker.
 */
import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerOptions,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type { HandTrackerOptions } from './types.js';

/** Version verrouillée correspondant à @mediapipe/tasks-vision@1.2.3 dans package.json */
export const WASM_CDN_PATH =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';

export const MODEL_ASSET_PATH =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const DEFAULT_TRACKER_OPTIONS: Required<HandTrackerOptions> = {
  wasmPath: WASM_CDN_PATH,
  modelAssetPath: MODEL_ASSET_PATH,
  numHands: 2,
  minHandDetectionConfidence: 0.45,
  minHandPresenceConfidence: 0.45,
  minTrackingConfidence: 0.45,
  delegate: 'GPU',
};

export class HandTracker {
  private readonly options: Required<HandTrackerOptions>;
  private handLandmarker: HandLandmarker | null = null;
  private isInitialized = false;
  private initPromise: Promise<void> | null = null;
  private lastTimestamp = -1;

  public static readonly HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;

  constructor(options: HandTrackerOptions = {}) {
    this.options = { ...DEFAULT_TRACKER_OPTIONS, ...options };
  }

  private buildLandmarkerOptions(delegate: 'GPU' | 'CPU'): HandLandmarkerOptions {
    return {
      baseOptions: {
        modelAssetPath: this.options.modelAssetPath,
        delegate,
      },
      runningMode: 'VIDEO',
      numHands: this.options.numHands,
      minHandDetectionConfidence: this.options.minHandDetectionConfidence,
      minHandPresenceConfidence: this.options.minHandPresenceConfidence,
      minTrackingConfidence: this.options.minTrackingConfidence,
    };
  }

  /**
   * Initialise le FilesetResolver et l'instance HandLandmarker de manière idempotente.
   * Tente le délégué configuré (GPU par défaut), avec repli automatique sur CPU.
   */
  async init(): Promise<void> {
    if (this.isReady()) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        const wasmFileset = await FilesetResolver.forVisionTasks(this.options.wasmPath);

        if (this.options.delegate === 'GPU') {
          try {
            this.handLandmarker = await HandLandmarker.createFromOptions(
              wasmFileset,
              this.buildLandmarkerOptions('GPU')
            );
          } catch (gpuError) {
            console.warn(
              '[HandTracker] Le délégué GPU n’a pas pu être initialisé, tentative avec CPU...',
              gpuError
            );
            this.handLandmarker = await HandLandmarker.createFromOptions(
              wasmFileset,
              this.buildLandmarkerOptions('CPU')
            );
          }
        } else {
          this.handLandmarker = await HandLandmarker.createFromOptions(
            wasmFileset,
            this.buildLandmarkerOptions('CPU')
          );
        }

        this.isInitialized = true;
      } catch (error) {
        console.error('[HandTracker] Échec de l’initialisation de HandLandmarker:', error);
        throw error;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  /**
   * Exécute la détection des points clés sur une frame vidéo.
   * Garantit un timestamp entier en millisecondes strictement croissant.
   */
  detect(video: HTMLVideoElement, timestamp: number): HandLandmarkerResult | null {
    if (!this.handLandmarker || !this.isInitialized) {
      return null;
    }

    // MediaPipe exige un timestamp en ms strictement croissant en mode VIDEO
    const floored = Number.isFinite(timestamp) ? Math.floor(timestamp) : this.lastTimestamp + 1;
    const safeTimestamp = floored <= this.lastTimestamp ? this.lastTimestamp + 1 : floored;
    this.lastTimestamp = safeTimestamp;

    try {
      return this.handLandmarker.detectForVideo(video, safeTimestamp);
    } catch (error) {
      console.error('[HandTracker] Erreur lors de la détection vidéo:', error);
      return null;
    }
  }

  /**
   * Indique si le tracker est prêt.
   */
  isReady(): boolean {
    return this.isInitialized && this.handLandmarker !== null;
  }

  /**
   * Libère proprement les ressources WASM/WebGL du HandLandmarker.
   */
  close(): void {
    if (this.handLandmarker) {
      this.handLandmarker.close();
      this.handLandmarker = null;
    }
    this.isInitialized = false;
    this.lastTimestamp = -1;
  }
}
