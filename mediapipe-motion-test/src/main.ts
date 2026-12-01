/**
 * Interface de démonstration et de validation webcam pour HandControlEngine.
 * Ce fichier ne contient que le rendu canvas, le HUD de debug et les logs console ;
 * toute la logique métier réutilisable est isolée dans HandControlEngine / MotionAnalyzer.
 */
import './style.css';
import { DrawingUtils, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { HandControlEngine } from './handControlEngine.js';
import { HandTracker } from './tracker.js';
import { MotionAnalyzer } from './motionAnalyzer.js';
import { MotionLogger } from './motionLogger.js';
import { RockShaderEffect } from './rockShaderEffect.js';
import { GestureEffectsOverlay } from './gestureEffectsOverlay.js';
import type {
  DualPinchEvent,
  EngineStatus,
  GestureEvent,
  HandPose,
  MotionEvent,
} from './types.js';

const SCROLL_LIMIT = 500;

const POSE_LABELS: Record<HandPose, string> = {
  none: '-',
  pinch: '🤏 PINCH (VOLUME)',
  point: '☝️ INDEX (FADE)',
  'two-fingers': '✌️ 2 DOIGTS (SCRUB)',
  'rock-horns': '🤘 ROCK',
  fist: '✊ POING (PLAY/PAUSE)',
  'thumb-down': '👎 POUCE BAS (UNDO)',
  'thumb-up': '👍 POUCE HAUT (REDO)',
};

interface DemoElements {
  video: HTMLVideoElement;
  videoContainer: HTMLDivElement | null;
  rockShaderCanvas: HTMLCanvasElement | null;
  canvas: HTMLCanvasElement;
  statusBanner: HTMLDivElement | null;
  statusText: HTMLSpanElement | null;
  errorContainer: HTMLDivElement | null;
  errorText: HTMLParagraphElement | null;
  hudCards: (HTMLDivElement | null)[];
  dualPinchHud: HTMLDivElement | null;
  dualPinchState: HTMLSpanElement | null;
  dualPinchValue: HTMLSpanElement | null;
  dualPinchThumb: HTMLDivElement | null;
  actionText: HTMLSpanElement | null;
}

function queryElements(): DemoElements | null {
  const video = document.getElementById('webcam') as HTMLVideoElement | null;
  const canvas = document.getElementById('output-canvas') as HTMLCanvasElement | null;
  if (!video || !canvas) return null;

  return {
    video,
    videoContainer: video.closest('.video-container') as HTMLDivElement | null,
    rockShaderCanvas: document.getElementById('rock-shader-canvas') as HTMLCanvasElement | null,
    canvas,
    statusBanner: document.getElementById('status-banner') as HTMLDivElement | null,
    statusText: document.getElementById('status-text') as HTMLSpanElement | null,
    errorContainer: document.getElementById('error-container') as HTMLDivElement | null,
    errorText: document.getElementById('error-text') as HTMLParagraphElement | null,
    hudCards: [
      document.getElementById('hud-hand-0') as HTMLDivElement | null,
      document.getElementById('hud-hand-1') as HTMLDivElement | null,
    ],
    dualPinchHud: document.getElementById('dual-pinch-hud') as HTMLDivElement | null,
    dualPinchState: document.getElementById('dual-pinch-state') as HTMLSpanElement | null,
    dualPinchValue: document.getElementById('dual-pinch-value') as HTMLSpanElement | null,
    dualPinchThumb: document.getElementById('dual-pinch-thumb') as HTMLDivElement | null,
    actionText: document.getElementById('action-text') as HTMLSpanElement | null,
  };
}

function setActionFeedback(el: DemoElements, text: string): void {
  if (el.actionText) {
    el.actionText.textContent = text;
  }
}

function setStatus(
  el: DemoElements,
  status: EngineStatus,
  message?: string
): void {
  const labels: Record<EngineStatus, string> = {
    idle: 'Arrêté',
    initializing: 'Initialisation...',
    ready: 'Prêt - En attente de main',
    active: 'Suivi actif',
    error: 'Erreur',
  };

  const badgeClass = status === 'idle' ? 'initializing' : status;
  if (el.statusBanner && el.statusText) {
    el.statusBanner.className = `status-badge ${badgeClass}`;
    el.statusText.textContent = labels[status];
  }

  if (status === 'error' && message && el.errorContainer && el.errorText) {
    el.errorText.textContent = message;
    el.errorContainer.style.display = 'block';
  }
}

function updateHud(el: DemoElements, event: MotionEvent): void {
  const card = el.hudCards[event.handIndex];
  if (!card) return;

  card.style.display = 'flex';
  card.classList.toggle('pinched', event.isPinching);
  card.classList.toggle('rock-card', event.activePose !== 'none' && event.activePose !== 'pinch');

  const titleSpan = card.querySelector('.hud-title');
  const dirSpan = card.querySelector('.hud-dir');
  const speedSpan = card.querySelector('.hud-speed');
  const pinchSpan = card.querySelector('.hud-pinch');
  const gestureSpan = card.querySelector('.hud-gesture');

  if (titleSpan) {
    const handednessLabel =
      event.handedness === 'Left'
        ? 'Gauche'
        : event.handedness === 'Right'
          ? 'Droite'
          : '?';
    titleSpan.textContent = `Main #${event.handIndex} (${handednessLabel})`;
  }
  if (dirSpan) dirSpan.textContent = `Dir: ${event.direction}`;
  if (speedSpan) speedSpan.textContent = `Vitesse: ${event.velocity.toFixed(2)}`;
  if (pinchSpan) {
    const pinchPct = Math.round(event.pinchRatio * 100);
    const pinchLabel = event.isPinching ? 'FERMÉ' : 'OUVERT';
    pinchSpan.textContent = `Pinch: ${pinchPct}% (${pinchLabel})`;
  }
  if (gestureSpan) {
    gestureSpan.textContent = `Geste: ${POSE_LABELS[event.activePose]}`;
    gestureSpan.classList.toggle(
      'rock-horns',
      event.activePose !== 'none' && event.activePose !== 'pinch'
    );
  }
}

function hideHud(el: DemoElements, handIndex: number): void {
  const card = el.hudCards[handIndex];
  if (card) {
    card.style.display = 'none';
    card.classList.remove('pinched', 'rock-card');
  }
}

function updateDualPinchHud(
  el: DemoElements,
  event: DualPinchEvent,
  scrollTotal: number
): void {
  if (!el.dualPinchHud || !el.dualPinchState || !el.dualPinchValue || !el.dualPinchThumb) {
    return;
  }

  if (event.phase === 'end') {
    el.dualPinchHud.classList.remove('active', 'joined');
    el.dualPinchState.textContent = 'Arrêté (pinch relâché)';
    el.dualPinchValue.textContent = `Scroll: ${Math.round(scrollTotal)} px | Échelle: ${event.scale.toFixed(2)}x`;
    return;
  }

  el.dualPinchHud.classList.add('active');
  if (event.isJoined) {
    el.dualPinchHud.classList.add('joined');
    el.dualPinchState.textContent = 'Rejoints';
  } else {
    el.dualPinchHud.classList.remove('joined');
    const prefix = event.hasJoined ? 'Rejoints → ' : '';
    const dirLabel = event.direction === 'IMMOBILE' ? 'Actif' : event.direction;
    el.dualPinchState.textContent = `${prefix}${dirLabel}`;
  }

  el.dualPinchValue.textContent = `Scroll: ${Math.round(scrollTotal)} px | Échelle: ${event.scale.toFixed(2)}x`;

  // Position normalisée de la jauge (centrée à 50%, bornée entre 5% et 95%)
  const ratio = scrollTotal / SCROLL_LIMIT;
  const pct = 50 + ratio * 45;
  el.dualPinchThumb.style.left = `${Math.max(5, Math.min(95, pct))}%`;
}

function syncCanvasDimensions(video: HTMLVideoElement, canvas: HTMLCanvasElement): void {
  if (
    video.videoWidth > 0 &&
    (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)
  ) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const container = video.parentElement;
    if (container && container.classList.contains('video-container')) {
      container.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
    }
  }
}

function drawPinchFeedback(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark[],
  isPinching: boolean,
  width: number,
  height: number
): void {
  if (landmarks.length < 10) return;
  const thumb = landmarks[4];
  const index = landmarks[8];
  if (!thumb || !index) return;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(thumb.x * width, thumb.y * height);
  ctx.lineTo(index.x * width, index.y * height);
  ctx.strokeStyle = isPinching ? '#e3b341' : 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = isPinching ? 3 : 1;
  ctx.setLineDash(isPinching ? [] : [4, 4]);
  ctx.stroke();
  ctx.restore();
}

function drawDualPinchFeedback(
  ctx: CanvasRenderingContext2D,
  event: DualPinchEvent,
  width: number,
  height: number
): void {
  if (!event.pinchPoints) return;
  const [p0, p1] = event.pinchPoints;

  const x0 = p0.x * width;
  const y0 = p0.y * height;
  const x1 = p1.x * width;
  const y1 = p1.y * height;
  const color = event.isJoined ? '#d2a8ff' : '#3fb950';

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.strokeStyle = color;
  ctx.lineWidth = event.isJoined ? 4 : 2.5;
  ctx.setLineDash([6, 4]);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.fillStyle = color;
  for (const [cx, cy] of [
    [x0, y0],
    [x1, y1],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

async function startApplication(): Promise<void> {
  const el = queryElements();
  if (!el) return;

  const canvasCtx = el.canvas.getContext('2d');
  if (!canvasCtx) {
    setStatus(el, 'error', 'Impossible d’initialiser le contexte 2D du canvas.');
    return;
  }

  const drawingUtils = new DrawingUtils(canvasCtx);
  const engine = new HandControlEngine();
  const logger = new MotionLogger((msg) => console.log(msg));
  let scrollWheelAccumulator = 0;

  engine.onStatusChange((status, message) => {
    setStatus(el, status, message);
  });

  engine.onHandDetected((handIndex) => {
    logger.onHandDetected(handIndex);
    window.dispatchEvent(
      new CustomEvent<{ handIndex: number }>('mediapipe-hand-detected', {
        detail: { handIndex },
      })
    );
  });

  engine.onHandLost((handIndex) => {
    logger.onHandLost(handIndex);
    hideHud(el, handIndex);
    window.dispatchEvent(
      new CustomEvent<{ handIndex: number }>('mediapipe-hand-lost', {
        detail: { handIndex },
      })
    );
  });

  engine.onMotion((event) => {
    logger.logMotion(event);
    updateHud(el, event);
    window.dispatchEvent(
      new CustomEvent<MotionEvent>('mediapipe-motion', { detail: event })
    );
  });

  engine.onGesture((event) => {
    logger.onGesture(event);
    window.dispatchEvent(
      new CustomEvent<GestureEvent>('mediapipe-gesture', { detail: event })
    );
  });

  engine.onDualPinch((event) => {
    if (event.phase === 'move') {
      scrollWheelAccumulator = Math.max(
        -SCROLL_LIMIT,
        Math.min(SCROLL_LIMIT, scrollWheelAccumulator + event.wheelDelta)
      );
    }

    logger.onDualPinch(event, scrollWheelAccumulator);
    updateDualPinchHud(el, event, scrollWheelAccumulator);
    window.dispatchEvent(
      new CustomEvent<DualPinchEvent>('mediapipe-dual-pinch', { detail: event })
    );
  });

  const rockShader = el.rockShaderCanvas ? new RockShaderEffect(el.rockShaderCanvas) : null;
  const effectsOverlay = new GestureEffectsOverlay();
  const activeRockHands = new Set<number>();
  let lastSelectionCenter = 0.5;
  let lastVisualHandX = 0.5;

  const syncRockShader = () => {
    const count = activeRockHands.size;
    const target = count === 0 ? 0 : count >= 2 ? 1.3 : 1.0;
    rockShader?.setTargetIntensity(target);
    el.videoContainer?.classList.toggle('rock-overdrive', count > 0);
  };

  // Démonstration directe de l'API bindActions() (prête à être reliée au moteur Web Audio)
  engine.bindActions({
    onSelectionChange: ({ left, right, isJoined }) => {
      lastSelectionCenter = (left + right) / 2;
      effectsOverlay.setSelection(left, right, isJoined);
      if (isJoined) {
        setActionFeedback(el, '🤏→←🤏 Relâcher pour DÉSÉLECTIONNER');
      } else {
        setActionFeedback(
          el,
          `✂️ Sélection [${Math.round(left * 100)}% – ${Math.round(right * 100)}%]`
        );
      }
    },
    onSelectionClear: ({ timestamp }) => {
      effectsOverlay.triggerSelectionClear(lastSelectionCenter, timestamp);
      setActionFeedback(el, '❌ Sélection effacée (Désélection)');
    },
    onDualPinchEnd: ({ endedJoined }) => {
      if (!endedJoined) {
        effectsOverlay.clearActiveSelection();
      }
    },
    onVolumeChange: ({ deltaDb, timestamp }) => {
      effectsOverlay.triggerVolume(deltaDb, timestamp);
      const sign = deltaDb >= 0 ? '+' : '';
      setActionFeedback(el, `🔊 Volume ${sign}${deltaDb.toFixed(1)} dB`);
    },
    onFadeIn: ({ delta, timestamp }) => {
      effectsOverlay.triggerFadeIn(timestamp);
      setActionFeedback(el, `📈 Fade In (+${Math.round(delta * 100)}%)`);
    },
    onFadeOut: ({ delta, timestamp }) => {
      effectsOverlay.triggerFadeOut(timestamp);
      setActionFeedback(el, `📉 Fade Out (+${Math.round(delta * 100)}%)`);
    },
    onScrub: ({ direction, timestamp }) => {
      effectsOverlay.triggerScrub(direction, lastVisualHandX, timestamp);
      setActionFeedback(el, direction === 'DROITE' ? '⏩ Scrubbing →' : '⏪ Scrubbing ←');
    },
    onPlayPause: ({ timestamp }) => {
      effectsOverlay.triggerPlayPause(timestamp);
      setActionFeedback(el, '⏯️ Play / Pause (Poing fermé)');
    },
    onUndo: ({ timestamp }) => {
      effectsOverlay.triggerUndo(timestamp);
      setActionFeedback(el, '↩️ Annuler / Undo (Pouce bas)');
    },
    onRedo: ({ timestamp }) => {
      effectsOverlay.triggerRedo(timestamp);
      setActionFeedback(el, '↪️ Rétablir / Redo (Pouce haut)');
    },
    onRevertAllProgress: (progress) => {
      effectsOverlay.setRevertProgress(progress);
      if (progress > 0 && progress < 1) {
        setActionFeedback(
          el,
          `⏳ Maintenir 2 Pouces bas pour Revert All... ${Math.round(progress * 100)}%`
        );
      }
    },
    onRevertAll: ({ timestamp }) => {
      effectsOverlay.triggerRevertConfirm(timestamp);
      setActionFeedback(el, '🔄 Revert All Changes CONFIRMÉ !');
    },
    onRockHornsStart: ({ handIndex }) => {
      activeRockHands.add(handIndex);
      syncRockShader();
      setActionFeedback(
        el,
        activeRockHands.size >= 2
          ? '🤘🤘 DOUBLE ROCK OVERDRIVE !!'
          : '🤘 Effet Rock DISTORSION ACTIVÉ'
      );
    },
    onRockHornsEnd: ({ handIndex }) => {
      activeRockHands.delete(handIndex);
      syncRockShader();
      if (activeRockHands.size === 0) {
        setActionFeedback(el, '🤘 Effet Rock désactivé');
      }
    },
  });

  engine.onFrame(({ result, events, dualPinch, timestamp }) => {
    syncCanvasDimensions(el.video, el.canvas);
    rockShader?.render(el.video, timestamp);
    canvasCtx.clearRect(0, 0, el.canvas.width, el.canvas.height);

    const landmarksList = result.landmarks ?? [];
    if (landmarksList[0]?.[0]) {
      lastVisualHandX = 1 - landmarksList[0][0].x;
    }

    for (let i = 0; i < landmarksList.length; i++) {
      const landmarks = landmarksList[i];
      drawingUtils.drawConnectors(landmarks, HandTracker.HAND_CONNECTIONS, {
        color: '#00e5ff',
        lineWidth: 2.5,
      });
      drawingUtils.drawLandmarks(landmarks, {
        color: '#ff3366',
        lineWidth: 1,
        radius: 3.5,
      });

      const isPinching =
        dualPinch && dualPinch.phase !== 'end'
          ? true
          : events.length === 1
            ? events[0].isPinching
            : MotionAnalyzer.calculatePinch(landmarks, engine.analyzer.aspectRatio).isPinching;
      drawPinchFeedback(canvasCtx, landmarks, isPinching, el.canvas.width, el.canvas.height);
    }

    if (dualPinch && dualPinch.pinchPoints) {
      drawDualPinchFeedback(canvasCtx, dualPinch, el.canvas.width, el.canvas.height);
    }

    effectsOverlay.render(canvasCtx, el.canvas.width, el.canvas.height, timestamp);
  });

  // Nettoyage propre de la webcam et des contextes WebGL à la fermeture de l'onglet
  const cleanup = () => {
    rockShader?.dispose();
    engine.dispose();
  };
  window.addEventListener('pagehide', cleanup, { once: true });

  try {
    await engine.start(el.video);
  } catch {
    // Le statut d'erreur est déjà affiché via engine.onStatusChange
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void startApplication();
  });
} else {
  void startApplication();
}
