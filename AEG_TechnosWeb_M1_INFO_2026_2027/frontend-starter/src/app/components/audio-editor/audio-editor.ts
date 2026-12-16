import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  buildGainAutomationEvents,
  createDistortionCurve,
  extractWaveformPeaks,
  gainDbAt,
  linearGainAt,
  mergeGainRange,
} from '../../shared/audio/audio-automation';
import { encodeAudioBufferAsWav } from '../../shared/audio/audio-wav-encoder';
import {
  AudioEditsSnapshot,
  cloneGainRanges,
  GainRange,
  MAX_GAIN_DB,
  MIN_GAIN_DB,
  PlaybackRange,
  TRACKS_PER_PAGE,
  WAVEFORM_HEIGHT,
  WaveformDrag,
} from '../../shared/audio/audio-editor.models';
import { renderWaveformCanvas } from '../../shared/audio/audio-waveform-renderer';
import { Track } from '../../shared/models/track.model';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LanguageService } from '../../shared/services/language.service';
import { TrackService } from '../../shared/services/track.service';
import { apiErrorMessage } from '../../shared/utils/api-error';

interface RangeEditorDrag {
  pointerId: number;
  offsetX: number;
  offsetY: number;
  menuWidth: number;
  menuHeight: number;
}

@Component({
  imports: [RouterLink, TranslatePipe],
  templateUrl: './audio-editor.html',
  styleUrl: './audio-editor.css',
})
export class AudioEditorComponent implements OnDestroy {
  private readonly service = inject(TrackService);
  private readonly language = inject(LanguageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private audioLoadVersion = 0;
  private libraryLoadVersion = 0;
  private audioObjectUrl = '';
  private waveformCanvas?: HTMLCanvasElement;
  private waveformResizeObserver?: ResizeObserver;
  private audioContext?: AudioContext;
  private decodedAudioBuffer?: AudioBuffer;
  private mediaSource?: MediaElementAudioSourceNode;
  private distortionNode?: WaveShaperNode;
  private masterGain?: GainNode;
  private waveformDrag?: WaveformDrag;
  private ignoreNextWaveformClick = false;
  private masterDbEditStart?: AudioEditsSnapshot;
  private rangeEditorDrag?: RangeEditorDrag;
  private initialTrackId = '';

  private readonly handleDocumentPointerMove = (event: PointerEvent): void => {
    this.moveRangeEditor(event);
  };
  private readonly handleDocumentPointerUp = (event: PointerEvent): void => {
    this.endRangeEditorDrag(event);
  };
  private readonly handleDocumentPointerCancel = (event: PointerEvent): void => {
    this.cancelRangeEditorDrag(event);
  };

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
  readonly instructionsOpen = signal(false);
  readonly saveDialogOpen = signal(false);
  readonly saveMode = signal<'replace' | 'separate'>('separate');
  readonly editedTrackTitle = signal('');
  readonly editedTrackCover = signal<File | null>(null);
  readonly savingAudio = signal(false);
  readonly saveError = signal('');
  readonly saveSuccess = signal('');
  readonly audioUrl = signal('');
  readonly waveformPeaks = signal<number[]>([]);
  readonly gainRanges = signal<GainRange[]>([]);
  readonly masterDb = signal(0);
  readonly rockDistortion = signal(false);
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
    () => this.masterDb() !== 0 || this.gainRanges().length > 0 || this.rockDistortion(),
  );
  readonly isPlaying = signal(false);
  readonly playbackRange = signal<PlaybackRange | null>(null);
  readonly currentTime = signal(0);
  readonly duration = signal(0);
  readonly playbackPercent = computed(() =>
    this.duration() > 0 ? (this.currentTime() / this.duration()) * 100 : 0,
  );

  constructor() {
    this.initialTrackId = this.route.snapshot?.queryParamMap?.get('trackId') ?? '';
    this.load();
  }

  ngOnDestroy(): void {
    this.audioLoadVersion++;
    this.libraryLoadVersion++;
    this.detachRangeDragListeners();
    this.waveformResizeObserver?.disconnect();
    this.stop();
    this.releaseAudioUrl();
    this.mediaSource?.disconnect();
    this.distortionNode?.disconnect();
    this.masterGain?.disconnect();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      void this.audioContext.close().catch((error: unknown) => {
        console.error('[AudioEditor] Impossible de libérer le contexte audio', error);
      });
    }
  }

  load(page = this.page()): void {
    const loadVersion = ++this.libraryLoadVersion;
    this.clearAudio();
    this.page.set(Math.max(1, page));
    this.loading.set(true);
    this.emptyLibrary.set(false);
    this.error.set('');

    this.service
      .list(this.page(), TRACKS_PER_PAGE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (loadVersion !== this.libraryLoadVersion) {
            return;
          }
          this.pages.set(Math.max(1, response.pages));
          if (this.page() > this.pages()) {
            this.load(this.pages());
            return;
          }

          this.tracks.set(response.items);
          this.emptyLibrary.set(response.total === 0);
          this.selectedTrackId.set('');
          this.loading.set(false);

          if (this.initialTrackId && response.items.some((t) => t.id === this.initialTrackId)) {
            const targetId = this.initialTrackId;
            this.initialTrackId = '';
            this.selectTrackById(targetId);
          }
        },
        error: (error: unknown) => {
          if (loadVersion !== this.libraryLoadVersion) {
            return;
          }
          console.error('[AudioEditor] Impossible de charger la bibliothèque', error);
          this.loading.set(false);
          this.error.set(
            this.language.translate(
              apiErrorMessage(error, 'Unable to load your audio library. Please try again.'),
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
    if (!trackId) {
      return;
    }

    const requestVersion = ++this.audioLoadVersion;
    this.audioLoading.set(true);
    this.audioError.set('');

    this.service
      .audio(trackId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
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
            this.language.translate(
              apiErrorMessage(error, 'Unable to load this audio file. Please try again.'),
            ),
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
      this.playbackError.set(
        this.language.translate('Unable to play this track in the current browser.'),
      );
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
    this.drawWaveform();
  }

  onAudioError(): void {
    if (this.audioUrl()) {
      this.audioError.set(this.language.translate('The browser could not play this audio file.'));
      this.isPlaying.set(false);
    }
  }

  @HostListener('document:click', ['$event'])
  deselectRangeOnOutsideClick(event: MouseEvent): void {
    const target = event.target;
    if (
      !(target instanceof Element) ||
      target.closest('.waveform, .range-gain-menu, .selection-toolbar, .play-section')
    ) {
      return;
    }

    if (this.selectedRange()) {
      this.clearSelection();
    }
  }

  clearSelection(): void {
    this.selectedRange.set(null);
    this.rangeEditorPosition.set(null);
    this.detachRangeDragListeners();
    this.drawWaveform();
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
      db: gainDbAt(midpoint, this.masterDb(), this.gainRanges()) - this.masterDb(),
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
    this.attachRangeDragListeners();
  }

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

  endRangeEditorDrag(event: PointerEvent): void {
    if (this.rangeEditorDrag?.pointerId !== event.pointerId) {
      return;
    }
    event.stopPropagation();
    this.rangeEditorDrag = undefined;
    this.isRangeEditorDragging.set(false);
    this.detachRangeDragListeners();
  }

  cancelRangeEditorDrag(event: PointerEvent): void {
    this.endRangeEditorDrag(event);
  }

  private attachRangeDragListeners(): void {
    document.addEventListener('pointermove', this.handleDocumentPointerMove);
    document.addEventListener('pointerup', this.handleDocumentPointerUp);
    document.addEventListener('pointercancel', this.handleDocumentPointerCancel);
  }

  private detachRangeDragListeners(): void {
    document.removeEventListener('pointermove', this.handleDocumentPointerMove);
    document.removeEventListener('pointerup', this.handleDocumentPointerUp);
    document.removeEventListener('pointercancel', this.handleDocumentPointerCancel);
  }

  toggleRockDistortion(): void {
    this.setRockDistortion(!this.rockDistortion());
  }

  toggleInstructions(): void {
    this.instructionsOpen.update((open) => !open);
  }

  openSaveDialog(): void {
    const track = this.selectedTrack();
    if (!track || !this.decodedAudioBuffer) {
      return;
    }

    this.saveMode.set('separate');
    this.editedTrackTitle.set(`${track.title} ${this.language.translate('(edited)')}`);
    this.editedTrackCover.set(null);
    this.saveError.set('');
    this.saveSuccess.set('');
    this.saveDialogOpen.set(true);
  }

  closeSaveDialog(): void {
    if (!this.savingAudio()) {
      this.saveDialogOpen.set(false);
      this.saveError.set('');
    }
  }

  updateSaveMode(event: Event): void {
    const input = event.target;
    if (
      input instanceof HTMLInputElement &&
      (input.value === 'replace' || input.value === 'separate')
    ) {
      this.saveMode.set(input.value);
      this.saveError.set('');
    }
  }

  updateEditedTrackTitle(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.editedTrackTitle.set(input.value);
    }
  }

  updateEditedTrackCover(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.editedTrackCover.set(input.files?.[0] ?? null);
    }
  }

  saveEditedAudio(): void {
    if (this.savingAudio()) {
      return;
    }

    const track = this.selectedTrack();
    if (!track || !this.decodedAudioBuffer) {
      this.saveError.set(this.language.translate('Load an audio track before saving edits.'));
      return;
    }

    const mode = this.saveMode();
    const title = mode === 'replace' ? track.title : this.editedTrackTitle().trim();
    if (mode === 'separate' && !title) {
      this.saveError.set(this.language.translate('Enter a name for the new audio file.'));
      return;
    }

    this.commitMasterDbChange();
    this.saveError.set('');
    this.savingAudio.set(true);

    void this.createEditedWavFile(title)
      .then((file) => {
        if (mode === 'replace') {
          this.service
            .replaceAudio(track.id, file)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (updatedTrack) => {
                this.tracks.update((tracks) =>
                  tracks.map((item) => (item.id === updatedTrack.id ? updatedTrack : item)),
                );
                this.completeAudioSave('Editted audio successfully saved on the original file');
                this.selectTrackById(updatedTrack.id);
              },
              error: (error: unknown) =>
                this.reportAudioSaveError(error, 'Could not replace the original audio file.'),
            });
          return;
        }

        this.service
          .upload(file, title, this.editedTrackCover() ?? undefined)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (event) => {
              if (event.type !== HttpEventType.Response) {
                return;
              }
              if (!event.body) {
                this.reportAudioSaveError(
                  new Error('The server did not return the saved audio file.'),
                  'Could not create the new audio file.',
                );
                return;
              }

              this.completeAudioSave('New audio file successfully created');
              this.load(1);
            },
            error: (error: unknown) =>
              this.reportAudioSaveError(error, 'Could not create the new audio file.'),
          });
      })
      .catch((error: unknown) =>
        this.reportAudioSaveError(error, 'Could not render the edited audio as WAV.'),
      );
  }

  setRockDistortion(enabled: boolean): void {
    this.commitMasterDbChange();
    if (this.rockDistortion() === enabled) {
      return;
    }
    const before = this.captureEdits();
    this.rockDistortion.set(enabled);
    this.syncDistortionNode();
    this.recordEdit(before);
    this.drawWaveform();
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

    this.gainRanges.set(mergeGainRange(this.gainRanges(), replacement));
    this.selectedRange.set(replacement);
    this.rangeDbDraft.set(replacement.db);
    this.rangeFadeInDraft.set(replacement.fadeIn !== null);
    this.rangeFadeOutDraft.set(replacement.fadeOut !== null);
    this.rangeEditorPosition.set(null);
    this.detachRangeDragListeners();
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
    this.detachRangeDragListeners();
  }

  resetAllEdits(): void {
    this.commitMasterDbChange();
    if (!this.hasAudioEdits()) {
      return;
    }
    const before = this.captureEdits();
    this.masterDb.set(0);
    this.gainRanges.set([]);
    this.rockDistortion.set(false);
    this.syncDistortionNode();
    this.recordEdit(before);
    this.syncSelectedRangeEffects();
    this.rangeEditorPosition.set(null);
    this.detachRangeDragListeners();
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

      this.decodedAudioBuffer = buffer;
      this.duration.set(buffer.duration);
      this.waveformPeaks.set(extractWaveformPeaks(buffer));
      this.gainRanges.set([]);
      this.masterDb.set(0);
      this.rockDistortion.set(false);
      this.syncDistortionNode();
      this.selectedRange.set(null);
      this.waveformLoading.set(false);
      this.drawWaveform();
    } catch (error) {
      if (requestVersion === this.audioLoadVersion) {
        console.error('[AudioEditor] Impossible de générer la forme d’onde', error);
        this.waveformLoading.set(false);
        this.waveformError.set(
          this.language.translate(
            'The audio loaded, but its waveform could not be generated by this browser.',
          ),
        );
      }
    }
  }

  private async createEditedWavFile(title: string): Promise<File> {
    const sourceBuffer = this.decodedAudioBuffer;
    const OfflineAudioContextConstructor = globalThis.OfflineAudioContext;
    if (!sourceBuffer) {
      throw new Error('The selected audio is not ready to export.');
    }
    if (!OfflineAudioContextConstructor) {
      throw new Error('This browser does not support rendering edited audio.');
    }

    const renderingContext = new OfflineAudioContextConstructor({
      numberOfChannels: sourceBuffer.numberOfChannels,
      length: sourceBuffer.length,
      sampleRate: sourceBuffer.sampleRate,
    });
    const source = renderingContext.createBufferSource();
    source.buffer = sourceBuffer;

    let outputNode: AudioNode = source;
    if (this.rockDistortion()) {
      const distortion = renderingContext.createWaveShaper();
      distortion.curve = createDistortionCurve(70);
      distortion.oversample = '4x';
      source.connect(distortion);
      outputNode = distortion;
    }

    const gainNode = renderingContext.createGain();
    const masterDb = this.masterDb();
    const gainRanges = this.gainRanges();
    gainNode.gain.setValueAtTime(linearGainAt(0, masterDb, gainRanges), 0);
    for (const event of buildGainAutomationEvents(
      masterDb,
      gainRanges,
      0,
      sourceBuffer.duration,
    )) {
      if (event.type === 'set') {
        gainNode.gain.setValueAtTime(event.value, event.time);
      } else {
        gainNode.gain.linearRampToValueAtTime(event.value, event.time);
      }
    }

    outputNode.connect(gainNode);
    gainNode.connect(renderingContext.destination);
    source.start(0);

    const renderedBuffer = await renderingContext.startRendering();
    const wavBlob = encodeAudioBufferAsWav(renderedBuffer);
    const safeTitle =
      title
        .trim()
        .replace(/[\\/:*?"<>|]/g, '-')
        .replace(/\s+/g, ' ')
        .replace(/[. ]+$/g, '') || 'edited-audio';
    return new File([wavBlob], `${safeTitle}.wav`, { type: 'audio/wav' });
  }

  private completeAudioSave(message: string): void {
    this.savingAudio.set(false);
    this.saveDialogOpen.set(false);
    this.saveError.set('');
    this.saveSuccess.set(this.language.translate(message));
    this.editedTrackCover.set(null);
  }

  private reportAudioSaveError(error: unknown, fallback: string): void {
    console.error('[AudioEditor] Saving edited audio failed', error);
    this.savingAudio.set(false);
    const message =
      error instanceof HttpErrorResponse
        ? apiErrorMessage(error, fallback)
        : error instanceof Error
          ? error.message
          : fallback;
    this.saveError.set(this.language.translate(message));
  }

  private drawWaveform(): void {
    const canvas = this.waveformCanvas;
    if (!canvas) {
      return;
    }
    renderWaveformCanvas(canvas, {
      peaks: this.waveformPeaks(),
      duration: this.duration(),
      currentTime: this.currentTime(),
      playbackPercent: this.playbackPercent(),
      masterDb: this.masterDb(),
      gainRanges: this.gainRanges(),
      selectedRange: this.selectedRange(),
      playbackRange: this.playbackRange(),
      waveformDrag: this.waveformDrag,
      rockDistortion: this.rockDistortion(),
    });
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
    if (!this.distortionNode) {
      return;
    }
    this.distortionNode.curve = this.rockDistortion() ? createDistortionCurve(70) : null;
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

  private audioPlayer(): HTMLAudioElement | null {
    return this.audioElement?.nativeElement ?? null;
  }

  @ViewChild('audioPlayer')
  private audioElement?: ElementRef<HTMLAudioElement>;

  private clearAudio(): void {
    this.audioLoadVersion++;
    this.decodedAudioBuffer = undefined;
    this.stop();
    this.releaseAudioUrl();
    this.audioLoading.set(false);
    this.waveformLoading.set(false);
    this.audioError.set('');
    this.waveformError.set('');
    this.waveformPeaks.set([]);
    this.gainRanges.set([]);
    this.masterDb.set(0);
    this.rockDistortion.set(false);
    this.syncDistortionNode();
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
