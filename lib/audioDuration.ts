/**
 * Pure audio duration parsing & resolution helpers for meeting recordings and uploads.
 * Inspects real container headers (WAV, OGG Opus/Vorbis, MP3) so short clips are never
 * falsely recorded with hardcoded fallback durations like 120s.
 */

const MPEG1_L3_BITRATES = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const MPEG2_L3_BITRATES = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

function parseWavDurationSec(buf: Buffer): number | null {
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let byteRate = 0;
  let dataSize = 0;
  let offset = 12;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;

    if (chunkId === 'fmt ' && dataStart + 16 <= buf.length) {
      const channels = buf.readUInt16LE(dataStart + 2);
      const sampleRate = buf.readUInt32LE(dataStart + 4);
      const headerByteRate = buf.readUInt32LE(dataStart + 8);
      const bitsPerSample = buf.readUInt16LE(dataStart + 14);
      byteRate =
        headerByteRate > 0
          ? headerByteRate
          : Math.floor((sampleRate * channels * bitsPerSample) / 8);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, Math.max(0, buf.length - dataStart));
      if (byteRate > 0 && dataSize > 0) {
        return dataSize / byteRate;
      }
    }

    // RIFF chunks are word-aligned (padded to even byte boundary)
    const step = 8 + chunkSize + (chunkSize % 2);
    if (step <= 8) break;
    offset += step;
  }

  if (byteRate > 0 && dataSize > 0) {
    return dataSize / byteRate;
  }
  return null;
}

function parseOggDurationSec(buf: Buffer): number | null {
  if (buf.length < 32 || buf.toString('ascii', 0, 4) !== 'OggS') {
    return null;
  }

  let sampleRate = 0;
  let preSkip = 0;

  const opusIdx = buf.indexOf(Buffer.from('OpusHead', 'ascii'), 0);
  if (opusIdx !== -1 && opusIdx + 12 <= buf.length) {
    sampleRate = 48000;
    preSkip = buf.readUInt16LE(opusIdx + 10);
  } else {
    const vorbisIdx = buf.indexOf(Buffer.from('\x01vorbis', 'latin1'), 0);
    if (vorbisIdx !== -1 && vorbisIdx + 16 <= buf.length) {
      sampleRate = buf.readUInt32LE(vorbisIdx + 12);
    }
  }

  if (sampleRate <= 0) return null;

  // Scan backwards for the last OggS page with a valid granule position
  for (let i = buf.length - 14; i >= 0; i -= 1) {
    if (
      buf[i] === 0x4f &&
      buf[i + 1] === 0x67 &&
      buf[i + 2] === 0x67 &&
      buf[i + 3] === 0x53
    ) {
      const low = buf.readUInt32LE(i + 6);
      const high = buf.readInt32LE(i + 10);
      if (high >= 0) {
        const granule = high * 0x100000000 + low;
        if (granule > preSkip) {
          return (granule - preSkip) / sampleRate;
        }
      }
    }
  }
  return null;
}

function parseMp3DurationSec(buf: Buffer): number | null {
  if (buf.length < 16) return null;
  let offset = 0;

  // Skip ID3v2 tag if present
  if (buf.toString('ascii', 0, 3) === 'ID3' && buf.length >= 10) {
    const tagSize =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    offset = 10 + tagSize;
  }

  const scanEnd = Math.min(buf.length - 4, offset + 4096);
  for (let i = offset; i < scanEnd; i += 1) {
    if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
      const versionBits = (buf[i + 1] >> 3) & 0x03;
      const layerBits = (buf[i + 1] >> 1) & 0x03;
      const bitrateIdx = (buf[i + 2] >> 4) & 0x0f;
      if (layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15) continue;

      const kbps =
        versionBits === 3
          ? MPEG1_L3_BITRATES[bitrateIdx]
          : versionBits === 2 || versionBits === 0
            ? MPEG2_L3_BITRATES[bitrateIdx]
            : 0;
      if (kbps > 0) {
        const audioBytes = Math.max(0, buf.length - i);
        return (audioBytes * 8) / (kbps * 1000);
      }
    }
  }
  return null;
}

export function parseAudioDurationSecFromBuffer(
  buf: Buffer,
  fileNameOrMime?: string
): number | null {
  if (!buf || buf.length === 0) return null;

  const wav = parseWavDurationSec(buf);
  if (wav !== null && Number.isFinite(wav) && wav > 0) {
    return Math.max(1, Math.round(wav));
  }

  const ogg = parseOggDurationSec(buf);
  if (ogg !== null && Number.isFinite(ogg) && ogg > 0) {
    return Math.max(1, Math.round(ogg));
  }

  const hint = (fileNameOrMime || '').toLowerCase();
  if (hint.includes('mp3') || hint.includes('mpeg') || buf.toString('ascii', 0, 3) === 'ID3') {
    const mp3 = parseMp3DurationSec(buf);
    if (mp3 !== null && Number.isFinite(mp3) && mp3 > 0) {
      return Math.max(1, Math.round(mp3));
    }
  }

  return null;
}

export function resolveMeetingDurationSec(params: {
  buffer?: Buffer | null;
  fileNameOrMime?: string;
  clientDurationSec?: unknown;
}): number {
  const parsedFromFile = params.buffer
    ? parseAudioDurationSecFromBuffer(params.buffer, params.fileNameOrMime)
    : null;
  if (parsedFromFile !== null) {
    return parsedFromFile;
  }

  const rawClient =
    params.clientDurationSec !== undefined &&
    params.clientDurationSec !== null &&
    String(params.clientDurationSec).trim() !== ''
      ? Number(params.clientDurationSec)
      : NaN;

  if (Number.isFinite(rawClient) && rawClient > 0) {
    return Math.max(1, Math.min(86400, Math.round(rawClient)));
  }

  return 1;
}
