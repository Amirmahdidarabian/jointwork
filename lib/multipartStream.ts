import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TEMP_UPLOADS_DIR } from './db';

export class MultipartUploadError extends Error {
  readonly code: 'INVALID_HEADER' | 'LIMIT_EXCEEDED' | 'ABORTED' | 'MALFORMED';
  readonly httpStatus: number;

  constructor(
    code: 'INVALID_HEADER' | 'LIMIT_EXCEEDED' | 'ABORTED' | 'MALFORMED',
    httpStatus: number,
    message: string
  ) {
    super(message);
    this.name = 'MultipartUploadError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface StreamedUploadFile {
  fieldName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  tempPath: string;
  sha256?: string;
}

export interface StreamMultipartOptions {
  maxFileBytes: number;
  maxFileBytesForPart?: (meta: {
    fieldName: string;
    fileName: string;
    mimeType: string;
    fieldsSoFar: Record<string, string>;
  }) => { maxBytes: number; errorMessage?: string };
  maxFieldBytes?: number;
  maxFields?: number;
  maxFiles?: number;
  tempDir?: string;
  computeSha256?: boolean;
  limitExceededMessage?: string;
}

export interface StreamMultipartResult {
  fields: Record<string, string>;
  files: StreamedUploadFile[];
  getFile: (fieldName?: string) => StreamedUploadFile | undefined;
  cleanup: () => void;
}

function extractBoundary(contentType: string): string | null {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const raw = match?.[1] || match?.[2] || '';
  return raw.trim() || null;
}

function parsePartHeaders(headerText: string): {
  fieldName: string;
  fileName?: string;
  mimeType: string;
} {
  const lines = headerText.split(/\r\n/);
  let fieldName = '';
  let fileName: string | undefined;
  let mimeType = 'application/octet-stream';

  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === 'content-disposition') {
      const nameMatch = /\bname="([^"]*)"/i.exec(val);
      if (nameMatch) fieldName = nameMatch[1];

      const starMatch = /\bfilename\*=UTF-8''([^;\s]+)/i.exec(val);
      if (starMatch) {
        try {
          fileName = decodeURIComponent(starMatch[1]);
        } catch {
          fileName = starMatch[1];
        }
      } else {
        const fileMatch = /\bfilename="([^"]*)"/i.exec(val);
        if (fileMatch) {
          fileName = fileMatch[1];
        }
      }
    } else if (key === 'content-type' && val) {
      mimeType = val.split(';')[0].trim().toLowerCase() || 'application/octet-stream';
    }
  }

  return { fieldName, fileName, mimeType };
}

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors
  }
}

async function writeChunkWithBackpressure(ws: fs.WriteStream, chunk: Buffer): Promise<void> {
  if (chunk.length === 0) return;
  if (!ws.write(chunk)) {
    await new Promise<void>((resolve, reject) => {
      const onDrain = () => {
        ws.off('error', onError);
        resolve();
      };
      const onError = (err: Error) => {
        ws.off('drain', onDrain);
        reject(err);
      };
      ws.once('drain', onDrain);
      ws.once('error', onError);
    });
  }
}

async function finishWriteStream(ws: fs.WriteStream): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    ws.once('finish', () => resolve());
    ws.once('error', (err) => reject(err));
    ws.end();
  });
}

function destroyWriteStream(ws: fs.WriteStream | null): Promise<void> {
  if (!ws) return Promise.resolve();
  return new Promise<void>((resolve) => {
    if (ws.destroyed || ws.closed) {
      resolve();
      return;
    }
    ws.once('close', () => resolve());
    ws.once('error', () => resolve());
    ws.destroy();
  });
}

/**
 * True streaming RFC 7578 multipart/form-data parser.
 * Streams file parts directly to bounded temporary files on disk without
 * calling req.formData() or buffering complete files in memory.
 * Enforces byte limits in-flight independent of Content-Length and guarantees
 * automatic cleanup of temporary files on limit overflow, client disconnect, or errors.
 */
export async function parseMultipartStream(
  req: {
    headers: { get: (name: string) => string | null };
    body: ReadableStream<Uint8Array> | null;
    signal?: AbortSignal;
  },
  options: StreamMultipartOptions
): Promise<StreamMultipartResult> {
  const contentType = req.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw new MultipartUploadError(
      'INVALID_HEADER',
      400,
      'نوع محتوای درخواست باید multipart/form-data باشد.'
    );
  }
  const boundary = extractBoundary(contentType);
  if (!boundary) {
    throw new MultipartUploadError(
      'INVALID_HEADER',
      400,
      'مرز (boundary) درخواست بارگذاری فایل معتبر نیست.'
    );
  }
  if (!req.body) {
    throw new MultipartUploadError('MALFORMED', 400, 'بدنه درخواست بارگذاری فایل خالی است.');
  }

  const tempDir = options.tempDir ?? TEMP_UPLOADS_DIR;
  fs.mkdirSync(tempDir, { recursive: true });

  const maxFieldBytes = options.maxFieldBytes ?? 2 * 1024 * 1024; // 2 MB for JSON text fields
  const maxFields = options.maxFields ?? 50;
  const maxFiles = options.maxFiles ?? 2;
  const maxHeaderBytes = 16 * 1024;

  const firstBoundary = Buffer.from(`--${boundary}`);
  const nextDelimiter = Buffer.from(`\r\n--${boundary}`);
  const headerEndMarker = Buffer.from('\r\n\r\n');

  const fields: Record<string, string> = {};
  const files: StreamedUploadFile[] = [];
  const createdTempPaths = new Set<string>();

  let activeFile: {
    fieldName: string;
    fileName: string;
    mimeType: string;
    tempPath: string;
    ws: fs.WriteStream;
    hash: crypto.Hash | null;
    sizeBytes: number;
    maxBytes: number;
    limitMessage: string;
  } | null = null;

  let activeField: {
    fieldName: string;
    chunks: Buffer[];
    sizeBytes: number;
  } | null = null;

  const cleanup = () => {
    for (const p of createdTempPaths) {
      safeUnlink(p);
    }
    createdTempPaths.clear();
  };

  type ParserState = 'PREAMBLE' | 'AFTER_BOUNDARY' | 'HEADERS' | 'BODY' | 'DONE';
  let state: ParserState = 'PREAMBLE';
  let pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  let fieldCount = 0;

  const reader = req.body.getReader();

  const emitBodyChunk = async (chunk: Buffer) => {
    if (chunk.length === 0) return;
    if (activeFile) {
      activeFile.sizeBytes += chunk.length;
      if (activeFile.sizeBytes > activeFile.maxBytes) {
        throw new MultipartUploadError('LIMIT_EXCEEDED', 413, activeFile.limitMessage);
      }
      if (activeFile.hash) activeFile.hash.update(chunk);
      await writeChunkWithBackpressure(activeFile.ws, chunk);
    } else if (activeField) {
      activeField.sizeBytes += chunk.length;
      if (activeField.sizeBytes > maxFieldBytes) {
        throw new MultipartUploadError(
          'LIMIT_EXCEEDED',
          413,
          'حجم فیلدهای متنی درخواست بیش از سقف مجاز است.'
        );
      }
      activeField.chunks.push(Buffer.from(chunk));
    }
  };

  const closeCurrentPart = async () => {
    if (activeFile) {
      const finished = activeFile;
      activeFile = null;
      await finishWriteStream(finished.ws);
      files.push({
        fieldName: finished.fieldName,
        fileName: finished.fileName,
        mimeType: finished.mimeType,
        sizeBytes: finished.sizeBytes,
        tempPath: finished.tempPath,
        sha256: finished.hash ? finished.hash.digest('hex') : undefined,
      });
    } else if (activeField) {
      const finished = activeField;
      activeField = null;
      if (finished.fieldName) {
        fields[finished.fieldName] = Buffer.concat(finished.chunks).toString('utf8');
      }
    }
  };

  const processBuffer = async () => {
    let progressed = true;
    while (progressed && state !== 'DONE') {
      progressed = false;

      if (state === 'PREAMBLE') {
        const idx = pending.indexOf(firstBoundary);
        if (idx !== -1) {
          pending = pending.subarray(idx + firstBoundary.length);
          state = 'AFTER_BOUNDARY';
          progressed = true;
        } else if (pending.length > firstBoundary.length + 1024) {
          // Discard preamble noise while keeping boundary overlap
          pending = pending.subarray(pending.length - firstBoundary.length);
        }
      } else if (state === 'AFTER_BOUNDARY') {
        if (pending.length < 2) return;
        if (pending[0] === 0x2d && pending[1] === 0x2d) {
          // "--" closing boundary reached
          state = 'DONE';
          pending = Buffer.alloc(0);
          return;
        }
        if (pending[0] === 0x0d && pending[1] === 0x0a) {
          pending = pending.subarray(2);
          state = 'HEADERS';
          progressed = true;
        } else {
          throw new MultipartUploadError(
            'MALFORMED',
            400,
            'ساختار بخش‌های فایل بارگذاری‌شده معتبر نیست.'
          );
        }
      } else if (state === 'HEADERS') {
        const idx = pending.indexOf(headerEndMarker);
        if (idx === -1) {
          if (pending.length > maxHeaderBytes) {
            throw new MultipartUploadError(
              'MALFORMED',
              400,
              'سربرگ بخش فایل بارگذاری‌شده بیش از حد طولانی است.'
            );
          }
          return;
        }
        const headerStr = pending.subarray(0, idx).toString('utf8');
        pending = pending.subarray(idx + 4);

        const meta = parsePartHeaders(headerStr);
        if (meta.fileName !== undefined) {
          if (files.length >= maxFiles) {
            throw new MultipartUploadError(
              'LIMIT_EXCEEDED',
              400,
              'تعداد فایل‌های ارسالی در یک درخواست بیش از حد مجاز است.'
            );
          }
          const cleanFileName = path.basename(meta.fileName || 'upload.bin') || 'upload.bin';
          const customLimit = options.maxFileBytesForPart?.({
            fieldName: meta.fieldName,
            fileName: cleanFileName,
            mimeType: meta.mimeType,
            fieldsSoFar: fields,
          });
          const maxBytes = customLimit?.maxBytes ?? options.maxFileBytes;
          const limitMessage =
            customLimit?.errorMessage ||
            options.limitExceededMessage ||
            'حجم فایل ارسالی از سقف مجاز بیشتر است.';

          const tempPath = path.join(tempDir, `tmp_${process.pid}_${crypto.randomUUID()}.part`);
          createdTempPaths.add(tempPath);
          const ws = fs.createWriteStream(tempPath, { mode: 0o600 });
          activeFile = {
            fieldName: meta.fieldName || 'file',
            fileName: cleanFileName,
            mimeType: meta.mimeType,
            tempPath,
            ws,
            hash: options.computeSha256 ? crypto.createHash('sha256') : null,
            sizeBytes: 0,
            maxBytes,
            limitMessage,
          };
        } else {
          fieldCount += 1;
          if (fieldCount > maxFields) {
            throw new MultipartUploadError(
              'LIMIT_EXCEEDED',
              400,
              'تعداد فیلدهای فرم بیش از سقف مجاز است.'
            );
          }
          activeField = {
            fieldName: meta.fieldName,
            chunks: [],
            sizeBytes: 0,
          };
        }

        state = 'BODY';
        progressed = true;
      } else if (state === 'BODY') {
        const idx = pending.indexOf(nextDelimiter);
        if (idx !== -1) {
          await emitBodyChunk(pending.subarray(0, idx));
          await closeCurrentPart();
          pending = pending.subarray(idx + nextDelimiter.length);
          state = 'AFTER_BOUNDARY';
          progressed = true;
        } else {
          const keepTail = nextDelimiter.length - 1;
          if (pending.length > keepTail) {
            const flushEnd = pending.length - keepTail;
            await emitBodyChunk(pending.subarray(0, flushEnd));
            pending = Buffer.from(pending.subarray(flushEnd));
          }
          return;
        }
      }
    }
  };

  const getState = (): ParserState => state;
  const getActiveFile = () => activeFile;

  try {
    while (getState() !== 'DONE') {
      if (req.signal?.aborted) {
        throw new MultipartUploadError('ABORTED', 499, 'اتصال هنگام بارگذاری فایل قطع شد.');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
        await processBuffer();
      }
    }

    if (getState() !== 'DONE') {
      throw new MultipartUploadError(
        'ABORTED',
        400,
        'بارگذاری فایل پیش از تکمیل قطع شد و هیچ داده‌ای ذخیره نشد.'
      );
    }

    return {
      fields,
      files,
      getFile: (fieldName?: string) =>
        fieldName ? files.find((f) => f.fieldName === fieldName) : files[0],
      cleanup,
    };
  } catch (err) {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors
    }
    const openFile = getActiveFile();
    if (openFile) {
      await destroyWriteStream(openFile.ws);
      activeFile = null;
    }
    activeField = null;
    cleanup();
    if (err instanceof MultipartUploadError) throw err;
    throw new MultipartUploadError(
      'ABORTED',
      400,
      'دریافت فایل بارگذاری‌شده با خطا یا قطع اتصال متوقف شد.'
    );
  }
}
