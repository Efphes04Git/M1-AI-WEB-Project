export const TRACKS_PER_PAGE = 20;
export const WAVEFORM_SAMPLE_COUNT = 1000;
export const WAVEFORM_HEIGHT = 160;
export const MIN_GAIN_DB = -24;
export const MAX_GAIN_DB = 12;

export interface GainRange {
  start: number;
  end: number;
  db: number;
  fadeIn: { start: number; end: number } | null;
  fadeOut: { start: number; end: number } | null;
}

export interface GainAutomationEvent {
  time: number;
  value: number;
  type: 'set' | 'ramp';
}

export interface AudioEditsSnapshot {
  masterDb: number;
  gainRanges: GainRange[];
  rockDistortion: boolean;
}

export interface PlaybackRange {
  start: number;
  end: number;
}

export interface WaveformDrag {
  startX: number;
  currentX: number;
}

export function cloneGainRanges(ranges: readonly GainRange[]): GainRange[] {
  return ranges.map((range) => ({
    ...range,
    fadeIn: range.fadeIn ? { ...range.fadeIn } : null,
    fadeOut: range.fadeOut ? { ...range.fadeOut } : null,
  }));
}
