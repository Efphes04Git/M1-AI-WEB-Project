import { HttpEventType, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Track } from '../models/track.model';
import { AuthService } from './auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { TrackService } from './track.service';

const track: Track = {
  id: 'track-123',
  title: 'Blue Train',
  originalName: 'blue-train.mp3',
  mimeType: 'audio/mpeg',
  size: 128,
  createdAt: '2026-10-18T00:00:00.000Z',
  cover: null,
};

describe('TrackService and auth interceptor', () => {
  let service: TrackService;
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('gpc_token');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    service = TestBed.inject(TrackService);
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('posts the supplied credentials to the login endpoint', () => {
    const credentials = {
      email: 'student@example.test',
      password: 'test-password',
    };
    const response = {
      token: 'unit-test-token',
      user: {
        id: 'user-123',
        name: 'Test Student',
        email: credentials.email,
        createdAt: '2026-10-18T00:00:00.000Z',
      },
    };
    let received: typeof response | undefined;

    auth.login(credentials.email, credentials.password).subscribe((value) => {
      received = value;
    });

    const request = http.expectOne('/api/auth/login');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(credentials);
    request.flush(response);

    expect(received).toEqual(response);
    expect(auth.token()).toBe('unit-test-token');
  });

  it('sends page and limit and returns the simulated server page', () => {
    const response = {
      items: [track],
      page: 2,
      limit: 10,
      total: 11,
      pages: 2,
    };
    let received: typeof response | undefined;

    service.list(2, 10).subscribe((page) => {
      received = page;
    });

    const request = http.expectOne('/api/tracks?page=2&limit=10');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('limit')).toBe('10');
    request.flush(response);

    expect(received).toEqual(response);
  });

  it('deletes the selected track using its resource URL', () => {
    let completed = false;

    service.delete(track.id).subscribe(() => {
      completed = true;
    });

    const request = http.expectOne('/api/tracks/track-123');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(completed).toBe(true);
  });

  it('replaces a track audio file using the audio resource URL', () => {
    const file = new File(['edited audio'], 'edited.wav', { type: 'audio/wav' });
    let received: Track | undefined;

    service.replaceAudio(track.id, file).subscribe((response) => {
      received = response;
    });

    const request = http.expectOne('/api/tracks/track-123/audio');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toBeInstanceOf(FormData);
    expect((request.request.body as FormData).get('audio')).toBeInstanceOf(File);
    request.flush(track);

    expect(received).toEqual(track);
  });

  it('adds a bearer authorization header when a token exists', () => {
    auth.token.set('unit-test-token');

    service.list().subscribe();

    const request = http.expectOne('/api/tracks?page=1&limit=5');
    expect(request.request.headers.get('Authorization')).toBe('Bearer unit-test-token');
    request.flush({ items: [], page: 1, limit: 5, total: 0, pages: 1 });
  });

  it('emits upload progress before the simulated final response', () => {
    const events: HttpEventType[] = [];
    const file = new File(['audio data'], 'demo.mp3', { type: 'audio/mpeg' });

    service.upload(file, 'Demo track').subscribe((event) => {
      events.push(event.type);
    });

    const request = http.expectOne('/api/tracks');
    expect(request.request.method).toBe('POST');
    expect(request.request.reportProgress).toBe(true);
    const body: unknown = request.request.body;
    expect(body).toBeInstanceOf(FormData);
    if (!(body instanceof FormData)) {
      throw new Error('Upload request body must be multipart FormData.');
    }
    expect(body.get('title')).toBe('Demo track');
    expect(body.get('audio')).toBeInstanceOf(File);

    request.event({
      type: HttpEventType.UploadProgress,
      loaded: 50,
      total: 100,
    });
    request.flush(track);

    expect(events).toEqual([
      HttpEventType.Sent,
      HttpEventType.UploadProgress,
      HttpEventType.Response,
    ]);
  });
});
