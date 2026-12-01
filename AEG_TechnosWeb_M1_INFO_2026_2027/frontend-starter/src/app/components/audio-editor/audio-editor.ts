import {
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';
import { apiErrorMessage } from '../../shared/utils/api-error';

const TRACKS_PER_PAGE = 20;
const WAVEFORM_SAMPLE_COUNT = 1000;
const WAVEFORM_HEIGHT = 160;
const MIN_GAIN_DB = -24;
const MAX_GAIN_DB = 12;

interface GainRange {
  start: number;
  end: number;
  db: number;
  fadeIn: { start: number; end: number } | null;
  fadeOut: { start: number; end: number } | null;
}

interface GainAutomationEvent {
  time: number;
  value: number;
  type: 'set' | 'ramp';
}

interface AudioEditsSnapshot {
  masterDb: number;
  gainRanges: GainRange[];
}

interface RangeEditorDrag {
  pointerId: number;
  offsetX: number;
  offsetY: number;
  menuWidth: number;
  menuHeight: number;
}

interface WaveformDrag {
  startX: number;
  currentX: number;
}

@Component({
  imports: [RouterLink],
  templateUrl: './audio-editor.html',
  styleUrl: './audio-editor.css',
})
export class AudioEditorComponent implements OnDestroy {
  private readonly service = inject(TrackService);
  private audioLoadVersion = 0;
  private audioObjectUrl = '';
  private waveformCanvas?: HTMLCanvasElement;
  private audioContext?: AudioContext;
  private mediaSource?: MediaElementAudioSourceNode;
  private masterGain?: GainNode;
  private waveformDrag?: WaveformDrag;
  private ignoreNextWaveformClick = false;
  private masterDbEditStart?: AudioEditsSnapshot;
  private rangeEditorDrag?: RangeEditorDrag;

  @ViewChild('waveformCanvas')
  set waveformCanvasRef(ref: ElementRef<HTMLCanvasElement> | undefined) {
    this.waveformCanvas = ref?.nativeElement;
    this.drawWaveform();
  }

  readonly tracks = signal<Track[]>([]);
  readonly selectedTrackId = signal('');
  readonly selectedTrack = computed(
    () => this.tracks().find((track) => track.id === this.selectedTrackId()) ?? null,
  );
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly loading = signal(false);
  readonly emptyLibrary = signal(false);
  readonly error = signal('');
  readonly audioLoading = signal(false);
  readonly waveformLoading = signal(false);
  readonly audioError = signal('');
  readonly waveformError = signal('');
  readonly playbackError = signal('');
  readonly audioUrl = signal('');
  readonly waveformPeaks = signal<number[]>([]);
  readonly gainRanges = signal<GainRange[]>([]);
  readonly masterDb = signal(0);
  readonly selectedRange = signal<GainRange | null>(null);
  readonly rangeDbDraft = signal(0);
  readonly rangeFadeInDraft = signal(false);
  readonly rangeFadeOutDraft = signal(false);
  readonly rangeEditorPosition = signal<{ left: number; top: number } | null>(null);
  readonly isRangeEditorDragging = signal(false);
  private readonly undoHistory = signal<AudioEditsSnapshot[]>([]);
  private readonly redoHistory = signal<AudioEditsSnapshot[]>([]);
  readonly canUndo = computed(() => this.undoHistory().length > 0);
  readonly canRedo = computed(() => this.redoHistory().length > 0);
  readonly hasAudioEdits = computed(
    () => this.masterDb() !== 0 || this.gainRanges().length > 0,
  );
  readonly isPlaying = signal(false);
  readonly playbackRange = signal<{ start: number; end: number } | null>(null);
  readonly currentTime = signal(0);
  readonly duration = signal(0);
  readonly playbackPercent = computed(() =>
    this.duration() > 0 ? (this.currentTime() / this.duration()) * 100 : 0,
  );

  constructor() {
    this.load();
  }

  ngOnDestroy(): void {
    this.audioLoadVersion++;
    this.stop();
    this.releaseAudioUrl();
    this.mediaSource?.disconnect();
    this.masterGain?.disconnect();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      void this.audioContext.close().catch((error: unknown) => {
        console.error('[AudioEditor] Impossible de libérer le contexte audio', error);
      });
    }
  }

  load(page = this.page()): void {
    this.clearAudio();
    this.page.set(Math.max(1, page));
    this.loading.set(true);
    this.emptyLibrary.set(false);
    this.error.set('');

    this.service.list(this.page(), TRACKS_PER_PAGE).subscribe({
      next: (response) => {
        this.pages.set(Math.max(1, response.pages));
        if (this.page() > this.pages()) {
          this.load(this.pages());
          return;
        }

        this.tracks.set(response.items);
        this.emptyLibrary.set(response.total === 0);
        this.selectedTrackId.set('');
        this.loading.set(false);
      },
      error: (error: unknown) => {
        console.error('[AudioEditor] Impossible de charger la bibliothèque', error);
        this.loading.set(false);
        this.error.set(
          apiErrorMessage(error, 'Unable to load your audio library. Please try again.'),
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
    if (!trackId) {
      return;
    }

    const requestVersion = ++this.audioLoadVersion;
    this.audioLoading.set(true);
    this.audioError.set('');

    this.service.audio(trackId).subscribe({
      next: (blob) => {
        if (requestVersion !== this.audioLoadVersion) {
          return;
        }

        this.audioObjectUrl = URL.createObjectURL(blob);
        this.audioUrl.set(this.audioObjectUrl);
        this.audioLoading.set(false);
        this.waveformLoading.set(true);
        void this.createWaveform(blob, requestVersion);
      },
      error: (error: unknown) => {
        if (requestVersion !== this.audioLoadVersion) {
          return;
        }
        console.error('[AudioEditor] Impossible de charger la piste', error);
        this.audioLoading.set(false);
        this.audioError.set(
          apiErrorMessage(error, 'Unable to load this audio file. Please try again.'),
        );
      },
    });
  }

  async play(): Promise<void> {
    const player = this.audioPlayer();
    if (!player || !this.audioUrl()) {
      return;
    }

    this.playbackError.set('');
    try {
      this.ensureAudioGraph();
      if (this.audioContext?.state === 'suspended') {
        await this.audioContext.resume();
      }
      this.scheduleGainAutomation();
      await player.play();
    } catch (error) {
      console.error('[AudioEditor] Lecture impossible', error);
      this.playbackError.set('Unable to play this track in the current browser.');
    }
  }

  togglePlayback(): void {
    if (this.isPlaying()) {
      this.audioPlayer()?.pause();
      return;
    }

    const activeRange = this.playbackRange();
    const player = this.audioPlayer();
    if (
      activeRange &&
      player &&
      player.currentTime >= activeRange.start &&
      player.currentTime < activeRange.end
    ) {
      void this.play();
      return;
    }

    const selection = this.selectedRange();
    if (selection) {
      if (!player) {
        return;
      }
      this.playbackRange.set({ start: selection.start, end: selection.end });
      player.currentTime = selection.start;
      this.currentTime.set(selection.start);
      this.drawWaveform();
      void this.play();
      return;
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
    this.playbackError.set('');
    this.drawWaveform();
  }

  onTimeUpdate(event: Event): void {
    const player = event.target;
    if (!(player instanceof HTMLAudioElement)) {
      return;
    }
    const range = this.playbackRange();
    if (range && player.currentTime >= range.end) {
      this.finishPlaybackRange(range.end);
      return;
    }
    this.currentTime.set(player.currentTime);
    this.drawWaveform();
  }

  onMetadataLoaded(event: Event): void {
    const player = event.target;
    if (player instanceof HTMLAudioElement && Number.isFinite(player.duration)) {
      this.duration.set(player.duration);
    }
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
  }

  onAudioError(): void {
    if (this.audioUrl()) {
      this.audioError.set('The browser could not play this audio file.');
      this.isPlaying.set(false);
    }
  }

  @HostListener('document:click', ['$event'])
  deselectRangeOnOutsideClick(event: MouseEvent): void {
    const target = event.target;
    if (
      !(target instanceof Element) ||
      target.closest('.waveform, .range-gain-menu, .play-section')
    ) {
      return;
    }

    if (this.selectedRange()) {
      this.selectedRange.set(null);
      this.rangeEditorPosition.set(null);
      this.drawWaveform();
    }
  }

  seekFromWaveform(event: MouseEvent): void {
    if (this.ignoreNextWaveformClick) {
      this.ignoreNextWaveformClick = false;
      return;
    }
    const canvas = event.currentTarget;
    if (!(canvas instanceof HTMLCanvasElement) || this.duration() <= 0) {
      return;
    }

    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0) {
      return;
    }

    const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    const targetTime = ratio * this.duration();
    const playbackRange = this.playbackRange();
    if (playbackRange) {
      if (targetTime >= playbackRange.end) {
        this.finishPlaybackRange(playbackRange.end);
        return;
      }
      this.seekTo(Math.max(targetTime, playbackRange.start) / this.duration());
      return;
    }

    this.seekTo(ratio);
  }

  startRangeSelection(event: PointerEvent): void {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLCanvasElement)) {
      return;
    }
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || this.duration() <= 0) {
      return;
    }

    const x = Math.min(bounds.width, Math.max(0, event.clientX - bounds.left));
    this.waveformDrag = { startX: x, currentX: x };
    if (typeof canvas.setPointerCapture === 'function') {
      canvas.setPointerCapture(event.pointerId);
    }
  }

  updateRangeSelection(event: PointerEvent): void {
    if (!this.waveformDrag || !(event.currentTarget instanceof HTMLCanvasElement)) {
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    this.waveformDrag.currentX = Math.min(
      bounds.width,
      Math.max(0, event.clientX - bounds.left),
    );
    this.drawWaveform();
  }

  finishRangeSelection(event: PointerEvent): void {
    const drag = this.waveformDrag;
    this.waveformDrag = undefined;
    if (!drag || !(event.currentTarget instanceof HTMLCanvasElement)) {
      return;
    }

    if (Math.abs(drag.currentX - drag.startX) < 5) {
      this.drawWaveform();
      return;
    }

    const width = event.currentTarget.getBoundingClientRect().width;
    if (width <= 0) {
      return;
    }
    const start = (Math.min(drag.startX, drag.currentX) / width) * this.duration();
    const end = (Math.max(drag.startX, drag.currentX) / width) * this.duration();
    if (end <= start) {
      return;
    }

    const midpoint = (start + end) / 2;
    const activeRange = this.gainRanges().find(
      (range) => midpoint >= range.start && midpoint < range.end,
    );
    this.selectedRange.set({
      start,
      end,
      db: this.gainDbAt(midpoint) - this.masterDb(),
      fadeIn: activeRange?.fadeIn ?? null,
      fadeOut: activeRange?.fadeOut ?? null,
    });
    this.ignoreNextWaveformClick = true;
    this.drawWaveform();
  }

  cancelRangeSelection(): void {
    this.waveformDrag = undefined;
    this.drawWaveform();
  }

  openRangeEditor(event: MouseEvent): void {
    event.preventDefault();
    const range = this.selectedRange();
    if (!range) {
      return;
    }
    const left = Math.min(event.clientX, window.innerWidth - 300);
    const top = Math.min(event.clientY, window.innerHeight - 220);
    this.rangeDbDraft.set(range.db);
    this.rangeFadeInDraft.set(range.fadeIn !== null);
    this.rangeFadeOutDraft.set(range.fadeOut !== null);
    this.rangeEditorPosition.set({ left: Math.max(8, left), top: Math.max(8, top) });
  }

  startRangeEditorDrag(event: PointerEvent): void {
    const handle = event.currentTarget;
    if (event.button !== 0 || !(handle instanceof HTMLElement)) {
      return;
    }
    const menu = handle.closest('.range-gain-menu');
    if (!(menu instanceof HTMLElement)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounds = menu.getBoundingClientRect();
    this.rangeEditorDrag = {
      pointerId: event.pointerId,
      offsetX: event.clientX - bounds.left,
      offsetY: event.clientY - bounds.top,
      menuWidth: bounds.width,
      menuHeight: bounds.height,
    };
    this.isRangeEditorDragging.set(true);
  }

  @HostListener('document:pointermove', ['$event'])
  moveRangeEditor(event: PointerEvent): void {
    const drag = this.rangeEditorDrag;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const left = event.clientX - drag.offsetX;
    const top = event.clientY - drag.offsetY;
    this.rangeEditorPosition.set({
      left: Math.max(8, Math.min(left, window.innerWidth - drag.menuWidth - 8)),
      top: Math.max(8, Math.min(top, window.innerHeight - drag.menuHeight - 8)),
    });
  }

  @HostListener('document:pointerup', ['$event'])
  endRangeEditorDrag(event: PointerEvent): void {
    if (this.rangeEditorDrag?.pointerId !== event.pointerId) {
      return;
    }
    event.stopPropagation();
    this.rangeEditorDrag = undefined;
    this.isRangeEditorDragging.set(false);
  }

  @HostListener('document:pointercancel', ['$event'])
  cancelRangeEditorDrag(event: PointerEvent): void {
    this.endRangeEditorDrag(event);
  }

  updateMasterDb(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    this.masterDbEditStart ??= this.captureEdits();
    this.masterDb.set(Number(input.value));
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  beginMasterDbChange(): void {
    this.masterDbEditStart = this.captureEdits();
  }

  commitMasterDbChange(): void {
    const before = this.masterDbEditStart;
    this.masterDbEditStart = undefined;
    if (before) {
      this.recordEdit(before);
    }
  }

  updateRangeDb(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.rangeDbDraft.set(Number(input.value));
    }
  }

  updateRangeFadeIn(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.rangeFadeInDraft.set(input.checked);
    }
  }

  updateRangeFadeOut(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.rangeFadeOutDraft.set(input.checked);
    }
  }

  applyRangeEffects(): void {
    this.commitMasterDbChange();
    const selection = this.selectedRange();
    if (!selection) {
      return;
    }
    const before = this.captureEdits();
    const fadeInEnd = this.rangeFadeInDraft()
      ? this.rangeFadeOutDraft()
        ? selection.start + (selection.end - selection.start) / 2
        : selection.end
      : selection.start;
    const fadeOutStart = this.rangeFadeOutDraft()
      ? this.rangeFadeInDraft()
        ? selection.start + (selection.end - selection.start) / 2
        : selection.start
      : selection.end;
    const replacement: GainRange = {
      start: selection.start,
      end: selection.end,
      db: this.rangeDbDraft(),
      fadeIn: this.rangeFadeInDraft()
        ? { start: selection.start, end: fadeInEnd }
        : null,
      fadeOut: this.rangeFadeOutDraft()
        ? { start: fadeOutStart, end: selection.end }
        : null,
    };
    const preservedRanges = this.gainRanges().flatMap((range) => {
      if (range.end <= replacement.start || range.start >= replacement.end) {
        return [range];
      }
      const preserved: GainRange[] = [];
      if (range.start < replacement.start) {
        preserved.push({ ...range, end: replacement.start });
      }
      if (range.end > replacement.end) {
        preserved.push({ ...range, start: replacement.end });
      }
      return preserved;
    });

    if (replacement.db !== 0 || replacement.fadeIn || replacement.fadeOut) {
      preservedRanges.push(replacement);
    }
    this.gainRanges.set(preservedRanges.sort((a, b) => a.start - b.start));
    this.selectedRange.set(replacement);
    this.rangeDbDraft.set(replacement.db);
    this.rangeFadeInDraft.set(replacement.fadeIn !== null);
    this.rangeFadeOutDraft.set(replacement.fadeOut !== null);
    this.rangeEditorPosition.set(null);
    this.recordEdit(before);
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  closeRangeEditor(): void {
    this.rangeEditorPosition.set(null);
    this.rangeEditorDrag = undefined;
    this.isRangeEditorDragging.set(false);
  }

  resetAllEdits(): void {
    this.commitMasterDbChange();
    if (!this.hasAudioEdits()) {
      return;
    }
    const before = this.captureEdits();
    this.masterDb.set(0);
    this.gainRanges.set([]);
    this.recordEdit(before);
    this.syncSelectedRangeEffects();
    this.rangeEditorPosition.set(null);
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  undo(): void {
    this.commitMasterDbChange();
    const history = this.undoHistory();
    if (history.length === 0) {
      return;
    }
    this.redoHistory.update((redo) => [...redo, this.captureEdits()]);
    const previous = history[history.length - 1];
    this.undoHistory.set(history.slice(0, -1));
    this.restoreEdits(previous);
  }

  redo(): void {
    this.commitMasterDbChange();
    const history = this.redoHistory();
    if (history.length === 0) {
      return;
    }
    this.undoHistory.update((undo) => [...undo, this.captureEdits()]);
    const next = history[history.length - 1];
    this.redoHistory.set(history.slice(0, -1));
    this.restoreEdits(next);
  }

  formatDb(db: number): string {
    return `${db > 0 ? '+' : ''}${db} dB`;
  }

  seekWithKeyboard(event: KeyboardEvent): void {
    if (this.duration() <= 0) {
      return;
    }

    const step = event.shiftKey ? 10 : 1;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.seekTo((this.currentTime() - step) / this.duration());
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.seekTo((this.currentTime() + step) / this.duration());
    } else if (event.key === 'Home') {
      event.preventDefault();
      this.seekTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      this.seekTo(1);
    }
  }

  formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
      return '0:00';
    }

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  }

  private seekTo(ratio: number): void {
    const player = this.audioPlayer();
    if (!player || this.duration() <= 0) {
      return;
    }

    const targetTime = Math.min(1, Math.max(0, ratio)) * this.duration();
    const activeRange = this.playbackRange();
    if (activeRange && (targetTime < activeRange.start || targetTime >= activeRange.end)) {
      this.playbackRange.set(null);
    }
    player.currentTime = targetTime;
    this.currentTime.set(targetTime);
    this.drawWaveform();

    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  private finishPlaybackRange(end: number): void {
    const player = this.audioPlayer();
    this.playbackRange.set(null);
    if (player) {
      player.pause();
      player.currentTime = end;
    }
    this.currentTime.set(end);
    this.isPlaying.set(false);
    this.drawWaveform();
  }

  private async createWaveform(blob: Blob, requestVersion: number): Promise<void> {
    try {
      this.audioContext ??= new AudioContext();
      const buffer = await this.audioContext.decodeAudioData(await blob.arrayBuffer());
      if (requestVersion !== this.audioLoadVersion) {
        return;
      }

      this.duration.set(buffer.duration);
      this.waveformPeaks.set(this.extractPeaks(buffer));
      this.gainRanges.set([]);
      this.masterDb.set(0);
      this.selectedRange.set(null);
      this.waveformLoading.set(false);
      this.drawWaveform();
    } catch (error) {
      if (requestVersion === this.audioLoadVersion) {
        console.error('[AudioEditor] Impossible de générer la forme d’onde', error);
        this.waveformLoading.set(false);
        this.waveformError.set(
          'The audio loaded, but its waveform could not be generated by this browser.',
        );
      }
    }
  }

  private extractPeaks(buffer: AudioBuffer): number[] {
    const channelData = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
      buffer.getChannelData(channel),
    );
    const samplesPerPeak = Math.max(1, Math.ceil(buffer.length / WAVEFORM_SAMPLE_COUNT));
    const peaks: number[] = [];

    for (let start = 0; start < buffer.length; start += samplesPerPeak) {
      const end = Math.min(buffer.length, start + samplesPerPeak);
      let peak = 0;
      for (const channel of channelData) {
        for (let sample = start; sample < end; sample++) {
          peak = Math.max(peak, Math.abs(channel[sample]));
        }
      }
      peaks.push(peak);
    }

    return peaks;
  }

  private drawWaveform(): void {
    const canvas = this.waveformCanvas;
    const peaks = this.waveformPeaks();
    if (!canvas || peaks.length === 0) {
      return;
    }

    const bounds = canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.floor(bounds.width));
    const pixelRatio = window.devicePixelRatio || 1;
    canvas.width = Math.floor(cssWidth * pixelRatio);
    canvas.height = Math.floor(WAVEFORM_HEIGHT * pixelRatio);

    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, cssWidth, WAVEFORM_HEIGHT);
    const midline = WAVEFORM_HEIGHT / 2;
    const playedPeak = Math.floor(this.playbackPercent() * peaks.length / 100);
    const barWidth = cssWidth / peaks.length;

    const activeSelection = this.selectedRange();
    const progressRange = this.playbackRange() ?? activeSelection;
    peaks.forEach((peak, index) => {
      const time = ((index + 0.5) / peaks.length) * this.duration();
      const adjustedPeak = Math.min(1, peak * this.linearGainAt(time));
      const height = Math.max(2, adjustedPeak * (WAVEFORM_HEIGHT * 0.9));
      const isPlayed = progressRange
        ? time >= progressRange.start && time < Math.min(progressRange.end, this.currentTime())
        : index < playedPeak;
      context.fillStyle = isPlayed ? '#f0a54b' : '#32836d';
      context.fillRect(
        index * barWidth,
        midline - height / 2,
        Math.max(1, barWidth * 0.72),
        height,
      );
    });

    for (const range of this.gainRanges()) {
      context.fillStyle = 'rgba(24, 91, 73, 0.08)';
      context.fillRect(
        (range.start / this.duration()) * cssWidth,
        0,
        ((range.end - range.start) / this.duration()) * cssWidth,
        WAVEFORM_HEIGHT,
      );
    }
    if (activeSelection) {
      context.fillStyle = 'rgba(240, 165, 75, 0.22)';
      context.fillRect(
        (activeSelection.start / this.duration()) * cssWidth,
        0,
        ((activeSelection.end - activeSelection.start) / this.duration()) * cssWidth,
        WAVEFORM_HEIGHT,
      );
    }
    if (this.waveformDrag) {
      const start = Math.min(this.waveformDrag.startX, this.waveformDrag.currentX);
      const width = Math.abs(this.waveformDrag.currentX - this.waveformDrag.startX);
      context.fillStyle = 'rgba(240, 165, 75, 0.22)';
      context.fillRect(start, 0, width, WAVEFORM_HEIGHT);
    }
  }

  private gainDbAt(time: number): number {
    const range = this.gainRanges().find((item) => time >= item.start && time < item.end);
    return this.masterDb() + (range?.db ?? 0);
  }

  private linearGainAt(time: number): number {
    const range = this.gainRanges().find((item) => time >= item.start && time < item.end);
    let fade = 1;
    if (range?.fadeIn) {
      fade *= Math.min(
        1,
        Math.max(0, (time - range.fadeIn.start) / (range.fadeIn.end - range.fadeIn.start)),
      );
    }
    if (range?.fadeOut) {
      fade *= Math.min(
        1,
        Math.max(0, (range.fadeOut.end - time) / (range.fadeOut.end - range.fadeOut.start)),
      );
    }
    return this.dbToLinear(this.gainDbAt(time)) * fade;
  }

  private dbToLinear(db: number): number {
    return Math.pow(10, db / 20);
  }

  private captureEdits(): AudioEditsSnapshot {
    return {
      masterDb: this.masterDb(),
      gainRanges: this.gainRanges().map((range) => ({
        ...range,
        fadeIn: range.fadeIn ? { ...range.fadeIn } : null,
        fadeOut: range.fadeOut ? { ...range.fadeOut } : null,
      })),
    };
  }

  private recordEdit(before: AudioEditsSnapshot): void {
    const after = this.captureEdits();
    if (
      before.masterDb === after.masterDb &&
      JSON.stringify(before.gainRanges) === JSON.stringify(after.gainRanges)
    ) {
      return;
    }
    this.undoHistory.update((history) => [...history, before]);
    this.redoHistory.set([]);
  }

  private restoreEdits(snapshot: AudioEditsSnapshot): void {
    this.masterDb.set(snapshot.masterDb);
    this.gainRanges.set(
      snapshot.gainRanges.map((range) => ({
        ...range,
        fadeIn: range.fadeIn ? { ...range.fadeIn } : null,
        fadeOut: range.fadeOut ? { ...range.fadeOut } : null,
      })),
    );
    this.syncSelectedRangeEffects();
    this.drawWaveform();
    if (this.isPlaying()) {
      this.scheduleGainAutomation();
    }
  }

  private syncSelectedRangeEffects(): void {
    const selection = this.selectedRange();
    if (!selection) {
      return;
    }
    const midpoint = (selection.start + selection.end) / 2;
    const range = this.gainRanges().find(
      (item) => midpoint >= item.start && midpoint < item.end,
    );
    this.selectedRange.set({
      ...selection,
      db: range?.db ?? 0,
      fadeIn: range?.fadeIn ?? null,
      fadeOut: range?.fadeOut ?? null,
    });
    this.rangeDbDraft.set(range?.db ?? 0);
    this.rangeFadeInDraft.set(range?.fadeIn !== null && range?.fadeIn !== undefined);
    this.rangeFadeOutDraft.set(range?.fadeOut !== null && range?.fadeOut !== undefined);
  }

  private ensureAudioGraph(): void {
    const player = this.audioPlayer();
    if (!player) {
      throw new Error('Audio player is not available.');
    }
    this.audioContext ??= new AudioContext();
    if (this.masterGain) {
      return;
    }

    this.mediaSource = this.audioContext.createMediaElementSource(player);
    this.masterGain = this.audioContext.createGain();
    this.mediaSource.connect(this.masterGain);
    this.masterGain.connect(this.audioContext.destination);
  }

  private scheduleGainAutomation(): void {
    const player = this.audioPlayer();
    const context = this.audioContext;
    const gain = this.masterGain?.gain;
    if (!player || !context || !gain) {
      return;
    }

    const startTime = player.currentTime;
    const contextTime = context.currentTime;
    gain.cancelScheduledValues(contextTime);
    gain.setValueAtTime(this.linearGainAt(startTime), contextTime);

    const events: GainAutomationEvent[] = [];
    for (const range of this.gainRanges()) {
      if (range.fadeIn) {
        events.push(
          { time: range.fadeIn.start, value: 0, type: 'set' },
          {
            time: range.fadeIn.end,
            value: this.dbToLinear(this.masterDb() + range.db),
            type: 'ramp',
          },
        );
      }
      if (range.fadeOut) {
        events.push(
          {
            time: range.fadeOut.start,
            value: this.dbToLinear(this.gainDbAt(range.fadeOut.start)),
            type: 'ramp',
          },
          { time: range.fadeOut.end, value: 0, type: 'ramp' },
        );
      }
      if (range.fadeIn || range.fadeOut) {
        events.push({
          time: range.end + 0.01,
          value: this.dbToLinear(this.masterDb()),
          type: 'ramp',
        });
      } else {
        events.push(
          {
            time: range.start + 0.01,
            value: this.dbToLinear(this.gainDbAt(range.start)),
            type: 'ramp',
          },
          {
            time: range.end + 0.01,
            value: this.dbToLinear(this.gainDbAt(range.end)),
            type: 'ramp',
          },
        );
      }
    }

    events
      .filter((event) => event.time > startTime && event.time <= this.duration() + 0.01)
      .sort((a, b) => a.time - b.time)
      .forEach((event) => {
        const scheduledTime = contextTime + (event.time - startTime);
        if (event.type === 'set') {
          gain.setValueAtTime(event.value, scheduledTime);
        } else {
          gain.linearRampToValueAtTime(event.value, scheduledTime);
        }
      });
  }

  private audioPlayer(): HTMLAudioElement | null {
    return this.audioElement?.nativeElement ?? null;
  }

  @ViewChild('audioPlayer')
  private audioElement?: ElementRef<HTMLAudioElement>;

  private clearAudio(): void {
    this.audioLoadVersion++;
    this.stop();
    this.releaseAudioUrl();
    this.audioLoading.set(false);
    this.waveformLoading.set(false);
    this.audioError.set('');
    this.waveformError.set('');
    this.waveformPeaks.set([]);
    this.gainRanges.set([]);
    this.masterDb.set(0);
    this.selectedRange.set(null);
    this.rangeDbDraft.set(0);
    this.rangeFadeInDraft.set(false);
    this.rangeFadeOutDraft.set(false);
    this.rangeEditorPosition.set(null);
    this.masterDbEditStart = undefined;
    this.undoHistory.set([]);
    this.redoHistory.set([]);
    this.duration.set(0);
    this.playbackRange.set(null);
    this.currentTime.set(0);
  }

  private releaseAudioUrl(): void {
    if (this.audioObjectUrl) {
      URL.revokeObjectURL(this.audioObjectUrl);
      this.audioObjectUrl = '';
    }
    this.audioUrl.set('');
    const player = this.audioPlayer();
    if (player) {
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
  }
}
