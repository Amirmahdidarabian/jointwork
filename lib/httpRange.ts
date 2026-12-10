export type ByteRangeParseResult =
  | { ok: true; start: number; end: number; length: number; contentRange: string }
  | { ok: false; status: 416; contentRange: string }
  | { ok: 'ignore' };

/**
 * RFC 9110 single byte-range parser supporting:
 * - explicit range: bytes=start-end
 * - open-ended range: bytes=start-
 * - suffix range: bytes=-suffixLength (last N bytes of file)
 */
export function parseByteRangeHeader(
  rangeHeader: string | null | undefined,
  totalSize: number
): ByteRangeParseResult {
  if (!rangeHeader || !rangeHeader.trim()) return { ok: 'ignore' };
  const trimmed = rangeHeader.trim();
  if (!/^bytes=/i.test(trimmed)) {
    return { ok: 'ignore' };
  }

  const invalid416 = (): ByteRangeParseResult => ({
    ok: false,
    status: 416,
    contentRange: `bytes */${Math.max(0, totalSize)}`,
  });

  if (!Number.isInteger(totalSize) || totalSize <= 0) {
    return invalid416();
  }

  const spec = trimmed.slice(6).trim();
  // Single byte range only (reject empty or multi-range specs with 416)
  if (!spec || spec.includes(',')) {
    return invalid416();
  }

  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) {
    return invalid416();
  }

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) {
    return invalid416();
  }

  let start: number;
  let end: number;

  if (!rawStart && rawEnd) {
    // Suffix byte range: bytes=-N => last N bytes of the representation
    const suffixLen = Number.parseInt(rawEnd, 10);
    if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) {
      return invalid416();
    }
    const clampedLen = Math.min(suffixLen, totalSize);
    start = totalSize - clampedLen;
    end = totalSize - 1;
  } else if (rawStart && !rawEnd) {
    // Open-ended range: bytes=start- => from start through end of file
    start = Number.parseInt(rawStart, 10);
    if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
      return invalid416();
    }
    end = totalSize - 1;
  } else {
    // Explicit range: bytes=start-end
    start = Number.parseInt(rawStart, 10);
    const parsedEnd = Number.parseInt(rawEnd, 10);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(parsedEnd) ||
      start < 0 ||
      parsedEnd < start ||
      start >= totalSize
    ) {
      return invalid416();
    }
    end = Math.min(parsedEnd, totalSize - 1);
  }

  const length = end - start + 1;
  return {
    ok: true,
    start,
    end,
    length,
    contentRange: `bytes ${start}-${end}/${totalSize}`,
  };
}
