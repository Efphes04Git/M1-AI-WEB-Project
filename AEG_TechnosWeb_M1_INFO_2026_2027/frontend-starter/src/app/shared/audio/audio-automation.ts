import {
  GainAutomationEvent,
  GainRange,
  MAX_GAIN_DB,
  MIN_GAIN_DB,
  WAVEFORM_SAMPLE_COUNT,
} from './audio-editor.models';

export function clampGainDb(db: number): number {
  return Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, Math.round(db)));
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainDbAt(time: number, masterDb: number, gainRanges: readonly GainRange[]): number {
  const range = gainRanges.find((item) => time >= item.start && time < item.end);
  return masterDb + (range?.db ?? 0);
}

export function linearGainAt(
  time: number,
  masterDb: number,
  gainRanges: readonly GainRange[],
): number {
  const range = gainRanges.find((item) => time >= item.start && time < item.end);
  let fade = 1;
  if (range?.fadeIn) {
    const span = range.fadeIn.end - range.fadeIn.start;
    if (span > 0) {
      fade *= Math.min(1, Math.max(0, (time - range.fadeIn.start) / span));
    }
  }
  if (range?.fadeOut) {
    const span = range.fadeOut.end - range.fadeOut.start;
    if (span > 0) {
      fade *= Math.min(1, Math.max(0, (range.fadeOut.end - time) / span));
    }
  }
  return dbToLinear(gainDbAt(time, masterDb, gainRanges)) * fade;
}

/**
 * Fusionne une nouvelle plage d'effet (gain / fade) dans la liste triée sans chevauchement.
 */
export function mergeGainRange(
  existing: readonly GainRange[],
  nextRange: GainRange,
): GainRange[] {
  const merged: GainRange[] = [];

  for (const range of existing) {
    if (range.end <= nextRange.start || range.start >= nextRange.end) {
      merged.push(range);
      continue;
    }
    if (range.start < nextRange.start) {
      merged.push({ ...range, end: nextRange.start, fadeOut: null });
    }
    if (range.end > nextRange.end) {
      merged.push({ ...range, start: nextRange.end, fadeIn: null });
    }
  }

  if (nextRange.db !== 0 || nextRange.fadeIn || nextRange.fadeOut) {
    merged.push(nextRange);
  }

  return merged.sort((a, b) => a.start - b.start);
}

/**
 * Construit la liste d'événements d'automation Web Audio (setValueAtTime / linearRampToValueAtTime).
 * Corrige :
 * - l'ancrage explicite du gain précédent à range.start / range.end avant une transition courte (0.01s),
 * - la restauration du gain après fade-out vers la plage adjacente (au lieu d'écraser avec masterDb).
 */
export function buildGainAutomationEvents(
  masterDb: number,
  gainRanges: readonly GainRange[],
  startTime: number,
  duration: number,
): GainAutomationEvent[] {
  const events: GainAutomationEvent[] = [];
  const RAMP_EPSILON = 0.01;

  for (const range of gainRanges) {
    const rangeLinear = dbToLinear(masterDb + range.db);
    const beforeRangeLinear = linearGainAt(
      Math.max(0, range.start - 0.001),
      masterDb,
      gainRanges,
    );
    const afterRangeLinear = linearGainAt(range.end + RAMP_EPSILON, masterDb, gainRanges);

    if (range.fadeIn) {
      events.push(
        { time: range.fadeIn.start, value: 0, type: 'set' },
        { time: range.fadeIn.end, value: rangeLinear, type: 'ramp' },
      );
    }

    if (range.fadeOut) {
      // Si fadeIn et fadeOut se rejoignent au milieu, ne pas empiler deux rampes au même instant
      const sharesMidpoint =
        range.fadeIn !== null && Math.abs(range.fadeIn.end - range.fadeOut.start) < 1e-6;
      if (!sharesMidpoint) {
        events.push({
          time: range.fadeOut.start,
          value: rangeLinear,
          type: 'set',
        });
      }
      events.push({ time: range.fadeOut.end, value: 0, type: 'ramp' });
    }

    if (range.fadeIn || range.fadeOut) {
      events.push({
        time: range.end + RAMP_EPSILON,
        value: afterRangeLinear,
        type: 'ramp',
      });
    } else {
      // Ancre le gain précédent juste à range.start pour éviter une rampe sur toute la section précédente
      events.push(
        { time: range.start, value: beforeRangeLinear, type: 'set' },
        { time: range.start + RAMP_EPSILON, value: rangeLinear, type: 'ramp' },
        { time: range.end, value: rangeLinear, type: 'set' },
        { time: range.end + RAMP_EPSILON, value: afterRangeLinear, type: 'ramp' },
      );
    }
  }

  return events
    .filter((event) => event.time > startTime && event.time <= duration + RAMP_EPSILON)
    .sort((a, b) => a.time - b.time);
}

/**
 * Extrait des pics normalisés [0..1] d'un AudioBuffer pour le rendu waveform.
 */
export function extractWaveformPeaks(
  buffer: AudioBuffer,
  sampleCount: number = WAVEFORM_SAMPLE_COUNT,
): number[] {
  const channelData = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel),
  );
  const samplesPerPeak = Math.max(1, Math.ceil(buffer.length / sampleCount));
  const peaks: number[] = [];

  for (let start = 0; start < buffer.length; start += samplesPerPeak) {
    const end = Math.min(buffer.length, start + samplesPerPeak);
    let peak = 0;
    for (const channel of channelData) {
      for (let sample = start; sample < end; sample++) {
        const v = Math.abs(channel[sample]);
        if (v > peak) peak = v;
      }
    }
    peaks.push(peak);
  }

  return peaks;
}

/**
 * Génère une courbe de saturation douce (overdrive rock) pour WaveShaperNode.
 */
export function createDistortionCurve(amount: number = 65, samples: number = 4096): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const drive = Math.max(0, amount) / 10;
  const norm = drive > 0 ? Math.tanh(drive) : 1;

  for (let i = 0; i < samples; i++) {
    const x = samples > 1 ? (i * 2) / (samples - 1) - 1 : 0;
    curve[i] = drive === 0 ? x : Math.tanh(x * drive) / norm;
  }

  return curve;
}
