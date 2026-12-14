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
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { GestureEffectsOverlay } from '../../shared/hand-control/gestureEffectsOverlay';
import { HandControlService } from '../../shared/hand-control/hand-control.service';
import { RockShaderEffect } from '../../shared/hand-control/rockShaderEffect';
import { HandTracker } from '../../shared/hand-control/tracker';
import type { FrameData, GestureActionBindings } from '../../shared/hand-control/types';
import { Track } from '../../shared/models/track.model';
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
  private waveformCanvas?: HTMLCanvasElement;
  private waveformResizeObserver?: ResizeObserver;
  private rockShader: RockShaderEffect | null = null;
  private readonly effectsOverlay = new GestureEffectsOverlay();
  private activeRockHands = new Set<number>();
  private volumeDbAccumulator = 0;
  private volumeSessionStartSnapshot: AudioEditsSnapshot | null = null;
  private initialTrackId = '';

  @ViewChild('audioPlayer')
  private audioElement?: ElementRef<HTMLAudioElement>;

  @ViewChild('webcamVideo')
  private webcamVideoRef?: ElementRef<HTMLVideoElement>;

  @ViewChild('overlayCanvas')
  private overlayCanvasRef?: ElementRef<HTMLCanvasElement>;

  @ViewChild('rockShaderCanvas')
  private rockShaderCanvasRef?: ElementRef<HTMLCanvasElement>;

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
  readonly lastGestureAction = signal(this.language.translate('Waiting for a gesture…'));
  readonly revertAllProgress = signal(0);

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
    this.stopCamera();
    this.waveformResizeObserver?.disconnect();
    this.stop();
    this.releaseAudioUrl();
    this.mediaSource?.disconnect();
    this.distortionNode?.disconnect();
    this.masterGain?.disconnect();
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
            this.language.translate(
              apiErrorMessage(err, 'Unable to load your audio library.'),
            ),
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
          this.audioError.set(
            this.language.translate(apiErrorMessage(err, 'Unable to load this audio file.')),
          );
        },
      });
  }

  async toggleCamera(): Promise<void> {
    if (this.handControl.isRunning()) {
      this.stopCamera();
      return;
    }

    const video = this.webcamVideoRef?.nativeElement;
    if (!video) return;

    const shaderCanvas = this.rockShaderCanvasRef?.nativeElement;
    if (shaderCanvas) {
      this.rockShader?.dispose();
      this.rockShader = new RockShaderEffect(shaderCanvas);
    }

    const bindings = this.buildGestureBindings();
    try {
      await this.handControl.start(
        video,
        bindings,
        (frame) => this.renderCameraOverlay(frame),
        {
          analyzer: {
            deadzoneThreshold: 0.028,
            poseActivateFrames: 6,
            poseReleaseFrames: 4,
            rockHornsActivateFrames: 6,
            undoActivateFrames: 8,
          },
        },
      );
      this.lastGestureAction.set(
        this.language.translate('Camera active — hold a gesture for ~0.3 s to trigger'),
      );
    } catch {
      this.rockShader?.dispose();
      this.rockShader = null;
    }
  }

  stopCamera(): void {
    this.handControl.stop();
    this.activeRockHands.clear();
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
      this.playbackError.set(
        this.language.translate(
          'Playback is unavailable in this browser (click once to allow audio).',
        ),
      );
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

    const stepSeconds = normalizedDelta * Math.min(18, Math.max(6, dur * 0.1));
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

  private buildGestureBindings(): GestureActionBindings {
    return {
      guard: {
        discreteCooldownMs: 1300,
        sessionReleaseCooldownMs: 900,
        revertAllCooldownMs: 2000,
        undoGraceMs: 320,
        fadeMinDelta: 0.14,
      },
      onPlayPause: (ev) => {
        this.togglePlayback();
        this.effectsOverlay.triggerPlayPause(ev.timestamp);
        this.lastGestureAction.set(
          this.language.translate(this.isPlaying() ? '✊ Play' : '✊ Pause'),
        );
      },
      onSelectionChange: (sel) => {
        this.setSelectionNormalized(sel.left, sel.right);
        this.effectsOverlay.setSelection(sel.left, sel.right, sel.isJoined);
        this.lastGestureAction.set(
          `${this.language.translate('🤏🤏 Selection:')} ${this.formatTime(sel.left * this.duration())} – ${this.formatTime(sel.right * this.duration())}`,
        );
      },
      onSelectionClear: (ev) => {
        this.clearSelection();
        this.effectsOverlay.clearActiveSelection();
        const centerX = ev.selectionBounds
          ? (ev.selectionBounds[0] + ev.selectionBounds[1]) / 2
          : 0.5;
        this.effectsOverlay.triggerSelectionClear(centerX, ev.timestamp);
        this.lastGestureAction.set(this.language.translate('🤏🤏 Selection cleared'));
      },
      onDualPinchEnd: () => {
        this.effectsOverlay.clearActiveSelection();
      },
      onVolumeChange: (vol) => {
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
          this.lastGestureAction.set(
            `${this.language.translate('🤏↕ Volume:')} ${this.formatDb(this.selectedRange()?.db ?? this.masterDb())}`,
          );
        }
      },
      onPinchEnd: () => {
        this.volumeDbAccumulator = 0;
        if (this.volumeSessionStartSnapshot) {
          this.recordEdit(this.volumeSessionStartSnapshot);
          this.volumeSessionStartSnapshot = null;
        }
      },
      onFadeIn: (ev) => {
        this.applyQuickFade('in');
        this.effectsOverlay.triggerFadeIn(ev.timestamp);
        this.lastGestureAction.set(this.language.translate('☝️→ Fade in applied'));
      },
      onFadeOut: (ev) => {
        this.applyQuickFade('out');
        this.effectsOverlay.triggerFadeOut(ev.timestamp);
        this.lastGestureAction.set(this.language.translate('☝️← Fade out applied'));
      },
      onScrub: (ev) => {
        this.scrubBy(ev.delta);
        this.effectsOverlay.triggerScrub(ev.direction, 0.5, ev.timestamp);
        this.lastGestureAction.set(
          `${this.language.translate('✌️↔ Scrub:')} ${this.formatTime(this.currentTime())}`,
        );
      },
      onRockHornsStart: (ev) => {
        this.activeRockHands.add(ev.handIndex);
        this.rockShader?.setTargetIntensity(this.activeRockHands.size >= 2 ? 1.3 : 1.0);
        this.setRockDistortion(true);
        this.lastGestureAction.set(this.language.translate('🤘 ROCK mode — distortion on!'));
      },
      onRockHornsEnd: (ev) => {
        this.activeRockHands.delete(ev.handIndex);
        if (this.activeRockHands.size === 0) {
          this.rockShader?.setTargetIntensity(0);
          this.setRockDistortion(false);
          this.lastGestureAction.set(this.language.translate('🤘 ROCK mode released'));
        } else {
          this.rockShader?.setTargetIntensity(1.0);
        }
      },
      onUndo: (ev) => {
        this.undo();
        this.effectsOverlay.triggerUndo(ev.timestamp);
        this.lastGestureAction.set(this.language.translate('👎 Undo'));
      },
      onRedo: (ev) => {
        this.redo();
        this.effectsOverlay.triggerRedo(ev.timestamp);
        this.lastGestureAction.set(this.language.translate('👍 Redo'));
      },
      onRevertAllProgress: (progress) => {
        this.revertAllProgress.set(progress);
        this.effectsOverlay.setRevertProgress(progress);
      },
      onRevertAll: (ev) => {
        this.resetAllEdits();
        this.revertAllProgress.set(0);
        this.effectsOverlay.setRevertProgress(0);
        this.effectsOverlay.triggerRevertConfirm(ev.timestamp);
        this.lastGestureAction.set(
          this.language.translate('👎👎 All changes reverted!'),
        );
      },
    };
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
    });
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
    this.masterGain.connect(this.audioContext.destination);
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
