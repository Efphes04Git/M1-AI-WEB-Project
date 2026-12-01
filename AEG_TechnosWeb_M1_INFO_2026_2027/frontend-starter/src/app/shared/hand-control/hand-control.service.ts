import { Injectable, OnDestroy, signal } from '@angular/core';
import { HandControlEngine } from './handControlEngine';
import type {
  EngineStatus,
  FrameListener,
  GestureActionBindings,
  HandControlEngineOptions,
} from './types';

@Injectable()
export class HandControlService implements OnDestroy {
  private engine: HandControlEngine | null = null;
  private unsubStatus: (() => void) | null = null;
  private unsubActions: (() => void) | null = null;
  private unsubFrame: (() => void) | null = null;

  readonly status = signal<EngineStatus>('idle');
  readonly isRunning = signal(false);
  readonly error = signal('');

  async start(
    video: HTMLVideoElement,
    bindings: GestureActionBindings,
    onFrame?: FrameListener,
    options: HandControlEngineOptions = {},
  ): Promise<void> {
    this.stop();
    this.error.set('');

    const engine = new HandControlEngine(options);
    this.engine = engine;
    this.unsubStatus = engine.onStatusChange((next) => {
      this.status.set(next);
    });
    this.unsubActions = engine.bindActions(bindings);
    if (onFrame) {
      this.unsubFrame = engine.onFrame(onFrame);
    }

    try {
      await engine.start(video);
      this.isRunning.set(true);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Impossible de démarrer la caméra ou MediaPipe.';
      this.error.set(message);
      this.stop();
      throw err;
    }
  }

  stop(): void {
    this.unsubActions?.();
    this.unsubActions = null;
    this.unsubFrame?.();
    this.unsubFrame = null;
    this.unsubStatus?.();
    this.unsubStatus = null;
    this.engine?.dispose();
    this.engine = null;
    this.isRunning.set(false);
    this.status.set('idle');
  }

  ngOnDestroy(): void {
    this.stop();
  }
}
