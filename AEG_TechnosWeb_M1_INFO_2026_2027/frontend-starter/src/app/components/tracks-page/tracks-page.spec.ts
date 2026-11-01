import { HttpEventType, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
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
    expect(component.uploadError()).toBe('Format audio non accepté');

    fixture.detectChanges();
    const errorMessage = fixture.nativeElement.querySelector('[role="alert"]');
    expect(errorMessage?.textContent).toContain('Format audio non accepté');
  });
});
