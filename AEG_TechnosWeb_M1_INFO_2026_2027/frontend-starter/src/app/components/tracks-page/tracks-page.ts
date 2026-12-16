import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Track } from '../../shared/models/track.model';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LanguageService } from '../../shared/services/language.service';
import { TrackService } from '../../shared/services/track.service';
import { apiErrorMessage } from '../../shared/utils/api-error';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const ALLOWED_COVER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
]);

@Component({
  imports: [MatSnackBarModule, ReactiveFormsModule, RouterLink, TranslatePipe],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent implements OnDestroy {
  private readonly service = inject(TrackService);
  private readonly language = inject(LanguageService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly sizeFormatter = new Intl.NumberFormat(this.language.locale(), {
    maximumFractionDigits: 1,
  });
  private readonly dateFormatter = new Intl.DateTimeFormat(this.language.locale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  readonly tracks = signal<Track[]>([]);
  readonly coverUrls = signal<Record<string, string>>({});
  readonly titleFilter = signal('');
  readonly visibleTracks = computed(() => {
    const query = this.titleFilter().trim().toLocaleLowerCase();
    return query
      ? this.tracks().filter((track) => track.title.toLocaleLowerCase().includes(query))
      : this.tracks();
  });
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly uploadLoading = signal(false);
  readonly uploadProgress = signal(0);
  readonly uploadError = signal('');
  readonly uploadSuccess = signal('');
  readonly editorOpening = signal(false);
  readonly currentTrackTitle = signal('');
  readonly audioError = signal('');
  readonly deletingTrackId = signal<string | null>(null);
  readonly audioUrl = signal('');
  readonly isDraggingAudio = signal(false);
  readonly selectedFileName = signal('');
  readonly title = new FormControl('', { nonNullable: true });
  private fileInput?: HTMLInputElement;
  private coverInput?: HTMLInputElement;
  private coverLoadVersion = 0;
  private audioLoadVersion = 0;
  private playingTrackId = '';
  file?: File;
  coverFile?: File;

  constructor() {
    this.load();
  }

  choose(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) {
      return;
    }

    this.fileInput = event.target;
    this.selectAudioFile(event.target.files?.[0], event.target);
  }

  onAudioDragOver(event: DragEvent): void {
    event.preventDefault();
    if (!this.uploadLoading()) {
      this.isDraggingAudio.set(true);
    }
  }

  onAudioDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.isDraggingAudio.set(false);
  }

  onAudioDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDraggingAudio.set(false);
    if (this.uploadLoading()) {
      return;
    }
    const dropped = event.dataTransfer?.files?.[0];
    this.selectAudioFile(dropped);
  }

  private selectAudioFile(nextFile: File | undefined, input?: HTMLInputElement): void {
    this.file = nextFile;
    this.selectedFileName.set(nextFile?.name ?? '');
    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (this.file) {
      const validationError = this.validateFile(this.file);
      if (validationError) {
        this.file = undefined;
        this.selectedFileName.set('');
        if (input) input.value = '';
        this.uploadError.set(validationError);
      } else if (!this.title.value.trim()) {
        this.title.setValue(this.file.name.replace(/\.[^.]+$/, ''));
      }
    }

    console.debug('[TracksPage] Fichier sélectionné', this.file?.name);
  }

  chooseCover(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) {
      return;
    }

    this.coverInput = event.target;
    this.coverFile = event.target.files?.[0];
    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (this.coverFile) {
      const validationError = this.validateCover(this.coverFile);
      if (validationError) {
        this.coverFile = undefined;
        event.target.value = '';
        this.uploadError.set(validationError);
      }
    }
  }

  load(): void {
    const requestVersion = ++this.coverLoadVersion;
    this.releaseCoverUrls();
    this.loading.set(true);
    this.error.set('');

    this.service.list(this.page()).subscribe({
      next: (response) => {
        if (requestVersion !== this.coverLoadVersion) {
          return;
        }
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.pages.set(Math.max(1, response.pages));
        if (this.page() > this.pages()) {
          this.page.set(this.pages());
          this.load();
          return;
        }
        this.tracks.set(response.items);
        this.loading.set(false);
        for (const track of response.items) {
          if (track.cover) {
            this.loadCover(track, requestVersion);
          }
        }
      },
      error: (error: unknown) => {
        if (requestVersion !== this.coverLoadVersion) {
          return;
        }
        console.error('[TracksPage] Chargement impossible', error);
        this.error.set(this.language.translate('Unable to load the library. Please try again.'));
        this.loading.set(false);
      },
    });
  }

  go(page: number): void {
    const nextPage = Math.max(1, page);

    if (nextPage === this.page()) {
      return;
    }

    this.page.set(nextPage);
    this.load();
  }

  setTitleFilter(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.titleFilter.set(event.target.value);
    }
  }

  openEditor(): void {
    if (this.editorOpening()) {
      return;
    }

    this.editorOpening.set(true);
    this.service.list(1, 1).subscribe({
      next: (response) => {
        this.editorOpening.set(false);
        if (response.total === 0) {
          this.snackBar.open(
            this.language.translate('No audio files detected. Please add one to your library.'),
            this.language.translate('Dismiss'),
            { duration: 6000 },
          );
          return;
        }

        void this.router.navigateByUrl('/editor');
      },
      error: (error: unknown) => {
        console.error('[TracksPage] Impossible de vérifier la bibliothèque', error);
        this.editorOpening.set(false);
        this.snackBar.open(
          this.language.translate(
            apiErrorMessage(error, 'Unable to check your audio library. Please try again.'),
          ),
          this.language.translate('Dismiss'),
          { duration: 6000 },
        );
      },
    });
  }

  formatSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) {
      return this.language.translate('Size unavailable');
    }

    const units = ['B', 'KB', 'MB', 'GB'];
    let size = bytes;
    let unitIndex = 0;

    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }

    return `${this.sizeFormatter.format(size)} ${units[unitIndex]}`;
  }

  formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? this.language.translate('Date unavailable')
      : this.dateFormatter.format(date);
  }

  private validateFile(file: File): string {
    if (!ALLOWED_AUDIO_TYPES.has(file.type)) {
      return this.language.translate('Choose an MP3, WAV, OGG, or M4A audio file.');
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return this.language.translate('The audio file must be 25 MB or smaller.');
    }

    return '';
  }

  private validateCover(file: File): string {
    if (!ALLOWED_COVER_TYPES.has(file.type)) {
      return this.language.translate('Choose a JPEG, PNG, or WebP cover image.');
    }

    if (file.size > MAX_COVER_BYTES) {
      return this.language.translate('The cover image must be 5 MB or smaller.');
    }

    return '';
  }

  upload(): void {
    if (this.uploadLoading()) {
      return;
    }

    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (!this.file) {
      this.uploadError.set(this.language.translate('Choose an audio file before uploading.'));
      return;
    }

    const validationError = this.validateFile(this.file);
    if (validationError) {
      this.uploadError.set(validationError);
      return;
    }

    if (this.coverFile) {
      const coverValidationError = this.validateCover(this.coverFile);
      if (coverValidationError) {
        this.uploadError.set(coverValidationError);
        return;
      }
    }

    this.uploadLoading.set(true);
    this.title.disable();
    this.uploadProgress.set(0);
    this.uploadError.set('');
    this.uploadSuccess.set('');

    const file = this.file;
    const cover = this.coverFile;
    const trackTitle = this.title.value.trim() || file.name;

    this.service.upload(file, trackTitle, cover).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          const percent = Math.round((event.loaded / event.total) * 100);
          this.uploadProgress.set(percent);
          console.debug('[TracksPage] Upload progress', percent);
        }

        if (event.type === HttpEventType.Response) {
          if (!event.body) {
            this.uploadLoading.set(false);
            this.title.enable();
            this.uploadProgress.set(0);
            this.uploadError.set(
              this.language.translate('The server returned an empty upload response.'),
            );
            return;
          }

          console.debug('[TracksPage] Piste envoyée', event.body.id);
          this.uploadLoading.set(false);
          this.uploadSuccess.set(this.language.translate('Track uploaded successfully.'));
          this.title.setValue('');
          this.title.enable();
          this.file = undefined;
          this.coverFile = undefined;
          if (this.fileInput) {
            this.fileInput.value = '';
          }
          if (this.coverInput) {
            this.coverInput.value = '';
          }
          this.page.set(1);
          this.load();
        }
      },
      error: (error: unknown) => {
        console.error('[TracksPage] Envoi impossible', error);
        this.uploadLoading.set(false);
        this.title.enable();
        this.uploadProgress.set(0);
        this.uploadError.set(
          this.language.translate(
            apiErrorMessage(error, 'Upload failed. Please check the file and try again.'),
          ),
        );
      },
    });
  }

  delete(track: Track): void {
    if (this.deletingTrackId()) {
      return;
    }

    const confirmation = this.language
      .translate('Delete "{title}"? This cannot be undone.')
      .replace('{title}', track.title);
    if (!window.confirm(confirmation)) {
      return;
    }

    this.deletingTrackId.set(track.id);

    this.service.delete(track.id).subscribe({
      next: () => {
        console.debug('[TracksPage] Piste supprimée', track.id);
        this.deletingTrackId.set(null);
        this.showDeleteSnackBar(
          this.language.translate('"{title}" was deleted.').replace('{title}', track.title),
          false,
        );
        if (this.playingTrackId === track.id) {
          this.audioLoadVersion++;
          this.releaseAudioUrl();
          this.playingTrackId = '';
          this.currentTrackTitle.set('');
        }

        if (this.tracks().length === 1 && this.page() > 1) {
          this.page.update((page) => page - 1);
        }

        this.load();
      },
      error: (error: unknown) => {
        console.error('[TracksPage] Suppression impossible', error);
        this.deletingTrackId.set(null);
        if (error instanceof HttpErrorResponse && error.status === 404) {
          this.showDeleteSnackBar(
            this.language.translate(
              'This track is no longer available or is not owned by your account. The library has been refreshed.',
            ),
            true,
          );
          this.load();
          return;
        }

        this.showDeleteSnackBar(
          this.language.translate(
            apiErrorMessage(error, 'Unable to delete this track. Please try again.'),
          ),
          true,
        );
      },
    });
  }

  private showDeleteSnackBar(message: string, isError: boolean): void {
    this.snackBar.open(message, this.language.translate('Dismiss'), {
      duration: isError ? 6000 : 4000,
      horizontalPosition: 'end',
      verticalPosition: 'top',
      politeness: isError ? 'assertive' : 'polite',
      panelClass: ['track-delete-snackbar', isError ? 'track-delete-snackbar-error' : 'track-delete-snackbar-success'],
    });
  }

  play(track: Track): void {
    const requestVersion = ++this.audioLoadVersion;
    this.releaseAudioUrl();
    this.audioError.set('');
    this.currentTrackTitle.set(track.title);
    this.playingTrackId = track.id;

    this.service.audio(track.id).subscribe({
      next: (blob) => {
        if (requestVersion !== this.audioLoadVersion) {
          return;
        }
        console.debug('[TracksPage] Audio chargé', track.id);
        this.releaseAudioUrl();
        this.audioUrl.set(URL.createObjectURL(blob));
      },
      error: (error: unknown) => {
        if (requestVersion !== this.audioLoadVersion) {
          return;
        }
        console.error('[TracksPage] Lecture impossible', error);
        this.audioError.set(
          this.language.translate(
            apiErrorMessage(error, 'This track could not be loaded for playback.'),
          ),
        );
      },
    });
  }

  onAudioError(): void {
    this.audioError.set(
      this.language.translate('The audio could not be played. Try selecting the track again.'),
    );
  }

  ngOnDestroy(): void {
    this.audioLoadVersion++;
    this.releaseAudioUrl();
    this.coverLoadVersion++;
    this.releaseCoverUrls();
  }

  private releaseAudioUrl(): void {
    const currentUrl = this.audioUrl();
    if (currentUrl) {
      URL.revokeObjectURL(currentUrl);
      this.audioUrl.set('');
    }
  }

  private loadCover(track: Track, requestVersion: number): void {
    this.service.cover(track.id).subscribe({
      next: (blob) => {
        if (
          requestVersion !== this.coverLoadVersion ||
          !this.tracks().some((item) => item.id === track.id)
        ) {
          return;
        }

        const objectUrl = URL.createObjectURL(blob);
        this.coverUrls.update((urls) => ({ ...urls, [track.id]: objectUrl }));
      },
      error: (error: unknown) => {
        console.error(`[TracksPage] Couverture impossible à charger pour ${track.id}`, error);
      },
    });
  }

  private releaseCoverUrls(): void {
    for (const objectUrl of Object.values(this.coverUrls())) {
      URL.revokeObjectURL(objectUrl);
    }
    this.coverUrls.set({});
  }
}
