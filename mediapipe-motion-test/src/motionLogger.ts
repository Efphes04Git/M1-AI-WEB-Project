/**
 * Gestionnaire de journalisation console pour les mouvements et gestes MediaPipe.
 * Applique un throttle par main et filtre les logs non significatifs.
 */
import type { DualPinchEvent, GestureEvent, MotionEvent } from './types.js';

export class MotionLogger {
  private lastLogTimes: (number | null)[] = [null, null];
  private lastLoggedPinchRatios: (number | null)[] = [null, null];
  private lastDualPinchLogTime: number | null = null;

  public readonly throttleMs: number = 200;
  public readonly dualPinchThrottleMs: number = 150;
  public readonly pinchDeltaThreshold: number = 0.05;
  private logFn: (message: string) => void;

  constructor(logFn: (message: string) => void = console.log) {
    this.logFn = logFn;
  }

  /**
   * Log l'entrée d'une main dans le champ de vision.
   */
  public onHandDetected(handIndex: number): void {
    this.lastLogTimes[handIndex] = null;
    this.lastLoggedPinchRatios[handIndex] = null;
    this.logFn(`[HAND DETECTED] Main #${handIndex} détectée`);
  }

  /**
   * Log la sortie d'une main du champ de vision.
   */
  public onHandLost(handIndex: number): void {
    this.lastLogTimes[handIndex] = null;
    this.lastLoggedPinchRatios[handIndex] = null;
    this.logFn(`[HAND LOST] Main #${handIndex} perdue`);
  }

  /**
   * Log les transitions d'état des gestes discrets (ex. Cornes du Rock).
   */
  public onGesture(event: GestureEvent): void {
    const labels: Record<GestureEvent['gesture'], { start: string; end: string }> = {
      'rock-horns': {
        start: '🤘 Cornes du rock DÉTECTÉES',
        end: 'Cornes du rock relâchées',
      },
      fist: {
        start: '✊ Poing fermé (PLAY / PAUSE)',
        end: 'Poing relâché',
      },
      'thumb-down': {
        start: '👎 Pouce bas (ANNULER / UNDO)',
        end: 'Pouce bas relâché',
      },
      'thumb-up': {
        start: '👍 Pouce haut (RÉTABLIR / REDO)',
        end: 'Pouce haut relâché',
      },
      'dual-thumb-down': {
        start: '👎👎 2 Pouces bas (REVERT ALL CHANGES)',
        end: '2 Pouces bas relâchés',
      },
      point: {
        start: '☝️ Index pointé (MODE FADE IN / OUT)',
        end: 'Index relâché',
      },
      'two-fingers': {
        start: '✌️ Deux doigts (MODE SCRUBBING)',
        end: 'Deux doigts relâchés',
      },
      pinch: {
        start: '🤏 Pinch fermé',
        end: 'Pinch relâché',
      },
    };

    if (event.gesture === 'pinch') return; // Déjà journalisé via logMotion / dualPinch
    const label = labels[event.gesture][event.phase];
    const handSuffix = event.handIndex >= 0 ? ` (Main #${event.handIndex})` : ' (2 Mains)';
    this.logFn(`[GESTURE] ${label}${handSuffix}`);
  }

  /**
   * Log le cycle de vie du Double Pinch (scroll wheel bimane) avec throttling sur 'move'.
   */
  public onDualPinch(event: DualPinchEvent, scrollTotal: number = 0): boolean {
    if (event.phase === 'start') {
      this.lastDualPinchLogTime = event.timestamp;
      this.logFn(
        `[DUAL PINCH] START | Rejoints: ${event.isJoined ? 'OUI' : 'NON'} | Dist norm: ${event.normalizedDistance.toFixed(2)}`
      );
      return true;
    }

    if (event.phase === 'end') {
      this.lastDualPinchLogTime = null;
      this.logFn(
        `[DUAL PINCH] END (pinch relâché) | Échelle finale: ${event.scale.toFixed(2)}x | Rejoints: ${event.hasJoined ? 'OUI' : 'NON'}`
      );
      return true;
    }

    const elapsed =
      this.lastDualPinchLogTime === null ? Infinity : event.timestamp - this.lastDualPinchLogTime;

    if (event.delta !== 0 && elapsed >= this.dualPinchThrottleMs) {
      this.lastDualPinchLogTime = event.timestamp;
      this.logFn(
        `[DUAL PINCH] ${event.direction} | wheelDelta: ${event.wheelDelta.toFixed(1)} | Scroll total: ${Math.round(scrollTotal)} px`
      );
      return true;
    }

    return false;
  }

  /**
   * Émet un log de mouvement selon les règles de throttling et de pertinence :
   * - Throttle de 200ms par main
   * - direction !== 'IMMOBILE' OU variation de pinchRatio > 0.05 par rapport au dernier état observé
   */
  public logMotion(event: MotionEvent): boolean {
    const { handIndex, direction, velocity, pinchRatio, isPinching, timestamp } = event;

    const lastTime = this.lastLogTimes[handIndex];
    const lastPinch = this.lastLoggedPinchRatios[handIndex];

    // Mémoriser le ratio initial sans émettre un faux log IMMOBILE à l'apparition
    if (lastPinch === null && direction === 'IMMOBILE') {
      this.lastLoggedPinchRatios[handIndex] = pinchRatio;
      return false;
    }

    const elapsed = lastTime === null ? Infinity : timestamp - lastTime;
    const pinchDelta = lastPinch === null ? 0 : Math.abs(pinchRatio - lastPinch);
    const isMeaningful = direction !== 'IMMOBILE' || pinchDelta > this.pinchDeltaThreshold;

    if (elapsed >= this.throttleMs && isMeaningful) {
      const pinchPct = Math.round(pinchRatio * 100);
      const pinchLabel = isPinching ? 'FERMÉ' : 'OUVERT';
      const formattedVelocity = velocity.toFixed(2);

      this.logFn(
        `[MOTION] Main #${handIndex} | Dir: ${direction} | Vitesse: ${formattedVelocity} | Pinch: ${pinchPct}% (${pinchLabel})`
      );

      this.lastLogTimes[handIndex] = timestamp;
      this.lastLoggedPinchRatios[handIndex] = pinchRatio;
      return true;
    }

    return false;
  }

  /**
   * Réinitialise le suivi des logs.
   */
  public reset(): void {
    this.lastLogTimes = [null, null];
    this.lastLoggedPinchRatios = [null, null];
    this.lastDualPinchLogTime = null;
  }
}
