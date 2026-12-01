/**
 * Moteur headless de contrôle gestuel MediaPipe.
 * Aucune dépendance au DOM applicatif (ni document.getElementById, ni window.dispatchEvent).
 * Prêt à être encapsulé directement dans un service Angular (RxJS + ngOnDestroy -> dispose()).
 */
import { setupCamera, stopCamera } from './camera.js';
import { HandTracker } from './tracker.js';
import { MotionAnalyzer } from './motionAnalyzer.js';
import type {
  DualPinchEventListener,
  EngineStatus,
  FrameData,
  FrameListener,
  GestureActionBindings,
  GestureEvent,
  GestureEventListener,
  HandControlEngineOptions,
  HandIndexListener,
  MotionEventListener,
  StatusListener,
} from './types.js';

export interface HandControlEngineDeps {
  tracker?: HandTracker;
  analyzer?: MotionAnalyzer;
  setupCameraFn?: typeof setupCamera;
  stopCameraFn?: typeof stopCamera;
}

export class HandControlEngine {
  public readonly tracker: HandTracker;
  public readonly analyzer: MotionAnalyzer;

  private readonly options: HandControlEngineOptions;
  private readonly setupCameraFn: typeof setupCamera;
  private readonly stopCameraFn: typeof stopCamera;

  private videoElement: HTMLVideoElement | null = null;
  private rafId: number | null = null;
  private lastVideoTime = -1;
  private lastVideoWidth = 0;
  private lastVideoHeight = 0;
  private running = false;
  private currentStatus: EngineStatus = 'idle';

  private frameListeners: FrameListener[] = [];
  private statusListeners: StatusListener[] = [];

  constructor(options: HandControlEngineOptions = {}, deps: HandControlEngineDeps = {}) {
    this.options = options;
    this.tracker = deps.tracker ?? new HandTracker(options.tracker);
    this.analyzer = deps.analyzer ?? new MotionAnalyzer(options.analyzer);
    this.setupCameraFn = deps.setupCameraFn ?? setupCamera;
    this.stopCameraFn = deps.stopCameraFn ?? stopCamera;
  }

  public get status(): EngineStatus {
    return this.currentStatus;
  }

  public get isRunning(): boolean {
    return this.running;
  }

  /**
   * Relie en un seul appel tous les gestes de main aux commandes de l'éditeur audio
   * avec verrou de session continue, cooldown global anti-parasites et fenêtre de grâce
   * de 250 ms entre Undo (1 main 👎) et Revert All (2 mains 👎👎).
   * Retourne une fonction `unbind()` à appeler lors du nettoyage (ex. Angular `ngOnDestroy`).
   */
  public bindActions(bindings: GestureActionBindings): () => void {
    const unsubscribers: Array<() => void> = [];
    const VOLUME_DB_PER_SCREEN = 30;

    const discreteCooldownMs = bindings.guard?.discreteCooldownMs ?? 700;
    const revertAllCooldownMs = bindings.guard?.revertAllCooldownMs ?? 1200;
    const sessionReleaseCooldownMs = bindings.guard?.sessionReleaseCooldownMs ?? 450;
    const undoGraceMs = bindings.guard?.undoGraceMs ?? 250;
    const fadeMinDelta = bindings.guard?.fadeMinDelta ?? 0.06;

    type LockedSession = 'selection' | 'volume' | 'scrub' | 'rock' | 'revert-all' | null;
    let lockedSession: LockedSession = null;
    let cooldownUntil = -Infinity;

    const activeRockHands = new Set<number>();
    let activeVolumeHand: number | null = null;
    let activeScrubHand: number | null = null;
    const fadeAccumByHand: [number, number] = [0, 0];
    let pendingUndo: GestureEvent | null = null;

    const canStartNewAction = (timestamp: number): boolean =>
      lockedSession === null && timestamp >= cooldownUntil;

    const enterCooldown = (timestamp: number, durationMs: number): void => {
      if (durationMs > 0) {
        cooldownUntil = Math.max(cooldownUntil, timestamp + durationMs);
      }
    };

    const flushPendingUndoIfReady = (timestamp: number): void => {
      if (!pendingUndo) return;
      if (
        lockedSession !== null ||
        this.analyzer.dualThumbDownProgress > 0 ||
        this.analyzer.isDualThumbDownActive
      ) {
        pendingUndo = null;
        return;
      }
      if (timestamp - pendingUndo.timestamp >= undoGraceMs) {
        const undoEvent = pendingUndo;
        pendingUndo = null;
        bindings.onUndo?.(undoEvent);
        enterCooldown(timestamp, discreteCooldownMs);
      }
    };

    // 1. Gestes discrets & transitions de session
    unsubscribers.push(
      this.onGesture((event) => {
        const t = event.timestamp;

        if (event.gesture === 'rock-horns') {
          if (event.phase === 'start') {
            if (lockedSession === 'rock' || canStartNewAction(t)) {
              pendingUndo = null;
              lockedSession = 'rock';
              activeRockHands.add(event.handIndex);
              bindings.onRockHornsStart?.(event);
            }
          } else {
            if (activeRockHands.delete(event.handIndex)) {
              bindings.onRockHornsEnd?.(event);
              if (activeRockHands.size === 0 && lockedSession === 'rock') {
                lockedSession = null;
                enterCooldown(t, sessionReleaseCooldownMs);
              }
            }
          }
          return;
        }

        if (event.gesture === 'pinch') {
          if (event.phase === 'start') {
            bindings.onPinchStart?.(event);
          } else {
            bindings.onPinchEnd?.(event);
            if (lockedSession === 'volume' && activeVolumeHand === event.handIndex) {
              lockedSession = null;
              activeVolumeHand = null;
              enterCooldown(t, sessionReleaseCooldownMs);
            }
          }
          return;
        }

        if (event.gesture === 'two-fingers' && event.phase === 'end') {
          if (lockedSession === 'scrub' && activeScrubHand === event.handIndex) {
            lockedSession = null;
            activeScrubHand = null;
            enterCooldown(t, sessionReleaseCooldownMs);
          }
          return;
        }

        if (event.gesture === 'point' && event.phase === 'end') {
          if (event.handIndex === 0 || event.handIndex === 1) {
            fadeAccumByHand[event.handIndex] = 0;
          }
          return;
        }

        if (event.gesture === 'dual-thumb-down') {
          if (event.phase === 'start') {
            pendingUndo = null;
            lockedSession = 'revert-all';
            bindings.onRevertAll?.(event);
            enterCooldown(t, revertAllCooldownMs);
          } else if (lockedSession === 'revert-all') {
            lockedSession = null;
            enterCooldown(t, sessionReleaseCooldownMs);
          }
          return;
        }

        if (event.gesture === 'thumb-down') {
          if (event.phase === 'start') {
            // Si une 2e main fait 👎 pendant la fenêtre de grâce -> annuler le simple Undo et passer en Revert All
            if (pendingUndo && pendingUndo.handIndex !== event.handIndex) {
              pendingUndo = null;
              lockedSession = 'revert-all';
              return;
            }
            if (this.analyzer.dualThumbDownProgress > 0 || this.analyzer.isDualThumbDownActive) {
              pendingUndo = null;
              lockedSession = 'revert-all';
              return;
            }
            if (!canStartNewAction(t)) return;

            if (undoGraceMs <= 0) {
              bindings.onUndo?.(event);
              enterCooldown(t, discreteCooldownMs);
            } else {
              pendingUndo = event;
            }
          } else if (pendingUndo && pendingUndo.handIndex === event.handIndex) {
            // Relâche rapide d'une seule main sans que la 2e ait rejoint -> Undo confirmé
            const undoEvent = pendingUndo;
            pendingUndo = null;
            if (
              lockedSession === null &&
              this.analyzer.dualThumbDownProgress === 0 &&
              !this.analyzer.isDualThumbDownActive
            ) {
              bindings.onUndo?.(undoEvent);
              enterCooldown(t, discreteCooldownMs);
            }
          }
          return;
        }

        if (event.gesture === 'fist' && event.phase === 'start') {
          if (!canStartNewAction(t)) return;
          pendingUndo = null;
          bindings.onPlayPause?.(event);
          enterCooldown(t, discreteCooldownMs);
          return;
        }

        if (event.gesture === 'thumb-up' && event.phase === 'start') {
          if (!canStartNewAction(t)) return;
          pendingUndo = null;
          bindings.onRedo?.(event);
          enterCooldown(t, discreteCooldownMs);
        }
      })
    );

    // 2. Mouvements continus (Volume, Scrubbing, Fade In/Out, flush fenêtre de grâce Undo)
    unsubscribers.push(
      this.onMotion((event) => {
        const t = event.timestamp;
        flushPendingUndoIfReady(t);

        if (bindings.onPinchChange) {
          bindings.onPinchChange(event);
        }

        // Si le maintien 2 pouces bas est en cours, verrouiller les actions mono-main
        if (this.analyzer.dualThumbDownProgress > 0) {
          pendingUndo = null;
          if (lockedSession === null) {
            lockedSession = 'revert-all';
          }
          return;
        } else if (lockedSession === 'revert-all' && !this.analyzer.isDualThumbDownActive) {
          lockedSession = null;
          enterCooldown(t, sessionReleaseCooldownMs);
        }

        // Inhiber les commandes directionnelles mono-main pendant un double pinch
        if (event.isDualPinchActive) return;

        // Volume (+/- dB) : session continue fluide sur pinch + vertical
        if (
          bindings.onVolumeChange &&
          event.activePose === 'pinch' &&
          (event.direction === 'HAUT' || event.direction === 'BAS')
        ) {
          const isSameSession = lockedSession === 'volume' && activeVolumeHand === event.handIndex;
          if (isSameSession || canStartNewAction(t)) {
            pendingUndo = null;
            lockedSession = 'volume';
            activeVolumeHand = event.handIndex;
            bindings.onVolumeChange({
              deltaDb: -event.deltaY * VOLUME_DB_PER_SCREEN,
              handIndex: event.handIndex,
              handedness: event.handedness,
              timestamp: t,
            });
          }
          return;
        }

        // Scrubbing (✌️ + ←/→) : session continue fluide
        if (
          bindings.onScrub &&
          event.activePose === 'two-fingers' &&
          (event.direction === 'DROITE' || event.direction === 'GAUCHE')
        ) {
          const isSameSession = lockedSession === 'scrub' && activeScrubHand === event.handIndex;
          if (isSameSession || canStartNewAction(t)) {
            pendingUndo = null;
            lockedSession = 'scrub';
            activeScrubHand = event.handIndex;
            bindings.onScrub({
              delta: event.deltaX,
              direction: event.direction,
              velocity: event.velocity,
              handIndex: event.handIndex,
              handedness: event.handedness,
              timestamp: t,
            });
          }
          return;
        }

        // Fade In / Fade Out (☝️ + →/←) : action ponctuelle avec seuil d'amplitude + cooldown
        if (
          (bindings.onFadeIn || bindings.onFadeOut) &&
          event.activePose === 'point' &&
          (event.direction === 'DROITE' || event.direction === 'GAUCHE')
        ) {
          if (!canStartNewAction(t)) {
            if (event.handIndex === 0 || event.handIndex === 1) {
              fadeAccumByHand[event.handIndex] = 0;
            }
            return;
          }
          if (event.handIndex === 0 || event.handIndex === 1) {
            // Réinitialiser si changement de direction
            if (
              (fadeAccumByHand[event.handIndex] > 0 && event.deltaX < 0) ||
              (fadeAccumByHand[event.handIndex] < 0 && event.deltaX > 0)
            ) {
              fadeAccumByHand[event.handIndex] = 0;
            }
            fadeAccumByHand[event.handIndex] += event.deltaX;
            const accum = fadeAccumByHand[event.handIndex];
            if (Math.abs(accum) >= fadeMinDelta) {
              fadeAccumByHand[event.handIndex] = 0;
              pendingUndo = null;
              if (accum > 0) {
                bindings.onFadeIn?.({
                  delta: Math.abs(accum),
                  handIndex: event.handIndex,
                  handedness: event.handedness,
                  timestamp: t,
                });
              } else {
                bindings.onFadeOut?.({
                  delta: Math.abs(accum),
                  handIndex: event.handIndex,
                  handedness: event.handedness,
                  timestamp: t,
                });
              }
              enterCooldown(t, discreteCooldownMs);
            }
          }
          return;
        }

        if (bindings.onMove && event.direction !== 'IMMOBILE' && lockedSession === null) {
          bindings.onMove(event);
        }
      })
    );

    // 3. Sélection / Désélection bimane (session continue fluide, peut upgrader depuis 'volume')
    if (
      bindings.onSelectionChange ||
      bindings.onSelectionClear ||
      bindings.onDualPinchStart ||
      bindings.onDualPinchWheel ||
      bindings.onDualPinchEnd
    ) {
      unsubscribers.push(
        this.onDualPinch((event) => {
          const t = event.timestamp;
          if (event.phase === 'start') {
            const canUpgradeFromVolume = lockedSession === 'volume';
            if (canUpgradeFromVolume || canStartNewAction(t)) {
              pendingUndo = null;
              activeVolumeHand = null;
              lockedSession = 'selection';
              bindings.onDualPinchStart?.(event);
              if (event.selectionBounds && bindings.onSelectionChange) {
                bindings.onSelectionChange({
                  left: event.selectionBounds[0],
                  right: event.selectionBounds[1],
                  wheelDelta: event.wheelDelta,
                  scale: event.scale,
                  isJoined: event.isJoined,
                  timestamp: t,
                });
              }
            }
          } else if (event.phase === 'end') {
            if (lockedSession === 'selection') {
              if (event.endedJoined) {
                bindings.onSelectionClear?.(event);
              }
              bindings.onDualPinchEnd?.(event);
              lockedSession = null;
              enterCooldown(t, sessionReleaseCooldownMs);
            }
          } else if (lockedSession === 'selection') {
            if (event.wheelDelta !== 0) {
              bindings.onDualPinchWheel?.(event);
            }
            if (event.selectionBounds && bindings.onSelectionChange) {
              bindings.onSelectionChange({
                left: event.selectionBounds[0],
                right: event.selectionBounds[1],
                wheelDelta: event.wheelDelta,
                scale: event.scale,
                isJoined: event.isJoined,
                timestamp: t,
              });
            }
          }
        })
      );
    }

    // 4. Progression du maintien Revert All + vérification fenêtre Undo à chaque frame
    let lastReportedProgress = 0;
    unsubscribers.push(
      this.onFrame(({ dualThumbDownProgress, timestamp }) => {
        flushPendingUndoIfReady(timestamp);
        if (bindings.onRevertAllProgress && dualThumbDownProgress !== lastReportedProgress) {
          lastReportedProgress = dualThumbDownProgress;
          bindings.onRevertAllProgress(dualThumbDownProgress);
        }
      })
    );

    return () => {
      pendingUndo = null;
      lockedSession = null;
      activeRockHands.clear();
      for (const unsub of unsubscribers) {
        unsub();
      }
    };
  }

  public onMotion(listener: MotionEventListener): () => void {
    return this.analyzer.onMotion(listener);
  }

  public onGesture(listener: GestureEventListener): () => void {
    return this.analyzer.onGesture(listener);
  }

  public onDualPinch(listener: DualPinchEventListener): () => void {
    return this.analyzer.onDualPinch(listener);
  }

  public onHandDetected(listener: HandIndexListener): () => void {
    return this.analyzer.onHandDetected(listener);
  }

  public onHandLost(listener: HandIndexListener): () => void {
    return this.analyzer.onHandLost(listener);
  }

  public onFrame(listener: FrameListener): () => void {
    this.frameListeners.push(listener);
    return () => {
      this.frameListeners = this.frameListeners.filter((l) => l !== listener);
    };
  }

  public onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.push(listener);
    return () => {
      this.statusListeners = this.statusListeners.filter((l) => l !== listener);
    };
  }

  /**
   * Initialise la caméra, le tracker MediaPipe et démarre la boucle d'analyse.
   */
  public async start(videoElement: HTMLVideoElement): Promise<void> {
    if (this.running) {
      return;
    }

    this.videoElement = videoElement;
    this.setStatus('initializing');

    try {
      await this.setupCameraFn(videoElement, this.options.camera);
    } catch (camError) {
      const msg = camError instanceof Error ? camError.message : String(camError);
      this.setStatus('error', `Caméra : ${msg}`);
      this.videoElement = null;
      throw camError;
    }

    this.syncAspectRatio(videoElement);

    try {
      await this.tracker.init();
    } catch (trackerError) {
      const msg = trackerError instanceof Error ? trackerError.message : String(trackerError);
      // Nettoyer la caméra si l'initialisation MediaPipe échoue
      this.stopCameraFn(videoElement);
      this.videoElement = null;
      this.setStatus('error', `MediaPipe : ${msg}`);
      throw trackerError;
    }

    this.running = true;
    this.lastVideoTime = -1;
    this.setStatus('ready');
    this.scheduleNextFrame();
  }

  /**
   * Arrête la boucle d'analyse et libère la webcam, tout en conservant le tracker initialisé.
   */
  public stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.analyzer.reset();

    if (this.videoElement) {
      this.stopCameraFn(this.videoElement);
      this.videoElement = null;
    }

    this.lastVideoTime = -1;
    this.lastVideoWidth = 0;
    this.lastVideoHeight = 0;

    if (this.currentStatus !== 'idle') {
      this.setStatus('idle');
    }
  }

  /**
   * Libère définitivement toutes les ressources (caméra, boucle RAF, contexte WebGL/WASM MediaPipe).
   */
  public dispose(): void {
    this.stop();
    this.tracker.close();
    this.frameListeners = [];
    this.statusListeners = [];
  }

  /**
   * Traite une frame vidéo si la vidéo a avancé.
   * Ignore proprement les frames où MediaPipe renvoie null (erreur transitoire).
   */
  public processVideoFrame(timestamp: number = performance.now()): void {
    const video = this.videoElement;
    if (!video || !this.running) return;
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    this.syncAspectRatio(video);

    if (video.currentTime === this.lastVideoTime) {
      return;
    }
    this.lastVideoTime = video.currentTime;

    const result = this.tracker.detect(video, timestamp);
    if (!result) {
      // Erreur transitoire de détection : ne pas réinitialiser les slots ni couper les gestes en cours
      return;
    }

    const hasHands = Boolean(result.landmarks && result.landmarks.length > 0);
    this.setStatus(hasHands ? 'active' : 'ready');

    const events = this.analyzer.processResult(result, timestamp);
    const frame: FrameData = {
      result,
      events,
      dualPinch: this.analyzer.currentDualPinchEvent,
      dualThumbDownProgress: this.analyzer.dualThumbDownProgress,
      timestamp,
    };

    for (const listener of this.frameListeners) {
      try {
        listener(frame);
      } catch (err) {
        console.error('[HandControlEngine] Erreur dans le listener onFrame:', err);
      }
    }
  }

  private syncAspectRatio(video: HTMLVideoElement): void {
    if (
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      (video.videoWidth !== this.lastVideoWidth || video.videoHeight !== this.lastVideoHeight)
    ) {
      this.lastVideoWidth = video.videoWidth;
      this.lastVideoHeight = video.videoHeight;
      this.analyzer.setAspectRatio(video.videoWidth / video.videoHeight);
    }
  }

  private scheduleNextFrame(): void {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(() => {
      if (!this.running) return;
      this.processVideoFrame(performance.now());
      this.scheduleNextFrame();
    });
  }

  private setStatus(status: EngineStatus, message?: string): void {
    if (status === this.currentStatus && message === undefined) return;
    this.currentStatus = status;
    for (const listener of this.statusListeners) {
      try {
        listener(status, message);
      } catch (err) {
        console.error('[HandControlEngine] Erreur dans le listener onStatusChange:', err);
      }
    }
  }
}
