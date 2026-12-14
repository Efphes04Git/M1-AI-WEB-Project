import { HttpEventType, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Track } from '../../shared/models/track.model';
import { authInterceptor } from '../../shared/interceptors/auth.interceptor';
import { TracksPageComponent } from './tracks-page';

const track: Track = {
  id: 'track-123',
  title: 'Blue Train',
  originalName: 'blue-train.mp3',
  mimeType: 'audio/mpeg',
  size: 128,
  createdAt: '2026-10-18T00:00:00.000Z',
  cover: null,
};

const pageWithTrack = {
  items: [track],
  page: 1,
  limit: 5,
  total: 1,
  pages: 1,
};

const emptyPage = {
  items: [],
  page: 1,
  limit: 5,
  total: 0,
  pages: 1,
};

describe('TracksPageComponent TP3 operations', () => {
  let fixture: ComponentFixture<TracksPageComponent>;
  let component: TracksPageComponent;
  let http: HttpTestingController;
  let snackBar: { open: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    localStorage.removeItem('gpc_token');
    snackBar = { open: vi.fn() };

    TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: snackBar },
      ],
    });
    TestBed.overrideProvider(MatSnackBar, { useValue: snackBar });

    fixture = TestBed.createComponent(TracksPageComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/tracks?page=1&limit=5').flush(pageWithTrack);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('confirms deletion, sends DELETE, and reloads the page', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    component.delete(track);

    expect(confirm).toHaveBeenCalledOnce();
    const deletion = http.expectOne('/api/tracks/track-123');
    expect(deletion.request.method).toBe('DELETE');
    expect(component.deletingTrackId()).toBe(track.id);
    deletion.flush(null, { status: 204, statusText: 'No Content' });

    const reload = http.expectOne('/api/tracks?page=1&limit=5');
    expect(reload.request.method).toBe('GET');
    reload.flush(emptyPage);

    expect(component.tracks()).toEqual([]);
    expect(component.deletingTrackId()).toBeNull();
    expect(snackBar.open).toHaveBeenCalledWith(
      '"Blue Train" was deleted.',
      'Dismiss',
      expect.objectContaining({ politeness: 'polite' }),
    );
  });

  it('refreshes the library and reports when a track is no longer available', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    component.delete(track);

    const deletion = http.expectOne('/api/tracks/track-123');
    deletion.flush(
      { message: 'Piste inconnue' },
      { status: 404, statusText: 'Not Found' },
    );

    const reload = http.expectOne('/api/tracks?page=1&limit=5');
    reload.flush(emptyPage);

    expect(component.tracks()).toEqual([]);
    expect(snackBar.open).toHaveBeenCalledWith(
      expect.stringContaining('no longer available'),
      'Dismiss',
      expect.objectContaining({ politeness: 'assertive' }),
    );
  });

  it('shows the requested message instead of opening the editor when the library is empty', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

    component.openEditor();

    const request = http.expectOne('/api/tracks?page=1&limit=1');
    expect(request.request.method).toBe('GET');
    request.flush({ items: [], page: 1, limit: 1, total: 0, pages: 0 });

    expect(navigate).not.toHaveBeenCalled();
    expect(snackBar.open).toHaveBeenCalledWith(
      'No audio files detected. Please add one to your library.',
      'Dismiss',
      expect.objectContaining({ duration: 6000 }),
    );
    expect(component.editorOpening()).toBe(false);
  });

  it('opens the editor when the library contains audio', () => {
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);

    component.openEditor();

    http
      .expectOne('/api/tracks?page=1&limit=1')
      .flush({ items: [track], page: 1, limit: 1, total: 1, pages: 1 });

    expect(navigate).toHaveBeenCalledWith('/editor');
    expect(component.editorOpening()).toBe(false);
  });

  it('updates upload progress and restores controls after an HTTP error', () => {
    component.file = new File(['audio data'], 'demo.mp3', { type: 'audio/mpeg' });
    component.title.setValue('Demo track');

    component.upload();

    expect(component.uploadLoading()).toBe(true);
    expect(component.title.disabled).toBe(true);
    const request = http.expectOne('/api/tracks');
    expect(request.request.method).toBe('POST');

    request.event({
      type: HttpEventType.UploadProgress,
      loaded: 25,
      total: 100,
    });
    expect(component.uploadProgress()).toBe(25);

    request.flush(
      { message: 'Format audio non accepté' },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(component.uploadLoading()).toBe(false);
    expect(component.title.enabled).toBe(true);
    expect(component.uploadError()).toBe('Audio format is not supported.');

    fixture.detectChanges();
    const errorMessage = fixture.nativeElement.querySelector('[role="alert"]');
    expect(errorMessage?.textContent).toContain('Audio format is not supported.');
  });
});
