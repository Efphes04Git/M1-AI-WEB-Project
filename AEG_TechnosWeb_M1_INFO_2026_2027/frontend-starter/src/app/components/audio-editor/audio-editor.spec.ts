import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authInterceptor } from '../../shared/interceptors/auth.interceptor';
import { Track } from '../../shared/models/track.model';
import { AudioEditorComponent } from './audio-editor';

const track: Track = {
  id: 'track-123',
  title: 'Blue Train',
  originalName: 'blue-train.mp3',
  mimeType: 'audio/mpeg',
  size: 128,
  createdAt: '2026-10-18T00:00:00.000Z',
  cover: null,
};

const decodedBuffer = {
  duration: 60,
  length: 480,
  numberOfChannels: 1,
  sampleRate: 8000,
  getChannelData: () => new Float32Array(480).fill(0.25),
} as unknown as AudioBuffer;

class MockAudioContext {
  static instances: MockAudioContext[] = [];
  state: AudioContextState = 'running';
  currentTime = 0;
  destination = {};
  readonly scheduledGainValues: number[] = [];
  readonly gain = {
    value: 1,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn((value: number) => this.scheduledGainValues.push(value)),
    linearRampToValueAtTime: vi.fn((value: number) => this.scheduledGainValues.push(value)),
  };

  constructor() {
    MockAudioContext.instances.push(this);
  }

  async decodeAudioData(): Promise<AudioBuffer> {
    return decodedBuffer;
  }

  createGain(): GainNode {
    return {
      gain: this.gain,
      connect: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as GainNode;
  }

  createMediaElementSource(): MediaElementAudioSourceNode {
    return {
      connect: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as MediaElementAudioSourceNode;
  }

  async resume(): Promise<void> {}

  async close(): Promise<void> {
    this.state = 'closed';
  }
}

class MockOfflineAudioContext {
  readonly destination = {};
  readonly options: OfflineAudioContextOptions;

  constructor(options: OfflineAudioContextOptions) {
    this.options = options;
  }

  createBufferSource(): AudioBufferSourceNode {
    return {
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
    } as unknown as AudioBufferSourceNode;
  }

  createGain(): GainNode {
    return {
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    } as unknown as GainNode;
  }

  createWaveShaper(): WaveShaperNode {
    return {
      curve: null,
      oversample: 'none',
      connect: vi.fn(),
    } as unknown as WaveShaperNode;
  }

  async startRendering(): Promise<AudioBuffer> {
    return decodedBuffer;
  }
}

describe('AudioEditorComponent', () => {
  let fixture: ComponentFixture<AudioEditorComponent>;
  let component: AudioEditorComponent;
  let http: HttpTestingController;
  let canvasFillRect: ReturnType<typeof vi.fn>;
  let canvasFillStyles: string[];
  let activeCanvasFillStyle: string;

  beforeEach(() => {
    localStorage.removeItem('gpc_token');
    MockAudioContext.instances = [];
    vi.stubGlobal('AudioContext', MockAudioContext);
    vi.stubGlobal('OfflineAudioContext', MockOfflineAudioContext);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:track-preview');
    vi.spyOn(URL, 'revokeObjectURL');
    canvasFillStyles = [];
    activeCanvasFillStyle = '';
    canvasFillRect = vi.fn(() => canvasFillStyles.push(activeCanvasFillStyle));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: canvasFillRect,
      get fillStyle() {
        return activeCanvasFillStyle;
      },
      set fillStyle(value: string) {
        activeCanvasFillStyle = value;
      },
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 600, 160),
    );
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [AudioEditorComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    fixture = TestBed.createComponent(AudioEditorComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    fixture.destroy();
    http.verify();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('loads the user library and lets them select a track', async () => {
    const request = http.expectOne('/api/tracks?page=1&limit=20');
    expect(request.request.method).toBe('GET');
    request.flush({
      items: [track],
      page: 1,
      limit: 20,
      total: 1,
      pages: 1,
    });

    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector('#library-track') as HTMLSelectElement | null;
    expect(select).not.toBeNull();
    expect(select?.options[1].textContent).toContain('Blue Train');
    expect(root.querySelector('.editing-history')).not.toBeNull();
    expect(root.textContent).toContain('Revert all changes');
    expect(root.textContent).toContain('Undo last change');
    expect(root.textContent).toContain('Redo last undo');

    if (!select) {
      throw new Error('Expected the audio library selector to render.');
    }

    select.value = track.id;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const audioRequest = http.expectOne('/api/tracks/track-123/audio');
    expect(audioRequest.request.method).toBe('GET');
    audioRequest.flush(new Blob(['audio bytes'], { type: 'audio/mpeg' }));
    await vi.waitFor(() => {
      expect(component.waveformPeaks().length).toBeGreaterThan(0);
    });

    fixture.detectChanges();
    expect(component.selectedTrack()).toEqual(track);
    expect(component.audioUrl()).toBe('blob:track-preview');
    expect(fixture.nativeElement.querySelector('.waveform')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Selected: Blue Train');

    const instructionsButton = root.querySelector(
      '.instructions-toggle',
    ) as HTMLButtonElement | null;
    expect(instructionsButton?.textContent).toContain('Instructions');
    expect(root.querySelector('#editor-instructions')).toBeNull();

    instructionsButton?.click();
    fixture.detectChanges();
    expect(component.instructionsOpen()).toBe(true);
    expect(instructionsButton?.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('#editor-instructions')).not.toBeNull();
    expect(root.querySelector('#editor-instructions')?.textContent).toContain(
      'These instructions are also available in the Save Audio panel.',
    );
    expect(root.querySelector('#editor-instructions')?.textContent).toContain(
      'Replace the selected track’s original audio',
    );

    instructionsButton?.click();
    fixture.detectChanges();
    expect(component.instructionsOpen()).toBe(false);
    expect(root.querySelector('#editor-instructions')).toBeNull();

    const saveButton = root.querySelector('.save-audio-button') as HTMLButtonElement | null;
    expect(saveButton?.textContent).toContain('Save Audio');
    expect(saveButton?.parentElement?.classList.contains('editing-history')).toBe(true);
    saveButton?.click();
    fixture.detectChanges();
    expect(component.saveDialogOpen()).toBe(true);
    expect(root.querySelector('[role="dialog"]')?.textContent).toContain(
      'Where should the edited audio be saved?',
    );
    expect(root.querySelector('.save-dialog-instructions')?.textContent).toContain(
      'Close this panel by clicking outside it',
    );
    expect(root.querySelector('#edited-track-title')).not.toBeNull();

    const replaceOption = root.querySelector(
      'input[name="save-mode"][value="replace"]',
    ) as HTMLInputElement | null;
    replaceOption?.click();
    fixture.detectChanges();
    expect(component.saveMode()).toBe('replace');
    expect(root.querySelector('#edited-track-title')).toBeNull();
    expect(root.textContent).toContain('This replaces the selected track’s audio.');

    const cancelButton = root.querySelector(
      '.save-dialog-actions button[type="button"]',
    ) as HTMLButtonElement | null;
    cancelButton?.click();
    fixture.detectChanges();
    expect(component.saveDialogOpen()).toBe(false);

    saveButton?.click();
    fixture.detectChanges();
    root.querySelector<HTMLDivElement>('.save-dialog-backdrop')?.click();
    fixture.detectChanges();
    expect(component.saveDialogOpen()).toBe(false);
  });

  it('exports edited audio as a separate library track with its name and optional cover', async () => {
    http.expectOne('/api/tracks?page=1&limit=20').flush({
      items: [track],
      page: 1,
      limit: 20,
      total: 1,
      pages: 1,
    });
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector('#library-track') as HTMLSelectElement;
    select.value = track.id;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    http.expectOne('/api/tracks/track-123/audio').flush(new Blob(['source'], { type: 'audio/mpeg' }));
    await vi.waitFor(() => expect(component.waveformPeaks().length).toBeGreaterThan(0));
    fixture.detectChanges();

    root.querySelector<HTMLButtonElement>('.save-audio-button')?.click();
    fixture.detectChanges();
    const titleInput = root.querySelector<HTMLInputElement>('#edited-track-title');
    const coverInput = root.querySelector<HTMLInputElement>('#edited-track-cover');
    expect(titleInput).not.toBeNull();
    expect(coverInput).not.toBeNull();

    if (!titleInput || !coverInput) {
      throw new Error('Expected separate-track title and cover inputs.');
    }

    titleInput.value = 'Blue Train Mix';
    titleInput.dispatchEvent(new Event('input', { bubbles: true }));
    const cover = new File(['cover'], 'cover.png', { type: 'image/png' });
    Object.defineProperty(coverInput, 'files', { value: [cover] });
    coverInput.dispatchEvent(new Event('change', { bubbles: true }));

    root.querySelector<HTMLFormElement>('.save-dialog')?.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    const uploadRequest = await vi.waitFor(() => http.expectOne('/api/tracks'));
    expect(uploadRequest.request.method).toBe('POST');
    const uploadBody = uploadRequest.request.body as FormData;
    expect(uploadBody.get('title')).toBe('Blue Train Mix');
    expect((uploadBody.get('audio') as File).type).toBe('audio/wav');
    expect(uploadBody.get('cover')).toBe(cover);

    const createdTrack: Track = {
      ...track,
      id: 'track-456',
      title: 'Blue Train Mix',
      originalName: 'Blue Train Mix.wav',
      mimeType: 'audio/wav',
      size: 1004,
      cover: { originalName: 'cover.png', mimeType: 'image/png' },
    };
    uploadRequest.flush(createdTrack);
    http.expectOne('/api/tracks?page=1&limit=20').flush({
      items: [createdTrack, track],
      page: 1,
      limit: 20,
      total: 2,
      pages: 1,
    });
    fixture.detectChanges();

    expect(component.saveSuccess()).toBe('New audio file successfully created');
    expect(root.textContent).toContain('New audio file successfully created');
    expect(select.options[1].textContent).toContain('Blue Train Mix');
  });

  it('replaces the selected track audio and reports success', async () => {
    http.expectOne('/api/tracks?page=1&limit=20').flush({
      items: [track],
      page: 1,
      limit: 20,
      total: 1,
      pages: 1,
    });
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const select = root.querySelector('#library-track') as HTMLSelectElement;
    select.value = track.id;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    http.expectOne('/api/tracks/track-123/audio').flush(new Blob(['source'], { type: 'audio/mpeg' }));
    await vi.waitFor(() => expect(component.waveformPeaks().length).toBeGreaterThan(0));
    fixture.detectChanges();

    root.querySelector<HTMLButtonElement>('.save-audio-button')?.click();
    fixture.detectChanges();
    root
      .querySelector<HTMLInputElement>('input[name="save-mode"][value="replace"]')
      ?.click();
    fixture.detectChanges();
    root.querySelector<HTMLFormElement>('.save-dialog')?.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );

    const replaceRequest = await vi.waitFor(() =>
      http.expectOne('/api/tracks/track-123/audio'),
    );
    expect(replaceRequest.request.method).toBe('PUT');
    expect((replaceRequest.request.body as FormData).get('audio')).toBeInstanceOf(File);

    const updatedTrack: Track = {
      ...track,
      originalName: 'Blue Train.wav',
      mimeType: 'audio/wav',
      size: 1004,
    };
    replaceRequest.flush(updatedTrack);
    http.expectOne('/api/tracks/track-123/audio').flush(
      new Blob(['edited WAV'], { type: 'audio/wav' }),
    );
    await vi.waitFor(() => expect(component.waveformPeaks().length).toBeGreaterThan(0));
    fixture.detectChanges();

    expect(component.saveSuccess()).toBe('Editted audio successfully saved on the original file');
    expect(root.textContent).toContain('Editted audio successfully saved on the original file');
  });

  it('shows a clear message when opened directly with an empty library', () => {
    http.expectOne('/api/tracks?page=1&limit=20').flush({
      items: [],
      page: 1,
      limit: 20,
      total: 0,
      pages: 0,
    });

    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const error = root.querySelector('[role="alert"]');
    expect(error?.textContent).toContain(
      'No audio files detected. Please add one to your library.',
    );
    expect(component.emptyLibrary()).toBe(true);
  });

  it('sets a clicked waveform point without autoplay and seeks while playing', async () => {
    http.expectOne('/api/tracks?page=1&limit=20').flush({
      items: [track],
      page: 1,
      limit: 20,
      total: 1,
      pages: 1,
    });
    component.selectTrackById(track.id);
    http
      .expectOne('/api/tracks/track-123/audio')
      .flush(new Blob(['audio bytes'], { type: 'audio/mpeg' }));
    await vi.waitFor(() => {
      expect(component.waveformPeaks().length).toBeGreaterThan(0);
    });

    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const canvas = root.querySelector('.waveform');
    const audio = root.querySelector('audio');
    expect(canvas).not.toBeNull();
    expect(audio).not.toBeNull();
    if (!(canvas instanceof HTMLCanvasElement) || !(audio instanceof HTMLAudioElement)) {
      throw new Error('Expected the waveform and audio player to be rendered.');
    }

    Object.defineProperty(audio, 'duration', { configurable: true, value: 60 });
    component.onMetadataLoaded({ target: audio } as unknown as Event);
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300 }));
    expect(audio.currentTime).toBe(30);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    expect(component.isPlaying()).toBe(false);

    const playButton = root.querySelector('.play-section') as HTMLButtonElement;
    playButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
    expect(audio.currentTime).toBe(30);

    audio.dispatchEvent(new Event('play'));
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 450 }));
    expect(audio.currentTime).toBe(45);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();

    component.stop();
    expect(audio.currentTime).toBe(0);
    expect(component.isPlaying()).toBe(false);
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();

    component.ngOnDestroy();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:track-preview');
  });

  it('plays a selected range from its start and pauses at its end', async () => {
    http.expectOne('/api/tracks?page=1&limit=20').flush({
      items: [track],
      page: 1,
      limit: 20,
      total: 1,
      pages: 1,
    });
    component.selectTrackById(track.id);
    http
      .expectOne('/api/tracks/track-123/audio')
      .flush(new Blob(['audio bytes'], { type: 'audio/mpeg' }));
    await vi.waitFor(() => {
      expect(component.waveformPeaks().length).toBeGreaterThan(0);
    });
    fixture.detectChanges();

    const audio = fixture.nativeElement.querySelector('audio') as HTMLAudioElement;
    const canvas = fixture.nativeElement.querySelector('.waveform') as HTMLCanvasElement;
    Object.defineProperty(audio, 'duration', { configurable: true, value: 60 });
    component.onMetadataLoaded({ target: audio } as unknown as Event);
    component.startRangeSelection({
      button: 0,
      currentTarget: canvas,
      clientX: 150,
      pointerId: 1,
    } as unknown as PointerEvent);
    component.updateRangeSelection({
      currentTarget: canvas,
      clientX: 450,
    } as unknown as PointerEvent);
    component.finishRangeSelection({
      currentTarget: canvas,
      clientX: 450,
    } as unknown as PointerEvent);
    expect(component.selectedRange()?.start).toBe(15);
    expect(component.selectedRange()?.end).toBe(45);
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300 }));
    fixture.detectChanges();

    const pauseSpy = vi.mocked(HTMLMediaElement.prototype.pause);
    pauseSpy.mockClear();
    const playButton = fixture.nativeElement.querySelector(
      '.play-section',
    ) as HTMLButtonElement;
    expect(playButton.textContent).toContain('Play section');
    playButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(audio.currentTime).toBe(15);
    expect(component.playbackRange()).toEqual({ start: 15, end: 45 });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
    component.onPlay();

    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50 }));
    expect(audio.currentTime).toBe(15);
    expect(component.playbackRange()).toEqual({ start: 15, end: 45 });
    expect(pauseSpy).not.toHaveBeenCalled();

    canvasFillStyles.length = 0;
    audio.currentTime = 30;
    component.onTimeUpdate({ target: audio } as unknown as Event);
    expect(pauseSpy).not.toHaveBeenCalled();
    expect(canvasFillStyles[0]).toBe('#32836d');
    expect(canvasFillStyles[150]).toBe('#f0a54b');
    expect(canvasFillStyles[400]).toBe('#32836d');

    canvasFillStyles.length = 0;
    audio.currentTime = 45;
    component.onTimeUpdate({ target: audio } as unknown as Event);
    expect(pauseSpy).toHaveBeenCalledOnce();
    expect(audio.currentTime).toBe(45);
    expect(component.currentTime()).toBe(45);
    expect(component.playbackRange()).toBeNull();
    expect(component.isPlaying()).toBe(false);
    expect(component.selectedRange()).not.toBeNull();
    expect(canvasFillStyles[0]).toBe('#32836d');
    expect(canvasFillStyles[200]).toBe('#f0a54b');
    expect(canvasFillStyles[400]).toBe('#32836d');

    playButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(audio.currentTime).toBe(15);
    expect(component.playbackRange()).toEqual({ start: 15, end: 45 });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 500 }));
    expect(audio.currentTime).toBe(45);
    expect(component.playbackRange()).toBeNull();
    expect(component.isPlaying()).toBe(false);
    expect(pauseSpy).toHaveBeenCalledTimes(2);
  });

  it('selects a range without seeking or starting playback, then applies range gain on playback', async () => {
    http.expectOne('/api/tracks?page=1&limit=20').flush({
      items: [track],
      page: 1,
      limit: 20,
      total: 1,
      pages: 1,
    });
    component.selectTrackById(track.id);
    http
      .expectOne('/api/tracks/track-123/audio')
      .flush(new Blob(['audio bytes'], { type: 'audio/mpeg' }));
    await vi.waitFor(() => {
      expect(component.waveformPeaks().length).toBeGreaterThan(0);
    });
    fixture.detectChanges();

    const canvas = fixture.nativeElement.querySelector('.waveform') as HTMLCanvasElement;
    const audio = fixture.nativeElement.querySelector('audio') as HTMLAudioElement;
    Object.defineProperty(audio, 'duration', { configurable: true, value: 60 });
    component.onMetadataLoaded({ target: audio } as unknown as Event);

    component.startRangeSelection({
      button: 0,
      currentTarget: canvas,
      clientX: 150,
      pointerId: 1,
    } as unknown as PointerEvent);
    component.updateRangeSelection({
      currentTarget: canvas,
      clientX: 450,
    } as unknown as PointerEvent);
    component.finishRangeSelection({
      currentTarget: canvas,
      clientX: 450,
    } as unknown as PointerEvent);

    expect(component.selectedRange()?.start).toBe(15);
    expect(component.selectedRange()?.end).toBe(45);
    expect(audio.currentTime).toBe(0);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();

    const contextMenuEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 200,
      clientY: 100,
    });
    component.openRangeEditor(contextMenuEvent);
    expect(contextMenuEvent.defaultPrevented).toBe(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull();
    const rangeMenu = fixture.nativeElement.querySelector('.range-gain-menu') as HTMLFormElement;
    vi.spyOn(rangeMenu, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(200, 100, 280, 260),
    );
    const dragHandle = rangeMenu.querySelector(
      '.range-gain-menu-header',
    ) as HTMLDivElement;
    const rangeMenuPointerEvent = (type: string, clientX: number, clientY: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        button: { value: 0 },
        clientX: { value: clientX },
        clientY: { value: clientY },
        pointerId: { value: 2 },
      });
      return event;
    };
    dragHandle.dispatchEvent(rangeMenuPointerEvent('pointerdown', 230, 120));
    expect(component.isRangeEditorDragging()).toBe(true);
    document.dispatchEvent(rangeMenuPointerEvent('pointermove', 500, 400));
    expect(component.rangeEditorPosition()).toEqual({ left: 470, top: 380 });
    document.dispatchEvent(rangeMenuPointerEvent('pointerup', 500, 400));
    expect(component.isRangeEditorDragging()).toBe(false);
    fixture.detectChanges();
    expect(rangeMenu.style.left).toBe('470px');
    expect(rangeMenu.style.top).toBe('380px');

    const rangeGainInput = fixture.nativeElement.querySelector('#range-gain') as HTMLInputElement;
    rangeGainInput.value = '-6';
    rangeGainInput.dispatchEvent(new Event('input'));
    const fadeInInput = fixture.nativeElement.querySelector('#range-fade-in') as HTMLInputElement;
    fadeInInput.checked = true;
    fadeInInput.dispatchEvent(new Event('change'));
    const fadeOutInput = fixture.nativeElement.querySelector('#range-fade-out') as HTMLInputElement;
    fadeOutInput.checked = true;
    fadeOutInput.dispatchEvent(new Event('change'));
    component.applyRangeEffects();
    expect(component.gainRanges()).toEqual([
      {
        start: 15,
        end: 45,
        db: -6,
        fadeIn: { start: 15, end: 30 },
        fadeOut: { start: 30, end: 45 },
      },
    ]);
    expect(component.selectedRange()?.db).toBe(-6);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Selected range adjustment: -6 dB');

    component.openRangeEditor(contextMenuEvent);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#range-gain') as HTMLInputElement).value).toBe(
      '-6',
    );
    expect((fixture.nativeElement.querySelector('#range-fade-in') as HTMLInputElement).checked).toBe(
      true,
    );
    expect((fixture.nativeElement.querySelector('#range-fade-out') as HTMLInputElement).checked).toBe(
      true,
    );
    fixture.nativeElement
      .querySelector('.range-gain-menu')
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(component.selectedRange()).not.toBeNull();
    component.closeRangeEditor();

    const masterInput = fixture.nativeElement.querySelector('#master-gain') as HTMLInputElement;
    masterInput.value = '6';
    masterInput.dispatchEvent(new Event('input'));
    expect(component.masterDb()).toBe(6);
    const lastWaveformBar = canvasFillRect.mock.calls[
      canvasFillRect.mock.calls.length - component.waveformPeaks().length
    ];
    expect(lastWaveformBar[3]).toBeGreaterThan(70);
    const lastDrawStart =
      canvasFillRect.mock.calls.length - component.waveformPeaks().length - 2;
    expect(canvasFillRect.mock.calls[lastDrawStart][3]).toBeGreaterThan(70);
    expect(canvasFillRect.mock.calls[lastDrawStart + 120][3]).toBe(2);

    await component.play();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
    const scheduledValues = MockAudioContext.instances[0].scheduledGainValues;
    expect(scheduledValues[0]).toBeCloseTo(Math.pow(10, 6 / 20));
    expect(scheduledValues.some((value) => Math.abs(value - Math.pow(10, 6 / 20)) < 0.001)).toBe(
      true,
    );
    expect(scheduledValues.some((value) => Math.abs(value - 1) < 0.001)).toBe(true);
    expect(scheduledValues).toContain(0);
    expect(MockAudioContext.instances[0].gain.linearRampToValueAtTime).toHaveBeenCalledTimes(3);

    expect(component.canUndo()).toBe(true);
    component.undo();
    expect(component.masterDb()).toBe(0);
    expect(component.gainRanges()).toHaveLength(1);
    expect(component.canRedo()).toBe(true);
    component.redo();
    expect(component.masterDb()).toBe(6);

    component.resetAllEdits();
    expect(component.masterDb()).toBe(0);
    expect(component.gainRanges()).toEqual([]);
    component.undo();
    expect(component.masterDb()).toBe(6);
    expect(component.gainRanges()).toHaveLength(1);
    component.redo();
    expect(component.masterDb()).toBe(0);
    expect(component.gainRanges()).toEqual([]);

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(component.selectedRange()).toBeNull();
  });
});
