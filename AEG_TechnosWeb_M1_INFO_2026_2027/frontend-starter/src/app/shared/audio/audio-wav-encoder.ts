export function encodeAudioBufferAsWav(audioBuffer: AudioBuffer): Blob {
  const channelCount = audioBuffer.numberOfChannels;
  const bytesPerSample = 2;
  const blockAlign = channelCount * bytesPerSample;
  const dataSize = audioBuffer.length * blockAlign;

  if (
    channelCount < 1 ||
    !Number.isSafeInteger(dataSize) ||
    dataSize > 0xffff_ffff - 36
  ) {
    throw new RangeError('The rendered audio is too large to encode as a WAV file.');
  }

  const wavData = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavData);
  const writeText = (offset: number, value: string): void => {
    for (let index = 0; index < value.length; index++) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, audioBuffer.sampleRate, true);
  view.setUint32(28, audioBuffer.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeText(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let frame = 0; frame < audioBuffer.length; frame++) {
    for (let channel = 0; channel < channelCount; channel++) {
      const sample = Math.max(-1, Math.min(1, audioBuffer.getChannelData(channel)[frame]));
      const pcmValue = Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff);
      view.setInt16(offset, pcmValue, true);
      offset += bytesPerSample;
    }
  }

  return new Blob([wavData], { type: 'audio/wav' });
}
