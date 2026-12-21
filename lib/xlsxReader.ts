import zlib from 'node:zlib';

const MAX_XML_ENTRY_BYTES = 15 * 1024 * 1024; // 15 MB per XML entry
const MAX_TOTAL_DECOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB total guard against zip bombs
const MAX_ZIP_ENTRIES = 500;

export interface XlsxSheetRow {
  rowNumber: number;
  cells: string[];
}

interface ZipEntryMeta {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseZipEntries(buffer: Buffer): Map<string, ZipEntryMeta> {
  if (buffer.length < 22) {
    throw new Error('فایل اکسل نامعتبر یا ناقص است.');
  }
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ساختار فشرده فایل XLSX معتبر نیست.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error('تعداد اجزای داخل فایل XLSX بیش از سقف مجاز است.');
  }
  if (centralDirOffset + centralDirSize > buffer.length) {
    throw new Error('فهرست مرکزی فایل XLSX آسیب دیده است.');
  }

  const entries = new Map<string, ZipEntryMeta>();
  let pos = centralDirOffset;
  for (let idx = 0; idx < totalEntries && pos + 46 <= buffer.length; idx++) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const uncompressedSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer
      .subarray(pos + 46, pos + 46 + nameLen)
      .toString('utf8')
      .replace(/^\/+/, '');
    pos += 46 + nameLen + extraLen + commentLen;

    if (!name || name.includes('..')) continue;
    entries.set(name, {
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }
  return entries;
}

function readZipEntryUtf8(
  buffer: Buffer,
  entry: ZipEntryMeta,
  budget: { remaining: number }
): string {
  if (entry.uncompressedSize > MAX_XML_ENTRY_BYTES || entry.uncompressedSize > budget.remaining) {
    throw new Error('حجم محتوای استخراج‌شده فایل XLSX بیش از سقف مجاز است.');
  }
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error('سربرگ داخلی فایل XLSX معتبر نیست.');
  }
  const nameLen = buffer.readUInt16LE(offset + 26);
  const extraLen = buffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new Error('داده فشرده فایل XLSX ناقص است.');
  }
  const compressed = buffer.subarray(dataStart, dataEnd);
  let raw: Buffer;
  if (entry.method === 0) {
    raw = compressed;
  } else if (entry.method === 8) {
    raw = zlib.inflateRawSync(compressed, {
      maxOutputLength: Math.min(MAX_XML_ENTRY_BYTES, budget.remaining),
    });
  } else {
    throw new Error('روش فشرده‌سازی فایل XLSX پشتیبانی نمی‌شود.');
  }
  budget.remaining -= raw.length;
  if (budget.remaining < 0) {
    throw new Error('حجم کل محتوای فایل XLSX بیش از سقف مجاز است.');
  }
  // Some XLSX writers use an explicit namespace prefix for SpreadsheetML tags.
  return raw.toString('utf8').replace(/(<\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z_])/g, '$1');
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    const parts: string[] = [];
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(parts.join(''));
  }
  return strings;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (!letters) return -1;
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function resolveFirstWorksheetPath(
  buffer: Buffer,
  entries: Map<string, ZipEntryMeta>,
  budget: { remaining: number }
): string | null {
  const wbEntry = entries.get('xl/workbook.xml');
  const relsEntry = entries.get('xl/_rels/workbook.xml.rels');
  if (wbEntry && relsEntry) {
    const wbXml = readZipEntryUtf8(buffer, wbEntry, budget);
    const relsXml = readZipEntryUtf8(buffer, relsEntry, budget);
    const firstSheetMatch = /<sheet\b[^>]*\br:id="([^"]+)"/i.exec(wbXml);
    if (firstSheetMatch) {
      const relId = firstSheetMatch[1];
      const relRegex = new RegExp(
        `<Relationship\\b[^>]*\\bId="${relId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*\\bTarget="([^"]+)"`,
        'i'
      );
      const relMatch = relRegex.exec(relsXml);
      if (relMatch) {
        const target = relMatch[1].replace(/^\/+/, '');
        const fullPath = target.startsWith('xl/') ? target : `xl/${target}`;
        if (entries.has(fullPath)) return fullPath;
      }
    }
  }
  if (entries.has('xl/worksheets/sheet1.xml')) {
    return 'xl/worksheets/sheet1.xml';
  }
  for (const key of entries.keys()) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) return key;
  }
  return null;
}

/**
 * Zero-dependency, memory-bounded reader for the first worksheet of an .xlsx workbook.
 * Supports shared strings, inline strings, numeric values, and sparse column references.
 */
export function readXlsxFirstSheetRows(buffer: Buffer): XlsxSheetRow[] {
  const entries = parseZipEntries(buffer);
  const budget = { remaining: MAX_TOTAL_DECOMPRESSED_BYTES };

  const sheetPath = resolveFirstWorksheetPath(buffer, entries, budget);
  if (!sheetPath) return [];

  const sharedStringsEntry = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsEntry
    ? parseSharedStrings(readZipEntryUtf8(buffer, sharedStringsEntry, budget))
    : [];

  const sheetEntry = entries.get(sheetPath);
  if (!sheetEntry) return [];
  const sheetXml = readZipEntryUtf8(buffer, sheetEntry, budget);

  const rows: XlsxSheetRow[] = [];
  const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;
  let autoRowNum = 0;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    autoRowNum += 1;
    const rowAttrs = rowMatch[1];
    const rowBody = rowMatch[2];
    const rAttrMatch = /\br="(\d+)"/.exec(rowAttrs);
    const rowNumber = rAttrMatch ? Number.parseInt(rAttrMatch[1], 10) : autoRowNum;

    const cells: string[] = [];
    const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2] || '';
      const refMatch = /\br="([A-Za-z]+\d+)"/.exec(attrs);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : fallbackCol;
      fallbackCol = colIdx + 1;
      if (colIdx < 0 || colIdx > 64) continue;

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 's') {
        const vMatch = /<v>([\s\S]*?)<\/v>/.exec(inner);
        const idx = vMatch ? Number.parseInt(vMatch[1].trim(), 10) : -1;
        value = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
      } else if (cellType === 'inlineStr') {
        const parts: string[] = [];
        const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(inner)) !== null) {
          parts.push(decodeXmlEntities(tMatch[1]));
        }
        value = parts.join('');
      } else {
        const vMatch = /<v>([\s\S]*?)<\/v>/.exec(inner);
        value = vMatch ? decodeXmlEntities(vMatch[1]) : '';
      }

      while (cells.length <= colIdx) cells.push('');
      cells[colIdx] = value;
    }

    rows.push({ rowNumber, cells });
  }

  return rows;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a valid minimal .xlsx ZIP archive in memory (useful for tests and export templates).
 */
export function buildMinimalXlsxBuffer(rows: string[][]): Buffer {
  const rowXml = rows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellsXml = cells
        .map((val, cIdx) => {
          const colLetter = String.fromCharCode(65 + cIdx);
          return `<c r="${colLetter}${rNum}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  const files: Array<{ name: string; content: Buffer }> = [
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'utf8'
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        'utf8'
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`,
        'utf8'
      ),
    },
  ];

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const compressed = zlib.deflateRawSync(file.content);
    const checksum = crc32(file.content);

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(file.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(file.content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    localParts.push(localHeader, compressed);
    centralParts.push(centralHeader);
    offset += localHeader.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}
