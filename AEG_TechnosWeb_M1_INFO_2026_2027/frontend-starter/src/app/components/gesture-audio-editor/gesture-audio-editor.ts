import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DrawingUtils } from '@mediapipe/tasks-vision';
import {
  buildGainAutomationEvents,
  clampGainDb,
  createDistortionCurve,
  extractWaveformPeaks,
  linearGainAt,
  mergeGainRange,
} from '../../shared/audio/audio-automation';
import {
  AudioEditsSnapshot,
  cloneGainRanges,
  GainRange,
  PlaybackRange,
  TRACKS_PER_PAGE,
} from '../../shared/audio/audio-editor.models';
import { renderWaveformCanvas } from '../../shared/audio/audio-waveform-renderer';
import { GestureEffectsOverlay } from '../../shared/hand-control/gestureEffectsOverlay';
import { HandControlService } from '../../shared/hand-control/hand-control.service';
import { RockShaderEffect } from '../../shared/hand-control/rockShaderEffect';
import { StudioAmbientShader } from '../../shared/hand-control/studioAmbientShader';
import { HandTracker } from '../../shared/hand-control/tracker';
import type { FrameData, GestureActionBindings } from '../../shared/hand-control/types';
import { Track } from '../../shared/models/track.model';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LanguageService } from '../../shared/services/language.service';
import { TrackService } from '../../shared/services/track.service';
import { apiErrorMessage } from '../../shared/utils/api-error';

@Component({
  imports: [RouterLink, TranslatePipe],
  providers: [HandControlService],
  templateUrl: './gesture-audio-editor.html',
  styleUrl: './gesture-audio-editor.css',
})
export class GestureAudioEditorComponent implements OnDestroy {
  private readonly trackService = inject(TrackService);
  private readonly language = inject(LanguageService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly handControl = inject(HandControlService);

  private audioLoadVersion = 0;
  private audioObjectUrl = '';
  private audioContext?: AudioContext;
  private mediaSource?: MediaElementAudioSourceNode;
  private distortionNode?: WaveShaperNode;
  private masterGain?: GainNode;
  private analyserNode?: AnalyserNode;
  private analyserBins?: Uint8Array<ArrayBuffer>;
  private waveformCanvas?: HTMLCanvasElement;
  private waveformResizeObserver?: ResizeObserver;
  private rockShader: RockShaderEffect | null = null;
  private ambientShader: StudioAmbientShader | null = null;
  private ambientRafId: number | null = null;
  private readonly effectsOverlay = new GestureEffectsOverlay();
  private activeRockHands = new Set<number>();
  private volumeDbAccumulator = 0;
  private volumeSessionStartSnapshot: AudioEditsSnapshot | null = null;
  private activeGestureTimeout?: ReturnType<typeof setTimeout>;
  private cooldownTimeout?: ReturnType<typeof setTimeout>;
  private initialTrackId = '';

  @ViewChild('audioPlayer')
  private audioElement?: ElementRef<HTMLAudioElement>;

  @ViewChild('webcamVideo')
  private webcamVideoRef?: ElementRef<HTMLVideoElement>;

  @ViewChild('overlayCanvas')
  private overlayCanvasRef?: ElementRef<HTMLCanvasElement>;

  @ViewChild('rockShaderCanvas')
  private rockShaderCanvasRef?: ElementRef<HTMLCanvasElement>;

  @ViewChild('ambientShaderCanvas')
  set ambientShaderCanvasRef(ref: ElementRef<HTMLCanvasElement> | undefined) {
    this.stopAmbientShader();
    const canvas = ref?.nativeElement;
    if (canvas) {
      this.ambientShader = new StudioAmbientShader(canvas);
      this.startAmbientLoop();
    }
  }

  @ViewChild('waveformCanvas')
  set waveformCanvasRef(ref: ElementRef<HTMLCanvasElement> | undefined) {
    this.waveformResizeObserver?.disconnect();
    this.waveformCanvas = ref?.nativeElement;
    if (this.waveformCanvas && typeof ResizeObserver !== 'undefined') {
      this.waveformResizeObserver = new ResizeObserver(() => this.drawWaveform());
      this.waveformResizeObserver.observe(this.waveformCanvas);
    }
    this.drawWaveform();
  }

  readonly tracks = signal<Track[]>([]);
  readonly selectedTrackId = signal('');
  readonly selectedTrack = computed(
    () => this.tracks().find((track) => track.id === this.selectedTrackId()) ?? null,
  );
  readonly loading = signal(false);
  readonly error = signal('');
  readonly audioLoading = signal(false);
  readonly waveformLoading = signal(false);
  readonly audioError = signal('');
  readonly playbackError = signal('');
  readonly audioUrl = signal('');
  readonly waveformPeaks = signal<number[]>([]);
  readonly gainRanges = signal<GainRange[]>([]);
  readonly masterDb = signal(0);
  readonly rockDistortion = signal(false);
  readonly selectedRange = signal<GainRange | null>(null);
  readonly playbackRange = signal<PlaybackRange | null>(null);
  readonly isPlaying = signal(false);
  readonly currentTime = signal(0);
  readonly duration = signal(0);
  readonly playbackPercent = computed(() =>
    this.duration() > 0 ? (this.currentTime() / this.duration()) * 100 : 0,
  );
  readonly lastGestureAction = signal(this.t('Waiting for a gesture…'));
  readonly revertAllProgress = signal(0);
  readonly gesturesPaused = signal(false);
  readonly sensitivity = signal<'calm' | 'normal' | 'reactive'>('calm');
  readonly activeGestureKey = signal<string | null>(null);
  readonly inCooldown = signal(false);

  readonly engineBadge = computed<{ state: string; label: string }>(() => {
    if (!this.handControl.isRunning()) {
      return { state: 'idle', label: this.t('⚪ Camera stopped') };
    }
    if (this.gesturesPaused()) {
      return { state: 'paused', label: this.t('⏸ Gestures paused') };
    }
    if (
      this.rockDistortion() ||
      this.activeGestureKey() === 'selection' ||
      this.activeGestureKey() === 'volume'
    ) {
      return { state: 'active', label: this.t('🟠 Active gesture') };
    }
    if (this.inCooldown()) {
      return { state: 'cooldown', label: this.t('⏳ Cooldown') };
    }
    return { state: 'ready', label: this.t('🟢 Ready') };
  });

  private readonly undoHistory = signal<AudioEditsSnapshot[]>([]);
  private readonly redoHistory = signal<AudioEditsSnapshot[]>([]);
  readonly canUndo = computed(() => this.undoHistory().length > 0);
  readonly canRedo = computed(() => this.redoHistory().length > 0);
  readonly hasAudioEdits = computed(
    () => this.masterDb() !== 0 || this.gainRanges().length > 0 || this.rockDistortion(),
  );

  constructor() {
    this.initialTrackId = this.route.snapshot?.queryParamMap?.get('trackId') ?? '';
    this.loadLibrary();
  }

  ngOnDestroy(): void {
    this.audioLoadVersion++;
    clearTimeout(this.activeGestureTimeout);
    clearTimeout(this.cooldownTimeout);
    this.stopAmbientShader();
    this.stopCamera();
    this.waveformResizeObserver?.disconnect();
    this.stop();
    this.releaseAudioUrl();
    this.mediaSource?.disconnect();
    this.distortionNode?.disconnect();
    this.masterGain?.disconnect();
    this.analyserNode?.disconnect();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      void this.audioContext.close().catch((err: unknown) => {
        console.error('[GestureAudioEditor] Erreur fermeture AudioContext', err);
      });
    }
  }

  loadLibrary(): void {
    this.loading.set(true);
    this.error.set('');
    this.trackService
      .list(1, TRACKS_PER_PAGE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.tracks.set(response.items);
          this.loading.set(false);
          if (this.initialTrackId && response.items.some((t) => t.id === this.initialTrackId)) {
            const id = this.initialTrackId;
            this.initialTrackId = '';
            this.selectTrackById(id);
          } else if (response.items.length > 0 && !this.selectedTrackId()) {
            this.selectTrackById(response.items[0].id);
          }
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(
            apiErrorMessage(err, 'Impossible de charger votre bibliothèque audio.'),
          );
        },
      });
  }

  selectTrack(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.selectTrackById(event.target.value);
    }
  }

  selectTrackById(trackId: string): void {
    this.selectedTrackId.set(trackId);
    this.clearAudio();
    if (!trackId) return;

    const requestVersion = ++this.audioLoadVersion;
    this.audioLoading.set(true);
    this.audioError.set('');

    this.trackService
      .audio(trackId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          if (requestVersion !== this.audioLoadVersion) return;
          this.audioObjectUrl = URL.createObjectURL(blob);
          this.audioUrl.set(this.audioObjectUrl);
          this.audioLoading.set(false);
          this.waveformLoading.set(true);
          void this.decodeWaveform(blob, requestVersion);
        },
        error: (err: unknown) => {
          if (requestVersion !== this.audioLoadVersion) return;
          this.audioLoading.set(false);
          this.audioError.set(apiErrorMessage(err, 'Impossible de charger cette piste audio.'));
        },
      });
  }

  async toggleCamera(): Promise<void> {
    if (this.handControl.isRunning()) {
      this.stopCamera();
      return;
    }
    await this.startCameraWithCurrentPreset();
  }

  toggleGesturesPaused(): void {
    const next = !this.gesturesPaused();
    this.gesturesPaused.set(next);
    this.activeGestureKey.set(null);
    this.lastGestureAction.set(
      next
        ? this.t('⏸ Gesture recognition paused')
        : this.t('🟢 Gesture recognition resumed'),
    );
  }

  setSensitivity(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const value = event.target.value;
    if (value !== 'calm' && value !== 'normal' && value !== 'reactive') return;
    this.sensitivity.set(value);
    if (this.handControl.isRunning()) {
      void this.startCameraWithCurrentPreset();
    }
  }

  private getSensitivityConfig() {
    const mode = this.sensitivity();
    if (mode === 'reactive') {
      return {
        analyzer: {
          deadzoneThreshold: 0.018,
          poseActivateFrames: 3,
          poseReleaseFrames: 3,
          rockHornsActivateFrames: 3,
          undoActivateFrames: 5,
        },
        guard: {
          discreteCooldownMs: 650,
          sessionReleaseCooldownMs: 450,
          revertAllCooldownMs: 1200,
          undoGraceMs: 250,
          fadeMinDelta: 0.07,
        },
      };
    }
    if (mode === 'normal') {
      return {
        analyzer: {
          deadzoneThreshold: 0.022,
          poseActivateFrames: 4,
          poseReleaseFrames: 3,
          rockHornsActivateFrames: 4,
          undoActivateFrames: 6,
        },
        guard: {
          discreteCooldownMs: 900,
          sessionReleaseCooldownMs: 650,
          revertAllCooldownMs: 1500,
          undoGraceMs: 280,
          fadeMinDelta: 0.1,
        },
      };
    }
    return {
      analyzer: {
        deadzoneThreshold: 0.028,
        poseActivateFrames: 6,
        poseReleaseFrames: 4,
        rockHornsActivateFrames: 6,
        undoActivateFrames: 8,
      },
      guard: {
        discreteCooldownMs: 1300,
        sessionReleaseCooldownMs: 900,
        revertAllCooldownMs: 2000,
        undoGraceMs: 320,
        fadeMinDelta: 0.14,
      },
    };
  }

  private async startCameraWithCurrentPreset(): Promise<void> {
    const video = this.webcamVideoRef?.nativeElement;
    if (!video) return;

    const shaderCanvas = this.rockShaderCanvasRef?.nativeElement;
    if (shaderCanvas) {
      this.rockShader?.dispose();
      this.rockShader = new RockShaderEffect(shaderCanvas);
    }

    const config = this.getSensitivityConfig();
    const bindings = this.buildGestureBindings(config.guard);
    try {
      await this.handControl.start(
        video,
        bindings,
        (frame) => this.renderCameraOverlay(frame),
        { analyzer: config.analyzer },
      );
      this.gesturesPaused.set(false);
      this.lastGestureAction.set(this.t('Camera active — make a gesture in front of the lens'));
    } catch {
      this.rockShader?.dispose();
      this.rockShader = null;
    }
  }

  stopCamera(): void {
    this.handControl.stop();
    this.activeRockHands.clear();
    this.gesturesPaused.set(false);
    this.activeGestureKey.set(null);
    this.inCooldown.set(false);
    this.revertAllProgress.set(0);
    this.rockShader?.dispose();
    this.rockShader = null;
    const overlay = this.overlayCanvasRef?.nativeElement;
    if (overlay) {
      overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
    }
  }

  // --- Commandes audio (utilisables par boutons ET par gestes MediaPipe) ---

  async play(): Promise<void> {
    const player = this.audioPlayer();
    if (!player || !this.audioUrl()) return;

    this.playbackError.set('');
    try {
      this.ensureAudioGraph();
      if (this.audioContext?.state === 'suspended') {
        await this.audioContext.resume();
      }
      this.scheduleGainAutomation();
      await player.play();
    } catch {
      this.playbackError.set('Lecture impossible dans ce navigateur (cliquez une fois pour autoriser l’audio).');
    }
  }

  togglePlayback(): void {
    if (this.isPlaying()) {
      this.audioPlayer()?.pause();
      return;
    }

    const selection = this.selectedRange();
    const player = this.audioPlayer();
    if (selection && player) {
      this.playbackRange.set({ start: selection.start, end: selection.end });
      if (player.currentTime < selection.start || player.currentTime >= selection.end) {
        player.currentTime = selection.start;
        this.currentTime.set(selection.start);
      }
      this.drawWaveform();
    }
    void this.play();
  }

  stop(): void {
    const player = this.audioPlayer();
    if (player) {
      player.pause();
      player.currentTime = 0;
    }
    this.playbackRange.set(null);
    this.currentTime.set(0);
    this.isPlaying.set(false);
    this.drawWaveform();
  }

  setSelectionNormalized(left: number, right: number): void {
    const dur = this.duration();
    if (dur <= 0) return;
    const start = Math.max(0, Math.min(dur, left * dur));
    const end = Math.max(start + 0.1, Math.min(dur, right * dur));
    this.selectedRange.set({
      start,
      end,
      db: 0,
      fadeIn: null,
      fadeOut: null,
    });
    this.drawWaveform();
  }

  clearSelection(): void {
    this.selectedRange.set(null);
    this.playbackRange.set(null);
    this.drawWaveform();
  }

  adjustVolumeByDb(deltaDb: number, recordHistory = true): void {
    const before = recordHistory ? this.captureEdits() : null;
    const selection = this.selectedRange();
    if (selection) {
      const nextDb = clampGainDb(selection.db + deltaDb);
      if (nextDb === selection.db) return;
      const updated: GainRange = { ...selection, db: nextDb };
      this.selectedRange.set(updated);
      this.gainRanges.set(mergeGainRange(this.gainRanges(), updated));
    } else {
      const nextDb = clampGainDb(this.masterDb() + deltaDb);
      if (nextDb === this.masterDb()) return;
      this.masterDb.set(nextDb);
    }
    if (before) {
      this.recordEdit(before);
    }
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  applyQuickFade(kind: 'in' | 'out'): void {
    const dur = this.duration();
    if (dur <= 0) return;

    const before = this.captureEdits();
    const selection = this.selectedRange();
    const defaultSpan = Math.min(3, dur * 0.25);
    const start = selection ? selection.start : kind === 'in' ? 0 : Math.max(0, dur - defaultSpan);
    const end = selection ? selection.end : kind === 'in' ? defaultSpan : dur;

    const range: GainRange = {
      start,
      end,
      db: selection?.db ?? 0,
      fadeIn: kind === 'in' ? { start, end } : (selection?.fadeIn ?? null),
      fadeOut: kind === 'out' ? { start, end } : (selection?.fadeOut ?? null),
    };

    this.gainRanges.set(mergeGainRange(this.gainRanges(), range));
    if (selection) {
      this.selectedRange.set(range);
    }
    this.recordEdit(before);
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  scrubBy(normalizedDelta: number): void {
    const player = this.audioPlayer();
    const dur = this.duration();
    if (!player || dur <= 0) return;

    // Traverser la zone utile de la caméra (~75% de la largeur) parcourt 100% du morceau,
    // avec le même ressenti spatial que la sélection bimane.
    const stepSeconds = normalizedDelta * dur * 1.35;
    const nextTime = Math.max(0, Math.min(dur, player.currentTime + stepSeconds));
    player.currentTime = nextTime;
    this.currentTime.set(nextTime);
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  setRockDistortion(enabled: boolean): void {
    if (this.rockDistortion() === enabled) return;
    const before = this.captureEdits();
    this.rockDistortion.set(enabled);
    this.syncDistortionNode();
    this.recordEdit(before);
    this.drawWaveform();
  }

  undo(): void {
    const history = this.undoHistory();
    if (history.length === 0) return;
    this.redoHistory.update((redo) => [...redo, this.captureEdits()]);
    const previous = history[history.length - 1];
    this.undoHistory.set(history.slice(0, -1));
    this.restoreEdits(previous);
  }

  redo(): void {
    const history = this.redoHistory();
    if (history.length === 0) return;
    this.undoHistory.update((undo) => [...undo, this.captureEdits()]);
    const next = history[history.length - 1];
    this.redoHistory.set(history.slice(0, -1));
    this.restoreEdits(next);
  }

  resetAllEdits(): void {
    if (!this.hasAudioEdits()) return;
    const before = this.captureEdits();
    this.masterDb.set(0);
    this.gainRanges.set([]);
    this.rockDistortion.set(false);
    this.syncDistortionNode();
    this.selectedRange.set(null);
    this.recordEdit(before);
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  // --- Événements <audio> ---

  onMetadataLoaded(event: Event): void {
    const player = event.target;
    if (player instanceof HTMLAudioElement && Number.isFinite(player.duration)) {
      this.duration.set(player.duration);
    }
  }

  onTimeUpdate(event: Event): void {
    const player = event.target;
    if (!(player instanceof HTMLAudioElement)) return;
    const range = this.playbackRange();
    if (range && player.currentTime >= range.end) {
      player.pause();
      player.currentTime = range.end;
      this.currentTime.set(range.end);
      this.isPlaying.set(false);
      this.playbackRange.set(null);
      this.drawWaveform();
      return;
    }
    this.currentTime.set(player.currentTime);
    this.drawWaveform();
  }

  onPlay(): void {
    this.isPlaying.set(true);
  }

  onPause(): void {
    this.isPlaying.set(false);
  }

  onEnded(): void {
    this.isPlaying.set(false);
    this.playbackRange.set(null);
    this.currentTime.set(this.duration());
    this.drawWaveform();
  }

  formatDb(db: number): string {
    return `${db > 0 ? '+' : ''}${db} dB`;
  }

  formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
    const whole = Math.floor(seconds);
    const mins = Math.floor(whole / 60);
    const secs = whole % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  // --- Câblage MediaPipe <-> Audio + Effets visuels ---

  private flashGesture(key: string, durationMs = 1100): void {
    this.activeGestureKey.set(key);
    this.ambientShader?.triggerPulse(key === 'rock' || key === 'revert-all' ? 1.0 : 0.7);
    clearTimeout(this.activeGestureTimeout);
    if (durationMs > 0) {
      this.activeGestureTimeout = setTimeout(() => {
        if (this.activeGestureKey() === key) {
          this.activeGestureKey.set(null);
        }
      }, durationMs);
    }
  }

  private markCooldown(durationMs: number): void {
    this.inCooldown.set(true);
    clearTimeout(this.cooldownTimeout);
    this.cooldownTimeout = setTimeout(() => {
      this.inCooldown.set(false);
    }, durationMs);
  }

  private buildGestureBindings(
    guard: NonNullable<GestureActionBindings['guard']>,
  ): GestureActionBindings {
    const discreteCooldown = guard.discreteCooldownMs ?? 1300;
    const releaseCooldown = guard.sessionReleaseCooldownMs ?? 900;
    const revertCooldown = guard.revertAllCooldownMs ?? 2000;

    return {
      guard,
      onPlayPause: (ev) => {
        if (this.gesturesPaused()) return;
        this.togglePlayback();
        this.effectsOverlay.triggerPlayPause(ev.timestamp);
        this.flashGesture('play-pause');
        this.markCooldown(discreteCooldown);
        this.lastGestureAction.set(this.isPlaying() ? this.t('✊ Play') : '✊ Pause');
      },
      onSelectionChange: (sel) => {
        if (this.gesturesPaused()) return;
        this.setSelectionNormalized(sel.left, sel.right);
        this.effectsOverlay.setSelection(sel.left, sel.right, sel.isJoined);
        this.flashGesture('selection', 0);
        this.lastGestureAction.set(
          `${this.t('🤏🤏 Selection:')} ${this.formatTime(sel.left * this.duration())} – ${this.formatTime(sel.right * this.duration())}`,
        );
      },
      onSelectionClear: (ev) => {
        if (this.gesturesPaused()) return;
        this.clearSelection();
        this.effectsOverlay.clearActiveSelection();
        const centerX = ev.selectionBounds
          ? (ev.selectionBounds[0] + ev.selectionBounds[1]) / 2
          : 0.5;
        this.effectsOverlay.triggerSelectionClear(centerX, ev.timestamp);
        this.flashGesture('selection');
        this.markCooldown(releaseCooldown);
        this.lastGestureAction.set(this.t('🤏🤏 Selection cleared'));
      },
      onDualPinchEnd: () => {
        this.effectsOverlay.clearActiveSelection();
        if (this.activeGestureKey() === 'selection') {
          this.activeGestureKey.set(null);
        }
        this.markCooldown(releaseCooldown);
      },
      onVolumeChange: (vol) => {
        if (this.gesturesPaused()) return;
        this.volumeSessionStartSnapshot ??= this.captureEdits();
        this.volumeDbAccumulator += vol.deltaDb * 0.32;
        const step =
          this.volumeDbAccumulator > 0
            ? Math.floor(this.volumeDbAccumulator)
            : Math.ceil(this.volumeDbAccumulator);
        if (step !== 0) {
          this.volumeDbAccumulator -= step;
          this.adjustVolumeByDb(step, false);
          this.effectsOverlay.triggerVolume(step, vol.timestamp);
          this.flashGesture('volume', 600);
          this.lastGestureAction.set(
            `${this.t('🤏↕ Volume:')} ${this.formatDb(this.selectedRange()?.db ?? this.masterDb())}`,
          );
        }
      },
      onPinchEnd: () => {
        this.volumeDbAccumulator = 0;
        if (this.volumeSessionStartSnapshot) {
          this.recordEdit(this.volumeSessionStartSnapshot);
          this.volumeSessionStartSnapshot = null;
          this.markCooldown(releaseCooldown);
        }
      },
      onFadeIn: (ev) => {
        if (this.gesturesPaused()) return;
        this.applyQuickFade('in');
        this.effectsOverlay.triggerFadeIn(ev.timestamp);
        this.flashGesture('fade');
        this.markCooldown(discreteCooldown);
        this.lastGestureAction.set(this.t('☝️→ Fade in applied'));
      },
      onFadeOut: (ev) => {
        if (this.gesturesPaused()) return;
        this.applyQuickFade('out');
        this.effectsOverlay.triggerFadeOut(ev.timestamp);
        this.flashGesture('fade');
        this.markCooldown(discreteCooldown);
        this.lastGestureAction.set(this.t('☝️← Fade out applied'));
      },
      onScrub: (ev) => {
        if (this.gesturesPaused()) return;
        this.scrubBy(ev.delta);
        const visualX = this.duration() > 0 ? this.currentTime() / this.duration() : 0.5;
        this.effectsOverlay.triggerScrub(ev.direction, visualX, ev.timestamp);
        this.flashGesture('scrub', 600);
        this.lastGestureAction.set(`${this.t('✌️↔ Scrub:')} ${this.formatTime(this.currentTime())}`);
      },
      onRockHornsStart: (ev) => {
        if (this.gesturesPaused()) return;
        this.activeRockHands.add(ev.handIndex);
        this.rockShader?.setTargetIntensity(this.activeRockHands.size >= 2 ? 1.3 : 1.0);
        this.setRockDistortion(true);
        this.flashGesture('rock', 0);
        this.lastGestureAction.set(this.t('🤘 ROCK mode — distortion on!'));
      },
      onRockHornsEnd: (ev) => {
        this.activeRockHands.delete(ev.handIndex);
        if (this.activeRockHands.size === 0) {
          this.rockShader?.setTargetIntensity(0);
          this.setRockDistortion(false);
          if (this.activeGestureKey() === 'rock') {
            this.activeGestureKey.set(null);
          }
          this.markCooldown(releaseCooldown);
          this.lastGestureAction.set(this.t('🤘 ROCK mode released'));
        } else {
          this.rockShader?.setTargetIntensity(1.0);
        }
      },
      onUndo: (ev) => {
        if (this.gesturesPaused()) return;
        this.undo();
        this.effectsOverlay.triggerUndo(ev.timestamp);
        this.flashGesture('undo');
        this.markCooldown(discreteCooldown);
        this.lastGestureAction.set(this.t('👎 Undo'));
      },
      onRedo: (ev) => {
        if (this.gesturesPaused()) return;
        this.redo();
        this.effectsOverlay.triggerRedo(ev.timestamp);
        this.flashGesture('redo');
        this.markCooldown(discreteCooldown);
        this.lastGestureAction.set(this.t('👍 Redo'));
      },
      onRevertAllProgress: (progress) => {
        if (this.gesturesPaused()) return;
        this.revertAllProgress.set(progress);
        this.effectsOverlay.setRevertProgress(progress);
        if (progress > 0) {
          this.flashGesture('revert-all', 0);
        } else if (this.activeGestureKey() === 'revert-all') {
          this.activeGestureKey.set(null);
        }
      },
      onRevertAll: (ev) => {
        if (this.gesturesPaused()) return;
        this.resetAllEdits();
        this.revertAllProgress.set(0);
        this.effectsOverlay.setRevertProgress(0);
        this.effectsOverlay.triggerRevertConfirm(ev.timestamp);
        this.flashGesture('revert-all');
        this.markCooldown(revertCooldown);
        this.lastGestureAction.set(this.t('👎👎 All changes reverted!'));
      },
    };
  }

  private t(key: string): string {
    return this.language.translate(key);
  }

  private renderCameraOverlay(frame: FrameData): void {
    const video = this.webcamVideoRef?.nativeElement;
    const canvas = this.overlayCanvasRef?.nativeElement;
    if (!video || !canvas) return;

    this.rockShader?.render(video, frame.timestamp);

    if (video.videoWidth > 0 && video.videoHeight > 0) {
      if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
      if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (frame.result?.landmarks?.length) {
      const drawingUtils = new DrawingUtils(ctx);
      for (const landmarks of frame.result.landmarks) {
        drawingUtils.drawConnectors(landmarks, HandTracker.HAND_CONNECTIONS, {
          color: '#34d399',
          lineWidth: 2,
        });
        drawingUtils.drawLandmarks(landmarks, {
          color: '#fbbf24',
          lineWidth: 1,
          radius: 3,
        });
      }
    }

    this.effectsOverlay.render(ctx, canvas.width, canvas.height, frame.timestamp);
  }

  // --- Interne Web Audio & Waveform ---

  private async decodeWaveform(blob: Blob, requestVersion: number): Promise<void> {
    try {
      this.audioContext ??= new AudioContext();
      const buffer = await this.audioContext.decodeAudioData(await blob.arrayBuffer());
      if (requestVersion !== this.audioLoadVersion) return;

      this.duration.set(buffer.duration);
      this.waveformPeaks.set(extractWaveformPeaks(buffer));
      this.waveformLoading.set(false);
      this.drawWaveform();
    } catch {
      if (requestVersion === this.audioLoadVersion) {
        this.waveformLoading.set(false);
      }
    }
  }

  private drawWaveform(): void {
    if (!this.waveformCanvas) return;
    renderWaveformCanvas(this.waveformCanvas, {
      peaks: this.waveformPeaks(),
      duration: this.duration(),
      currentTime: this.currentTime(),
      playbackPercent: this.playbackPercent(),
      masterDb: this.masterDb(),
      gainRanges: this.gainRanges(),
      selectedRange: this.selectedRange(),
      playbackRange: this.playbackRange(),
      rockDistortion: this.rockDistortion(),
      theme: 'experimental',
    });
  }

  private rollingBassAvg = 0;

  private startAmbientLoop(): void {
    if (typeof requestAnimationFrame === 'undefined' || !this.ambientShader) return;
    const tick = (ts: number) => {
      const bands = this.readAudioBands();
      const rock = this.rockDistortion() ? 1.0 : 0.0;
      this.ambientShader?.render(ts, bands, rock);
      this.ambientRafId = requestAnimationFrame(tick);
    };
    this.ambientRafId = requestAnimationFrame(tick);
  }

  private stopAmbientShader(): void {
    if (this.ambientRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.ambientRafId);
      this.ambientRafId = null;
    }
    this.ambientShader?.dispose();
    this.ambientShader = null;
  }

  private readAudioBands(): { bass: number; mid: number; treble: number; beat: number } {
    if (!this.analyserNode || !this.analyserBins || !this.isPlaying()) {
      this.rollingBassAvg *= 0.9;
      return { bass: 0, mid: 0, treble: 0, beat: 0 };
    }
    this.analyserNode.getByteFrequencyData(this.analyserBins);
    const len = this.analyserBins.length;
    const avgRange = (from: number, to: number) => {
      const end = Math.min(len, to);
      if (end <= from) return 0;
      let sum = 0;
      for (let i = from; i < end; i++) sum += this.analyserBins![i];
      return Math.min(1, sum / ((end - from) * 185));
    };

    const bass = avgRange(0, 10);
    const mid = avgRange(10, 40);
    const treble = avgRange(40, 100);

    // Détection d'attaque (kick / pic rythmique) par rapport à la moyenne glissante des basses
    const delta = bass - this.rollingBassAvg;
    this.rollingBassAvg = this.rollingBassAvg * 0.88 + bass * 0.12;
    const beat = delta > 0.08 ? Math.min(1, delta * 5.5) : 0;

    return { bass, mid, treble, beat };
  }

  private ensureAudioGraph(): void {
    const player = this.audioPlayer();
    if (!player) throw new Error('Audio player unavailable');
    this.audioContext ??= new AudioContext();
    if (this.masterGain) return;

    this.mediaSource = this.audioContext.createMediaElementSource(player);
    this.masterGain = this.audioContext.createGain();
    if (typeof this.audioContext.createWaveShaper === 'function') {
      this.distortionNode = this.audioContext.createWaveShaper();
      this.distortionNode.oversample = '4x';
      this.syncDistortionNode();
      this.mediaSource.connect(this.distortionNode);
      this.distortionNode.connect(this.masterGain);
    } else {
      this.mediaSource.connect(this.masterGain);
    }

    if (typeof this.audioContext.createAnalyser === 'function') {
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.7;
      this.analyserBins = new Uint8Array(new ArrayBuffer(this.analyserNode.frequencyBinCount));
      this.masterGain.connect(this.analyserNode);
      this.analyserNode.connect(this.audioContext.destination);
    } else {
      this.masterGain.connect(this.audioContext.destination);
    }
  }

  private syncDistortionNode(): void {
    if (!this.distortionNode) return;
    this.distortionNode.curve = this.rockDistortion() ? createDistortionCurve(70) : null;
  }

  private scheduleGainAutomation(): void {
    const player = this.audioPlayer();
    const context = this.audioContext;
    const gain = this.masterGain?.gain;
    if (!player || !context || !gain) return;

    const startTime = player.currentTime;
    const contextTime = context.currentTime;
    gain.cancelScheduledValues(contextTime);
    gain.setValueAtTime(
      linearGainAt(startTime, this.masterDb(), this.gainRanges()),
      contextTime,
    );

    const events = buildGainAutomationEvents(
      this.masterDb(),
      this.gainRanges(),
      startTime,
      this.duration(),
    );

    for (const event of events) {
      const scheduledTime = contextTime + (event.time - startTime);
      if (event.type === 'set') {
        gain.setValueAtTime(event.value, scheduledTime);
      } else {
        gain.linearRampToValueAtTime(event.value, scheduledTime);
      }
    }
  }

  private captureEdits(): AudioEditsSnapshot {
    return {
      masterDb: this.masterDb(),
      gainRanges: cloneGainRanges(this.gainRanges()),
      rockDistortion: this.rockDistortion(),
    };
  }

  private recordEdit(before: AudioEditsSnapshot): void {
    const after = this.captureEdits();
    if (
      before.masterDb === after.masterDb &&
      before.rockDistortion === after.rockDistortion &&
      JSON.stringify(before.gainRanges) === JSON.stringify(after.gainRanges)
    ) {
      return;
    }
    this.undoHistory.update((history) => [...history, before]);
    this.redoHistory.set([]);
  }

  private restoreEdits(snapshot: AudioEditsSnapshot): void {
    this.masterDb.set(snapshot.masterDb);
    this.gainRanges.set(cloneGainRanges(snapshot.gainRanges));
    this.rockDistortion.set(snapshot.rockDistortion);
    this.syncDistortionNode();
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  private audioPlayer(): HTMLAudioElement | null {
    return this.audioElement?.nativeElement ?? null;
  }

  private clearAudio(): void {
    this.audioLoadVersion++;
    this.stop();
    this.releaseAudioUrl();
    this.waveformPeaks.set([]);
    this.gainRanges.set([]);
    this.masterDb.set(0);
    this.rockDistortion.set(false);
    this.syncDistortionNode();
    this.selectedRange.set(null);
    this.undoHistory.set([]);
    this.redoHistory.set([]);
    this.duration.set(0);
    this.currentTime.set(0);
  }

  private releaseAudioUrl(): void {
    if (this.audioObjectUrl) {
      URL.revokeObjectURL(this.audioObjectUrl);
      this.audioObjectUrl = '';
    }
    this.audioUrl.set('');
  }
}
