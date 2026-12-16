import { describe, expect, it } from 'vitest';
import { encodeAudioBufferAsWav } from './audio-wav-encoder';

describe('encodeAudioBufferAsWav', () => {
  it('writes a little-endian 16-bit PCM WAV file', async () => {
    const samples = new Float32Array([-1, 0, 1, 1.5]);
    const buffer = {
      length: samples.length,
      numberOfChannels: 1,
      sampleRate: 8000,
      getChannelData: () => samples,
    } as unknown as AudioBuffer;

    const wav = encodeAudioBufferAsWav(buffer);
    const data = await wav.arrayBuffer();
    const view = new DataView(data);
    const text = new TextDecoder();

    expect(wav.type).toBe('audio/wav');
    expect(data.byteLength).toBe(44 + samples.length * 2);
    expect(text.decode(new Uint8Array(data, 0, 4))).toBe('RIFF');
    expect(text.decode(new Uint8Array(data, 8, 4))).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(8000);
    expect(view.getInt16(44, true)).toBe(-32768);
    expect(view.getInt16(46, true)).toBe(0);
    expect(view.getInt16(48, true)).toBe(32767);
    expect(view.getInt16(50, true)).toBe(32767);
  });
});
