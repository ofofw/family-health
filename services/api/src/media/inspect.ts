// 原件结构校验（第一版，不依赖原生图像库）：按魔数识别实际媒体类型并做最小可解码性检查。
// JPEG/PNG/WebP：解析头部的尺寸信息并确认关键数据块存在；PDF：确认头尾标记并统计页数。
// 这是"明显不可解码"的拦截，不是完整解码——完整解码留给后续切片或识别端口。
export type MediaType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
export const MEDIA_TYPES: readonly MediaType[] = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MEDIA_TYPE_SET = new Set<string>(MEDIA_TYPES);
export const isMediaType = (v: unknown): v is MediaType => typeof v === 'string' && MEDIA_TYPE_SET.has(v);

/** DEC-015：图片 ≤ 20 MiB，PDF ≤ 50 MiB 且 ≤ 200 页。 */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_PDF_PAGES = 200;
export const maxBytes = (mediaType: MediaType): number => (mediaType === 'application/pdf' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES);

export interface Inspected {
  mediaType: MediaType;
  pageCount: number;
  width: number | null;
  height: number | null;
}
export type InspectFailure = 'undecodable' | 'too_many_pages';
export type InspectResult = { ok: true; info: Inspected } | { ok: false; reason: InspectFailure };

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const startsWith = (buf: Buffer, sig: Buffer): boolean => buf.length >= sig.length && buf.subarray(0, sig.length).equals(sig);

/** 按字节魔数识别媒体类型；无法识别返回 null。 */
export function sniffMediaType(buf: Buffer): MediaType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (startsWith(buf, PNG_SIG)) return 'image/png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
}

function jpegSize(buf: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // EOI/SOF 之前就结束或开始扫描：没有尺寸段
    const len = buf.readUInt16BE(i + 2);
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (i + 9 > buf.length) return null;
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

function pngSize(buf: Buffer): { width: number; height: number } | null {
  let i = 8;
  let size: { width: number; height: number } | null = null;
  let sawIdat = false;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('ascii', i + 4, i + 8);
    if (type === 'IHDR') {
      if (len < 13 || i + 8 + 13 > buf.length) return null;
      const width = buf.readUInt32BE(i + 8);
      const height = buf.readUInt32BE(i + 12);
      if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) return null;
      size = { width, height };
    } else if (type === 'IDAT') {
      sawIdat = true;
    } else if (type === 'IEND') {
      return size && sawIdat ? size : null;
    }
    i += 12 + len;
  }
  return null;
}

function webpSize(buf: Buffer): { width: number; height: number } | null {
  let i = 12;
  while (i + 8 <= buf.length) {
    const len = buf.readUInt32LE(i + 4);
    const type = buf.toString('ascii', i, i + 4);
    const data = buf.subarray(i + 8, i + 8 + len);
    if (type === 'VP8L') {
      if (data.length < 5 || data[0] !== 0x2f) return null;
      const bits = data.readUInt32LE(1);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (type === 'VP8 ') {
      // 简单有损帧：3 字节帧标签（bit0=0 关键帧）+ 起始码 9d 01 2a + 宽/高（14 位，偏移 6/8）
      if (data.length < 10 || (data[0]! & 1) !== 0 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) return null;
      const width = data.readUInt16LE(6) & 0x3fff;
      const height = data.readUInt16LE(8) & 0x3fff;
      if (width === 0 || height === 0) return null;
      return { width, height };
    }
    i += 8 + len + (len & 1);
  }
  return null;
}

/** 统计 PDF 页数：优先数 /Type /Page 对象；页对象在对象流里时回退到根 Pages 的 /Count；都没有返回 null。 */
export function pdfPageCount(buf: Buffer): number | null {
  if (!buf.subarray(0, Math.min(buf.length, 1024)).toString('latin1').includes('%PDF-')) return null;
  const text = buf.toString('latin1');
  if (!text.includes('%%EOF')) return null;
  let pages = 0;
  for (const _m of text.matchAll(/\/Type\s*\/Page(?![s\w])/g)) pages++;
  if (pages > 0) return pages;
  let max = 0;
  for (const m of text.matchAll(/\/Type\s*\/Pages[\s\S]{0,4096}?\/Count\s+(\d+)/g)) max = Math.max(max, Number(m[1]));
  return max > 0 ? max : null;
}

/** 按声明类型检查字节流：实际类型与声明不符、无法解码 → undecodable；PDF 超页 → too_many_pages。 */
export function inspect(buf: Buffer, declared: MediaType): InspectResult {
  const actual = sniffMediaType(buf);
  if (actual !== declared) return { ok: false, reason: 'undecodable' };
  if (declared === 'application/pdf') {
    const pages = pdfPageCount(buf);
    if (pages === null) return { ok: false, reason: 'undecodable' };
    if (pages > MAX_PDF_PAGES) return { ok: false, reason: 'too_many_pages' };
    return { ok: true, info: { mediaType: declared, pageCount: pages, width: null, height: null } };
  }
  const size = declared === 'image/jpeg' ? jpegSize(buf) : declared === 'image/png' ? pngSize(buf) : webpSize(buf);
  if (!size) return { ok: false, reason: 'undecodable' };
  return { ok: true, info: { mediaType: declared, pageCount: 1, width: size.width, height: size.height } };
}

/** 请求头 Content-Type（可带参数）→ 规范媒体类型；不支持的类型或缺失返回 null。 */
export function headerMediaType(header: unknown): MediaType | null {
  if (typeof header !== 'string') return null;
  const base = header.split(';')[0]!.trim().toLowerCase();
  return isMediaType(base) ? base : null;
}
