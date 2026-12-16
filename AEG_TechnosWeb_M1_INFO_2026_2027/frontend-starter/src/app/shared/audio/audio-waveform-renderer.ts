import { linearGainAt } from './audio-automation';
import {
  GainRange,
  PlaybackRange,
  WAVEFORM_HEIGHT,
  WaveformDrag,
} from './audio-editor.models';

export interface WaveformRenderState {
  peaks: readonly number[];
  duration: number;
  currentTime: number;
  playbackPercent: number;
  masterDb: number;
  gainRanges: readonly GainRange[];
  selectedRange: GainRange | null;
  playbackRange: PlaybackRange | null;
  waveformDrag?: WaveformDrag;
  rockDistortion?: boolean;
  theme?: 'light' | 'experimental';
}

/**
 * Dessine la waveform sur un canvas 2D sans réallouer le backing store lorsque les dimensions ne changent pas.
 */
export function renderWaveformCanvas(
  canvas: HTMLCanvasElement,
  state: WaveformRenderState,
): void {
  const { peaks, duration, currentTime, playbackPercent, masterDb, gainRanges } = state;
  if (peaks.length === 0) {
    return;
  }

  const bounds = canvas.getBoundingClientRect();
  const cssWidth = Math.max(1, Math.floor(bounds.width));
  const cssHeight = Math.max(WAVEFORM_HEIGHT, Math.floor(bounds.height));
  const pixelRatio = window.devicePixelRatio || 1;
  const targetWidth = Math.floor(cssWidth * pixelRatio);
  const targetHeight = Math.floor(cssHeight * pixelRatio);

  // Ne réallouer le buffer graphique que si la taille ou le DPR a réellement changé
  if (canvas.width !== targetWidth) {
    canvas.width = targetWidth;
  }
  if (canvas.height !== targetHeight) {
    canvas.height = targetHeight;
  }

  const context = canvas.getContext('2d');
  if (!context) {
    return;
  }

  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, cssWidth, cssHeight);

  const isExperimental = state.theme === 'experimental';
  const midline = cssHeight / 2;
  const playedPeak = Math.floor((playbackPercent * peaks.length) / 100);
  const barWidth = cssWidth / peaks.length;
  const activeSelection = state.selectedRange;
  const progressRange = state.playbackRange ?? activeSelection;

  if (isExperimental) {
    // Ligne médiane subtile type oscilloscope
    context.fillStyle = state.rockDistortion
      ? 'rgba(255, 110, 40, 0.18)'
      : 'rgba(45, 212, 191, 0.16)';
    context.fillRect(0, midline - 0.5, cssWidth, 1);
  }

  const playedColor = state.rockDistortion
    ? '#ff6b2b'
    : isExperimental
      ? '#2dd4bf'
      : '#f0a54b';
  const unplayedColor = state.rockDistortion
    ? isExperimental
      ? 'rgba(220, 38, 38, 0.45)'
      : '#8e2424'
    : isExperimental
      ? 'rgba(56, 189, 248, 0.34)'
      : '#32836d';

  for (let index = 0; index < peaks.length; index++) {
    const time = ((index + 0.5) / peaks.length) * duration;
    const adjustedPeak = Math.min(1, peaks[index] * linearGainAt(time, masterDb, gainRanges));
    const height = Math.max(2, adjustedPeak * (cssHeight * 0.9));
    const isPlayed = progressRange
      ? time >= progressRange.start && time < Math.min(progressRange.end, currentTime)
      : index < playedPeak;

    context.fillStyle = isPlayed ? playedColor : unplayedColor;
    context.fillRect(
      index * barWidth,
      midline - height / 2,
      Math.max(1, barWidth * 0.72),
      height,
    );
  }

  if (duration > 0) {
    for (const range of gainRanges) {
      context.fillStyle = isExperimental
        ? 'rgba(45, 212, 191, 0.12)'
        : 'rgba(24, 91, 73, 0.1)';
      context.fillRect(
        (range.start / duration) * cssWidth,
        0,
        ((range.end - range.start) / duration) * cssWidth,
        cssHeight,
      );
    }

    if (activeSelection) {
      context.fillStyle = isExperimental
        ? 'rgba(251, 191, 36, 0.22)'
        : 'rgba(240, 165, 75, 0.24)';
      context.fillRect(
        (activeSelection.start / duration) * cssWidth,
        0,
        ((activeSelection.end - activeSelection.start) / duration) * cssWidth,
        cssHeight,
      );
    }

    // Tête de lecture (playhead) nette
    const playheadX = Math.max(0, Math.min(cssWidth, (currentTime / duration) * cssWidth));
    context.fillStyle = state.rockDistortion
      ? '#fde047'
      : isExperimental
        ? '#f8fafc'
        : '#183a31';
    context.fillRect(playheadX - 1, 0, 2, cssHeight);
  }

  if (state.waveformDrag) {
    const start = Math.min(state.waveformDrag.startX, state.waveformDrag.currentX);
    const width = Math.abs(state.waveformDrag.currentX - state.waveformDrag.startX);
    context.fillStyle = 'rgba(240, 165, 75, 0.22)';
    context.fillRect(start, 0, width, cssHeight);
  }
}
