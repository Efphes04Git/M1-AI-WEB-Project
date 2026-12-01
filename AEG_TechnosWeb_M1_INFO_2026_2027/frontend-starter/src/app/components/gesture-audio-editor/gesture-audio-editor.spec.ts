import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TrackService } from '../../shared/services/track.service';
import { GestureAudioEditorComponent } from './gesture-audio-editor';

describe('GestureAudioEditorComponent', () => {
  const sampleTrack = {
    id: 'track-42',
    title: 'Rock Anthem',
    originalName: 'rock.mp3',
    mimeType: 'audio/mpeg',
    size: 2048,
    hasCover: false,
    createdAt: '2026-12-01T10:00:00.000Z',
  };

  let trackServiceMock: {
    list: ReturnType<typeof vi.fn>;
    audio: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    trackServiceMock = {
      list: vi.fn().mockReturnValue(
        of({
          items: [sampleTrack],
          page: 1,
          limit: 20,
          total: 1,
          pages: 1,
        }),
      ),
      audio: vi.fn().mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' }))),
    };

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-audio');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    await TestBed.configureTestingModule({
      imports: [GestureAudioEditorComponent],
      providers: [
        provideRouter([]),
        { provide: TrackService, useValue: trackServiceMock },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({ trackId: 'track-42' }),
            },
          },
        },
      ],
    }).compileComponents();
  });

  it('pre-selects track from queryParam and executes gesture audio actions with undo/redo/revert', () => {
    const fixture = TestBed.createComponent(GestureAudioEditorComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.selectedTrackId()).toBe('track-42');
    expect(trackServiceMock.audio).toHaveBeenCalledWith('track-42');

    component.duration.set(20);

    // Selection + Volume + Fade In + Rock Distortion
    component.setSelectionNormalized(0.2, 0.6);
    expect(component.selectedRange()?.start).toBeCloseTo(4, 2);
    expect(component.selectedRange()?.end).toBeCloseTo(12, 2);

    component.adjustVolumeByDb(6);
    expect(component.selectedRange()?.db).toBe(6);

    component.applyQuickFade('in');
    expect(component.gainRanges()[0].fadeIn).toEqual({ start: 4, end: 12 });

    component.setRockDistortion(true);
    expect(component.rockDistortion()).toBe(true);
    expect(component.canUndo()).toBe(true);

    // Undo / Redo / Revert All
    component.undo();
    expect(component.rockDistortion()).toBe(false);
    expect(component.canRedo()).toBe(true);

    component.redo();
    expect(component.rockDistortion()).toBe(true);

    component.resetAllEdits();
    expect(component.hasAudioEdits()).toBe(false);
    expect(component.masterDb()).toBe(0);
    expect(component.gainRanges()).toEqual([]);
    expect(component.rockDistortion()).toBe(false);
  });
});
