/**
 * Pure audio duration parsing & resolution helpers for meeting recordings and uploads.
 * Inspects real container headers (WAV, OGG Opus/Vorbis, MP3 CBR & VBR via Xing/Info/VBRI
 * and full MPEG frame walk) so short or VBR audio files always record their exact duration.
 */

const MPEG1_L1_BITRATES = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0];
const MPEG1_L2_BITRATES = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0];
const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_L1_BITRATES = [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0];
const MPEG2_L23_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];

const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000], // MPEG 2.5
};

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

interface MpegFrameHeader {
  versionBits: number;
  layerBits: number;
  bitrateKbps: number;
  sampleRate: number;
  samplesPerFrame: number;
  frameLength: number;
  channelMode: number;
}

function parseMpegFrameHeader(buf: Buffer, offset: number): MpegFrameHeader | null {
  if (offset + 4 > buf.length) return null;
  if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) return null;

  const versionBits = (buf[offset + 1] >> 3) & 0x03;
  const layerBits = (buf[offset + 1] >> 1) & 0x03;
  const bitrateIdx = (buf[offset + 2] >> 4) & 0x0f;
  const sampleRateIdx = (buf[offset + 2] >> 2) & 0x03;
  const padding = (buf[offset + 2] >> 1) & 0x01;
  const channelMode = (buf[offset + 3] >> 6) & 0x03;

  if (versionBits === 1 || layerBits === 0 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
    return null;
  }

  const sampleRate = SAMPLE_RATES[versionBits]?.[sampleRateIdx] ?? 0;
  if (sampleRate <= 0) return null;

  let bitrateKbps = 0;
  if (versionBits === 3) {
    if (layerBits === 3) bitrateKbps = MPEG1_L1_BITRATES[bitrateIdx];
    else if (layerBits === 2) bitrateKbps = MPEG1_L2_BITRATES[bitrateIdx];
    else if (layerBits === 1) bitrateKbps = MPEG1_L3_BITRATES[bitrateIdx];
  } else {
    if (layerBits === 3) bitrateKbps = MPEG2_L1_BITRATES[bitrateIdx];
    else bitrateKbps = MPEG2_L23_BITRATES[bitrateIdx];
  }
  if (bitrateKbps <= 0) return null;

  let samplesPerFrame = 1152;
  let frameLength = 0;
  if (layerBits === 3) {
    samplesPerFrame = 384;
    frameLength = Math.floor((12 * bitrateKbps * 1000) / sampleRate + padding) * 4;
  } else if (layerBits === 2) {
    samplesPerFrame = 1152;
    frameLength = Math.floor((144 * bitrateKbps * 1000) / sampleRate) + padding;
  } else {
    samplesPerFrame = versionBits === 3 ? 1152 : 576;
    const coeff = versionBits === 3 ? 144 : 72;
    frameLength = Math.floor((coeff * bitrateKbps * 1000) / sampleRate) + padding;
  }

  if (frameLength < 4) return null;
  return {
    versionBits,
    layerBits,
    bitrateKbps,
    sampleRate,
    samplesPerFrame,
    frameLength,
    channelMode,
  };
}

function parseMp3DurationSec(buf: Buffer): number | null {
  if (buf.length < 16) return null;
  let offset = 0;

  // Skip ID3v2 header if present
  if (buf.toString('ascii', 0, 3) === 'ID3' && buf.length >= 10) {
    const tagSize =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    offset = 10 + tagSize;
  }

  // Exclude trailing ID3v1 tag if present
  let endLimit = buf.length;
  if (endLimit >= 128 && buf.toString('ascii', endLimit - 128, endLimit - 125) === 'TAG') {
    endLimit -= 128;
  }

  // Locate first valid MPEG frame sync
  const scanEnd = Math.min(endLimit - 4, offset + 16384);
  let firstPos = -1;
  let firstHeader: MpegFrameHeader | null = null;
  for (let i = offset; i < scanEnd; i += 1) {
    const h = parseMpegFrameHeader(buf, i);
    if (h) {
      // Confirm either next frame sync matches or buffer ends cleanly (or Xing/VBRI present)
      const nextOffset = i + h.frameLength;
      const hasSecondSync = nextOffset + 4 <= endLimit && parseMpegFrameHeader(buf, nextOffset) !== null;
      const looksSingleFrame = nextOffset <= endLimit && endLimit - nextOffset < 64;
      if (hasSecondSync || looksSingleFrame) {
        firstPos = i;
        firstHeader = h;
        break;
      }
    }
  }

  if (firstPos < 0 || !firstHeader) return null;

  // 1. Check Xing / Info VBR header inside first frame
  const sideInfoSize =
    firstHeader.versionBits === 3
      ? firstHeader.channelMode === 3
        ? 17
        : 32
      : firstHeader.channelMode === 3
        ? 9
        : 17;
  const xingOffset = firstPos + 4 + sideInfoSize;
  if (xingOffset + 12 <= Math.min(endLimit, firstPos + firstHeader.frameLength)) {
    const tag = buf.toString('ascii', xingOffset, xingOffset + 4);
    if (tag === 'Xing' || tag === 'Info') {
      const flags = buf.readUInt32BE(xingOffset + 4);
      if ((flags & 0x01) !== 0) {
        const totalFrames = buf.readUInt32BE(xingOffset + 8);
        if (totalFrames > 0) {
          return (totalFrames * firstHeader.samplesPerFrame) / firstHeader.sampleRate;
        }
      }
    }
  }

  // 2. Check VBRI header (always at offset +36 from frame header start)
  const vbriOffset = firstPos + 36;
  if (vbriOffset + 18 <= Math.min(endLimit, firstPos + firstHeader.frameLength)) {
    if (buf.toString('ascii', vbriOffset, vbriOffset + 4) === 'VBRI') {
      const totalFrames = buf.readUInt32BE(vbriOffset + 14);
      if (totalFrames > 0) {
        return (totalFrames * firstHeader.samplesPerFrame) / firstHeader.sampleRate;
      }
    }
  }

  // 3. Walk ALL MPEG frames to sum exact duration accurately for both VBR and CBR MP3s
  let pos = firstPos;
  let totalSec = 0;
  let frameCount = 0;
  const maxFrames = 500_000;
  while (pos + 4 <= endLimit && frameCount < maxFrames) {
    const h = parseMpegFrameHeader(buf, pos);
    if (!h) {
      // Resync forward within a small window in case of padding/garbage bytes
      let resynced = false;
      const resyncLimit = Math.min(endLimit - 4, pos + 2048);
      for (let j = pos + 1; j < resyncLimit; j += 1) {
        if (parseMpegFrameHeader(buf, j)) {
          pos = j;
          resynced = true;
          break;
        }
      }
      if (!resynced) break;
      continue;
    }
    if (pos + h.frameLength > endLimit + 4) break;
    totalSec += h.samplesPerFrame / h.sampleRate;
    frameCount += 1;
    pos += h.frameLength;
  }

  if (frameCount > 0 && totalSec > 0) {
    return totalSec;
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
