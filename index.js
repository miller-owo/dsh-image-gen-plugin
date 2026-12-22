import { access, constants, lstat, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, parse, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';

export const name = 'image-generation';

export const inject = ['tools'];
const configFields = {
  apiUrl: z.string().default('https://api.openai.com/v1').volatile(),

  secret: z.string().default('').volatile(),
  model: z.string().default('gpt-image-2.6-flare').volatile(),
  count: z.number().default(1).volatile(),
  outputFormat: z.string().default('png').volatile(),
  outputCompression: z.number().default(100).volatile(),
  moderation: z.string().default('auto').volatile(),
  background: z.string().default('auto').volatile(),

  complexity: z.string().default('auto').volatile(),

  safetyIdentifier: z.string().default('').volatile(),

  user: z.string().default('').volatile(),
  outputDir: z.string().default('').volatile(),

  fileNameFormat: z.string().default('{time}-{prompt}').volatile(),

  defaultResolution: z.string().default('auto').volatile(),
  requestTimeoutSec: z.number().default(600).volatile(),

  maxEdge: z.number().default(3840).volatile(),

  sendsModeration: z.boolean().default(true).volatile(),
  sendsOutputCompression: z.boolean().default(true).volatile(),
  sendsComplexity: z.boolean().default(true).volatile(),
};
export const Config = z.object(configFields);

const DEFAULT_OUTPUT_DIR = fileURLToPath(new URL('./assets/', import.meta.url));

const BACKGROUNDS = ['auto', 'transparent', 'opaque'];
export const OUTPUT_FORMATS = ['png', 'jpeg', 'webp', 'gif', 'svg'];
export const COMPLEXITIES = ['low', 'medium', 'high'];

const TRANSPARENT_FORMATS = ['png', 'webp'];

const GIF_MIN_FRAMES = 2;
const GIF_MAX_FRAMES = 16;
const GIF_DEFAULT_FRAMES = 9;
const GIF_MIN_FRAME_MS = 20;
const GIF_MAX_FRAME_MS = 2000;
const GIF_DEFAULT_FRAME_MS = 200;
const GIF_FRAME_MS_STEP = 10;

const SAFETY_IDENTIFIER_MAX = 128;

const MAX_MARKUP_PIXELS = 16777216;

const MAX_PROMPT_CHARS = 32000;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

const MAX_BASE64_CHARS = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 8;
const MAX_NAME_ATTEMPTS = 50;
const MAX_RETRY_WAIT_MS = 30000;
const SIZE_STEP = 16;

export const QUALITIES = ['low', 'medium', 'high', 'xhigh', 'max'];

const DEFAULT_QUALITY = 'high';

const MIN_PIXELS = 655360;
const MAX_PIXELS = 8294400;

export function inspectSize(value, limits = {}) {
  const maxEdge = limits.maxEdge ?? 3840;
  const minPixels = limits.minPixels ?? MIN_PIXELS;
  const maxPixels = limits.maxPixels ?? MAX_PIXELS;
  const match = /^(\d{2,5})x(\d{2,5})$/i.exec(String(value ?? '').trim());
  if (!match) return { ok: false, reason: 'format' };
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!width || !height) return { ok: false, reason: 'format' };
  const sized = { width, height };
  if (width % SIZE_STEP !== 0 || height % SIZE_STEP !== 0) return { ok: false, reason: 'step', ...sized };
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  if (long / short > 3) return { ok: false, reason: 'ratio', ...sized };
  if (long > maxEdge) return { ok: false, reason: 'cap', ...sized, maxEdge };
  const pixels = width * height;
  if (pixels < minPixels) return { ok: false, reason: 'floor', ...sized, minPixels };
  if (pixels > maxPixels) return { ok: false, reason: 'ceiling', ...sized, maxPixels };
  return { ok: true, value: `${width}x${height}`, ...sized, pixels };
}

export function parseSize(value, limits = {}) {
  const verdict = inspectSize(value, limits);
  if (verdict.ok) return verdict.value;
  if (verdict.reason === 'format') {
    fail(`Invalid resolution "${value}". Use "auto" or WIDTHxHEIGHT such as 1536x864.`);
  }
  if (verdict.reason === 'step') {
    fail(`Resolution ${verdict.width}x${verdict.height} is not a multiple of ${SIZE_STEP}; every side must be.`);
  }
  if (verdict.reason === 'cap') {
    fail(`Resolution ${verdict.width}x${verdict.height} exceeds ${verdict.maxEdge} on its longest edge.`);
  }
  if (verdict.reason === 'ratio') {
    fail(`Resolution ${verdict.width}x${verdict.height} is wider than 3:1; the endpoint refuses it.`);
  }
  if (verdict.reason === 'floor') {
    fail(`Resolution ${verdict.width}x${verdict.height} covers ${verdict.width * verdict.height} pixels, under the ${verdict.minPixels} the endpoint needs.`);
  }
  fail(
    `Resolution ${verdict.width}x${verdict.height} covers ${verdict.width * verdict.height} pixels, over the ${verdict.maxPixels} the endpoint accepts. A ${verdict.width} square sits above that ceiling; 2880x2880 is the largest square that fits.`,
  );
}

const PRESET_SHAPES = [
  [1, 1],
  [4, 3],
  [3, 4],
  [3, 2],
  [2, 3],
  [16, 9],
  [9, 16],
  [2, 1],
  [1, 2],
  [5, 4],
  [4, 5],
  [21, 9],
];

export function presetSizes(limits = {}) {
  const maxEdge = limits.maxEdge ?? 3840;
  const sizes = [];
  const add = (size) => {
    if (inspectSize(size, limits).ok && !sizes.includes(size)) sizes.push(size);
  };
  for (const [width, height] of PRESET_SHAPES) {
    for (const edge of [1024, 2048, maxEdge]) {
      const step = Math.max(1, Math.floor(edge / Math.max(width, height) / SIZE_STEP)) * SIZE_STEP;
      add(`${step * width}x${step * height}`);
    }
  }
  return sizes;
}

function effectiveConfig(config) {
  // All declared fields are scalars. Never walk arbitrary loader metadata or follow cycles.
  const source = typeof config?.get === 'function' ? config.get() : config;
  const raw = {};
  for (const key of Object.keys(configFields)) {
    const field = source?.[key];
    const value = typeof field?.get === 'function' ? field.get() : field;
    if (value != null && typeof value === 'object') fail(`Invalid image generation setting: ${key}.`);
    raw[key] = value;
  }
  return {
    apiUrl: String(raw.apiUrl ?? '').trim(),
    secret: String(raw.secret ?? '').trim(),
    model: String(raw.model ?? 'gpt-image-2.6-flare').trim(),
    count: Number(raw.count ?? 1),
    outputFormat: String(raw.outputFormat ?? 'png').trim(),
    outputCompression: Number(raw.outputCompression ?? 100),
    moderation: String(raw.moderation ?? 'auto').trim().toLowerCase() || 'auto',
    background: String(raw.background ?? 'auto').trim(),
    complexity: String(raw.complexity ?? 'auto').trim().toLowerCase() || 'auto',
    safetyIdentifier: String(raw.safetyIdentifier ?? '').trim(),
    user: String(raw.user ?? '').trim(),
    outputDir: String(raw.outputDir ?? '').trim(),
    fileNameFormat: String(raw.fileNameFormat ?? '').trim() || DEFAULT_FILE_NAME_PATTERN,
    defaultResolution: String(raw.defaultResolution ?? 'auto').trim() || 'auto',
    requestTimeoutSec: Number(raw.requestTimeoutSec ?? 600),
    maxEdge: Number(raw.maxEdge ?? 3840),
    sendsModeration: raw.sendsModeration !== false,
    sendsOutputCompression: raw.sendsOutputCompression !== false,
    sendsComplexity: raw.sendsComplexity !== false,
  };
}

function fail(message) {
  throw new Error(message);
}

function normalizeFormat(value, config) {
  const requested = String(value ?? '').trim().toLowerCase();
  const format = requested || String(config.outputFormat ?? '').trim().toLowerCase() || 'png';
  if (!OUTPUT_FORMATS.includes(format)) {
    fail(`Unsupported output format "${value ?? format}". Use one of: ${OUTPUT_FORMATS.join(', ')}.`);
  }
  return format;
}

function normalizeComplexity(value, config) {
  const requested = String(value ?? '').trim().toLowerCase();
  const complexity = requested || config.complexity || 'auto';
  if (complexity !== 'auto' && !COMPLEXITIES.includes(complexity)) {
    fail(`Unsupported complexity "${value}". Use one of: auto, ${COMPLEXITIES.join(', ')}.`);
  }
  return complexity;
}

function normalizeFrames(value) {
  if (value === undefined || value === null || value === '') return GIF_DEFAULT_FRAMES;
  const frames = Number(value);
  if (!Number.isInteger(frames) || frames < GIF_MIN_FRAMES || frames > GIF_MAX_FRAMES) {
    fail(`frames must be an integer between ${GIF_MIN_FRAMES} and ${GIF_MAX_FRAMES} for GIF output.`);
  }
  return frames;
}

function normalizeFrameDuration(value) {
  if (value === undefined || value === null || value === '') return GIF_DEFAULT_FRAME_MS;
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw < GIF_MIN_FRAME_MS || raw > GIF_MAX_FRAME_MS) {
    fail(`frameDurationMs must be between ${GIF_MIN_FRAME_MS} and ${GIF_MAX_FRAME_MS} milliseconds for GIF output.`);
  }

  return Math.min(GIF_MAX_FRAME_MS, Math.max(GIF_MIN_FRAME_MS, Math.round(raw / GIF_FRAME_MS_STEP) * GIF_FRAME_MS_STEP));
}

function safetyIdentifierOf(config) {
  const identifier = String(config.safetyIdentifier ?? '').trim();
  if (!identifier) return '';
  if ([...identifier].length > SAFETY_IDENTIFIER_MAX) {
    fail(`A safety identifier can carry at most ${SAFETY_IDENTIFIER_MAX} characters.`);
  }
  return identifier;
}

function normalizeBackground(value, config, format = config.outputFormat) {
  const requested = String(value ?? '').trim();
  const background = (requested || config.background || 'auto').toLowerCase();
  if (!BACKGROUNDS.includes(background)) {
    fail(`Unsupported background "${value}". Use one of: ${BACKGROUNDS.join(', ')}.`);
  }
  if (background === 'transparent' && !TRANSPARENT_FORMATS.includes(format)) {
    fail(`A transparent background needs png or webp output; ${format} cannot carry it.`);
  }
  return background;
}

export function outputDirOf(config) {
  return config.outputDir ? resolve(config.outputDir) : DEFAULT_OUTPUT_DIR;
}

function normalizeSourcePaths(value) {
  if (value === undefined || value === null || value === '') return [];
  // Arrays are already delimited. A semicolon can be part of an actual filename.
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n;]+/) : [];
  const paths = [];
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (trimmed && !paths.includes(trimmed)) paths.push(trimmed);
  }
  return paths;
}

function commonFields(config, prompt, size, count, background, quality, options = {}) {
  const format = options.format ?? config.outputFormat;
  const fields = {
    model: config.model,
    prompt,
    n: count,
    size,
    quality,
    output_format: format,
    background,
  };

  const complexity = options.complexity ?? config.complexity ?? 'auto';
  if (complexity !== 'auto' && config.sendsComplexity) {
    fields.complexity = complexity;
  }
  if (config.sendsModeration && config.moderation && config.moderation !== 'auto') {
    fields.moderation = config.moderation;
  }
  if (config.sendsOutputCompression && (format === 'jpeg' || format === 'webp')) {
    fields.output_compression = Math.min(100, Math.max(0, Math.round(config.outputCompression)));
  }
  if (format === 'gif') {
    fields.frame_count = options.frames ?? GIF_DEFAULT_FRAMES;
    fields.frame_duration_ms = options.frameDurationMs ?? GIF_DEFAULT_FRAME_MS;
  }

  const safetyIdentifier = safetyIdentifierOf(config);
  if (safetyIdentifier) fields.safety_identifier = safetyIdentifier;
  else if (config.user) fields.user = config.user;
  return fields;
}

function buildBody(config, prompt, size, count, background, quality, options = {}) {
  return commonFields(config, prompt, size, count, background, quality, options);
}

function buildEditForm(config, prompt, size, count, background, quality, sources, options = {}) {
  return { fields: commonFields(config, prompt, size, count, background, quality, options), sources };
}

const MAX_SOURCE_BYTES = 50 * 1024 * 1024;

const MAX_SOURCE_IMAGES = 16;

function safeFileName(name) {
  const base = basename(String(name ?? ''));
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f"\\/]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || 'image.png';
}

function checkBeforeRequest(signal) {
  if (signal?.aborted) {
    throw new DOMException('This call was cancelled before the request was sent, so no generation was started.', 'AbortError');
  }
}

async function readEditInput(raw, cwd, label, signal) {
  checkBeforeRequest(signal);
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) fail(`${label} needs a file path.`);
  const path = resolve(cwd ?? process.cwd(), value);
  let bytes;
  try {
    const info = await stat(path);
    if (!info.isFile()) fail(`${label} is not a file: ${path}`);
    if (!info.size) fail(`${label} is empty: ${path}`);
    if (info.size > MAX_SOURCE_BYTES) fail(`${label} exceeds ${MAX_SOURCE_BYTES / 1024 / 1024}MB: ${path}`);
    bytes = await readFile(path, { signal });
  } catch (error) {
    checkBeforeRequest(signal);
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') fail(`${label} not found: ${path}`);
    throw error;
  }
  checkBeforeRequest(signal);
  if (bytes.length > MAX_SOURCE_BYTES) fail(`${label} exceeds ${MAX_SOURCE_BYTES / 1024 / 1024}MB: ${path}`);
  return { path, bytes, name: safeFileName(path) };
}

async function readSourceImages(paths, cwd, signal) {
  if (!Array.isArray(paths) || paths.length === 0) return [];
  if (paths.length > MAX_SOURCE_IMAGES) {
    fail(`An edit takes at most ${MAX_SOURCE_IMAGES} source images; ${paths.length} were given.`);
  }
  const sources = [];
  for (const entry of paths) {
    const { bytes, name, path } = await readEditInput(entry, cwd, 'Source image', signal);
    const sniffed = sniffImage(bytes);
    if (!sniffed) fail(`Source image is not a PNG, JPEG, WebP, or GIF: ${path}`);
    checkSourceImage(bytes, sniffed.format, path);
    sources.push({ bytes, name, mime: sniffed.mime });
  }
  return sources;
}

function pngHeader(bytes) {
  if (sniffImage(bytes)?.format !== 'png' || bytes.byteLength < 33) return null;
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR') return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > 0x7fffffff || height > 0x7fffffff) return null;
  const colorType = bytes[25];
  let hasTransparencyChunk = false;
  let hasData = false;
  let offset = 33;
  while (offset + 12 <= bytes.byteLength) {
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.byteLength - offset - 12) return null;
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (type === 'tRNS' && !hasData && length > 0) hasTransparencyChunk = true;
    if (type === 'IDAT' && length > 0) hasData = true;
    if (type === 'IEND') {
      if (length || !hasData) return null;
      return { width, height, hasAlpha: colorType === 4 || colorType === 6, hasTransparencyChunk };
    }
    offset += 12 + length;
  }
  return null;
}

// Read the main frame, not a thumbnail inside an APP/COM segment. A JPEG marker can
// have multiple 0xff fill bytes. Header-only callers do not need a complete scan.
function jpegDimensions(bytes, requireScan = false) {
  let dimensions = null;
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (marker === 0xd9 || offset + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 8) return null;
      dimensions = { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
      if (!requireScan) return dimensions;
    }
    offset += length;
    if (marker === 0xda) {
      // The end marker must follow the main scan header and at least one byte of image data.
      return length >= 6 && bytes.lastIndexOf(Buffer.from([0xff, 0xd9])) > offset ? dimensions : null;
    }
  }
  return null;
}

function imageDimensions(bytes) {
  try {
    const png = pngHeader(bytes);
    if (png) return { width: png.width, height: png.height };

    const sniffed = sniffImage(bytes);
    if (sniffed?.format === 'gif' && bytes.byteLength >= 10) {
      return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
    }

    if (sniffed?.format === 'jpeg') return jpegDimensions(bytes);

    if (sniffed?.format === 'webp' && bytes.byteLength >= 25) {
      const chunk = bytes.toString('latin1', 12, 16);
      if (chunk === 'VP8X') {
        return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
      }
      if (chunk === 'VP8 ') {
        return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
      }
      if (chunk === 'VP8L' && bytes.byteLength >= 25) {
        const bits = bytes.readUInt32LE(21);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
      }
    }
  } catch {

  }
  return null;
}

function hasGifFrames(bytes) {
  if (!/^GIF8[79]a/.test(bytes.toString('latin1', 0, 6))) return false;
  const paletteBytes = flags => flags & 0x80 ? 3 * (2 << (flags & 7)) : 0;
  let offset = 13 + paletteBytes(bytes[10]);
  let hasFrame = false;
  while (offset < bytes.length) {
    const block = bytes[offset++];
    if (block === 0x3b) return hasFrame;
    if (block === 0x2c) {
      // Image descriptor, optional local palette and LZW minimum code size.
      offset += 9 + paletteBytes(bytes[offset + 8]) + 1;
      if (!bytes[offset]) return false;
      hasFrame = true;
    } else if (block === 0x21) {
      offset++; // Extension label.
    } else return false;
    // Both block types carry length-prefixed sub-blocks. A 0x3b inside one is not a trailer.
    while (bytes[offset]) offset += 1 + bytes[offset];
    offset++;
  }
  return false;
}

function hasWebpFrames(bytes) {
  const end = bytes.readUInt32LE(4) + 8;
  if (end > bytes.length) return false;
  let offset = 12;
  let hasFrame = false;
  while (offset + 8 <= end) {
    const type = bytes.toString('latin1', offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    if ((type === 'VP8 ' && length > 10) || (type === 'VP8L' && length > 5) || (type === 'ANMF' && length > 24)) {
      hasFrame = true;
    }
    offset += 8 + length + (length & 1); // RIFF chunks are padded to even lengths.
  }
  return hasFrame && offset === end;
}

// Basic container checks only, not a pixel decoder. PNG dimensions already require IDAT and IEND.
function checkSourceImage(bytes, format, path) {
  const size = format === 'jpeg' ? jpegDimensions(bytes, true) : imageDimensions(bytes);
  if (!size?.width || !size.height) fail(`Cannot determine source image dimensions or verify image data: ${path}`);
  if ((format === 'gif' && !hasGifFrames(bytes)) || (format === 'webp' && !hasWebpFrames(bytes))) {
    fail(`Source image is an incomplete or invalid ${format.toUpperCase()}: ${path}`);
  }
}

async function readOverlay(raw, firstSource, cwd, kind, signal) {
  const isMask = kind === 'mask';
  const label = isMask ? 'Mask' : 'Markup overlay';
  const { path, name, bytes } = await readEditInput(raw, cwd, label, signal);
  const header = pngHeader(bytes);
  if (!header) fail(`${label} must be a PNG: ${path}`);
  // A color-key/palette transparency hint isn't a per-pixel alpha channel for a mask.
  if (!header.hasAlpha && (isMask || !header.hasTransparencyChunk)) fail(`${label} must have an alpha channel: ${path}`);
  if (!isMask && header.width * header.height > MAX_MARKUP_PIXELS) {
    fail(`A markup overlay can cover at most ${MAX_MARKUP_PIXELS} pixels; ${path} is ${header.width}x${header.height}.`);
  }
  const base = imageDimensions(firstSource?.bytes ?? Buffer.alloc(0));
  if (!base?.width || !base.height) fail(`Cannot determine source image dimensions for ${kind}: ${firstSource?.name ?? path}`);
  if (base.width !== header.width || base.height !== header.height) {
    fail(`${label} must match the first source image: ${path} is ${header.width}x${header.height}, the source is ${base.width}x${base.height}.`);
  }
  return { bytes, name, mime: 'image/png', width: header.width, height: header.height };
}

function readMarkup(path, firstSource, cwd, signal) {
  return readOverlay(path, firstSource, cwd, 'markup', signal);
}

function filePart(chunks, boundary, partName, part, label) {
  const { name, mime, bytes } = part ?? {};
  if (typeof name !== 'string' || !name || typeof mime !== 'string' || !mime || !Buffer.isBuffer(bytes)) {
    fail(
      `${label} needs a file name, a content type, and byte content; got ${JSON.stringify({
        name: typeof name === 'string' ? name : null,
        mime: typeof mime === 'string' ? mime : null,
        bytes: Buffer.isBuffer(bytes) ? 'bytes' : null,
      })}.`,
    );
  }
  chunks.push(
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${partName}"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`, 'utf8'),
    bytes,
    Buffer.from('\r\n', 'utf8'),
  );
}

function encodeMultipart(fields, sources, mask, markup) {
  const boundary = `----dsh-image-generation-${randomUUID()}`;
  const chunks = [];
  for (const [name, value] of Object.entries(fields ?? {})) {

    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) fail(`Refusing to encode a field name that could forge a header: ${JSON.stringify(name)}`);

    const text = typeof value === 'string' ? value : String(value);
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${text}\r\n`, 'utf8'));
  }
  for (const source of sources ?? []) {

    const { name, mime, bytes } = source ?? {};
    if (typeof name !== 'string' || !name || typeof mime !== 'string' || !mime || !Buffer.isBuffer(bytes)) {
      fail(
        `A source image part needs a file name, a content type, and byte content; got ${JSON.stringify({
          name: typeof name === 'string' ? name : null,
          mime: typeof mime === 'string' ? mime : null,
          bytes: Buffer.isBuffer(bytes) ? 'bytes' : null,
        })}.`,
      );
    }
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`, 'utf8'),
      bytes,
      Buffer.from('\r\n', 'utf8'),
    );
  }
  if (mask) filePart(chunks, boundary, 'mask', mask, 'A mask part');
  if (markup) filePart(chunks, boundary, 'markup', markup, 'A markup part');
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

function apiError(body, status) {
  const error = body?.error;
  const message = [error, error?.message, error?.detail, body?.message, body?.detail, body]
    .find((value) => typeof value === 'string' && value.trim());
  const code = error?.code ?? body?.code;
  const hasCode = (typeof code === 'string' && code.trim()) || Number.isFinite(code);
  const detail = [message && printableHead(message.trim(), 1200), hasCode && `(${printableHead(code, 100)})`].filter(Boolean).join(' ');
  return `Image API answered HTTP ${status}${detail ? `: ${detail}` : ''}`;
}

function printableHead(text, max) {
  return String(text).slice(0, max).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ufffd]/gu, '·');
}

const IMAGE_SIGNATURES = [
  { format: 'png', mime: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { format: 'jpeg', mime: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { format: 'webp', mime: 'image/webp', bytes: [0x52, 0x49, 0x46, 0x46], alsoAt: { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] } },
  { format: 'gif', mime: 'image/gif', bytes: [0x47, 0x49, 0x46, 0x38] },
];

const EXTENSION_BY_FORMAT = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif', svg: 'svg' };

function sniffImage(bytes) {
  for (const signature of IMAGE_SIGNATURES) {
    const { bytes: head, alsoAt } = signature;
    if (head.some((byte, index) => bytes[index] !== byte)) continue;
    if (alsoAt && alsoAt.bytes.some((byte, index) => bytes[alsoAt.offset + index] !== byte)) continue;
    return { format: signature.format, mime: signature.mime };
  }
  return null;
}

function sniffSvg(bytes) {
  if (bytes.byteLength < 5 || bytes.includes(0x00)) return null;
  let head = bytes.subarray(0, 8192).toString('utf8').trimStart();
  // Skip the prolog one item at a time. Inline SVG inside HTML is not an SVG file.
  const prolog = /^(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+svg\b[^>]*>)/i;
  for (let match; (match = prolog.exec(head));) head = head.slice(match[0].length).trimStart();
  if (!/^<svg(?:\s|\/?>)/i.test(head)) return null;
  return { format: 'svg', mime: 'image/svg+xml' };
}

export function decodeImage(base64, label) {
  // Quantified matches over megabytes can exhaust V8's RegExp stack without optimization.
  const text = typeof base64 === 'string' ? base64.replace(/\s/g, '') : '';
  if (!text) fail(`${label} arrived without base64 data.`);

  if (text.length > MAX_BASE64_CHARS) {
    fail(`${label} is ${text.length} base64 characters, far past the ${MAX_IMAGE_BYTES / 1024 / 1024}MB this plugin will write.`);
  }
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const payload = text.slice(0, text.length - padding);
  if (!payload || text.length % 4 === 1 || (padding && text.length % 4 !== 0) || /[^A-Za-z0-9+/]/.test(payload)) {
    fail(`${label} is not valid base64; the gateway answered in an unexpected encoding.`);
  }
  const bytes = Buffer.from(text, 'base64');
  if (bytes.byteLength === 0) fail(`${label} decoded to zero bytes.`);
  if (bytes.byteLength > MAX_IMAGE_BYTES) fail(`${label} exceeds ${MAX_IMAGE_BYTES / 1024 / 1024}MB.`);
  const sniffed = sniffImage(bytes) ?? sniffSvg(bytes);
  if (!sniffed) {
    fail(`${label} did not decode to a PNG, JPEG, WebP, GIF, or SVG; the first bytes were ${printableHead(bytes.subarray(0, 16).toString('latin1'), 16)}.`);
  }
  if ((sniffed.format === 'png' && !pngHeader(bytes)) ||
      (sniffed.format === 'gif' && (bytes.length < 14 || !/^GIF8[79]a/.test(bytes.toString('latin1', 0, 6)))) ||
      (sniffed.format === 'jpeg' && bytes.length < 12) ||
      (sniffed.format === 'webp' && bytes.length < 20)) {
    fail(`${label} contains an incomplete or invalid ${sniffed.format.toUpperCase()} image.`);
  }
  return { bytes, ...sniffed };
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').replace('Z', '');

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 522, 524]);
const MAX_ATTEMPTS = 3;

function parseRetryAfter(headers) {
  const raw = headers?.get?.('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, MAX_RETRY_WAIT_MS);
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.min(Math.max(at - Date.now(), 0), MAX_RETRY_WAIT_MS) : null;
}

async function postGeneration(url, apiKey, payload, signal) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': payload.contentType },
      body: payload.body,
      signal,
    });
  } catch (error) {
    return { ok: false, status: 0, body: null, text: String(error?.message ?? error), transport: true };
  }
  // A broken response body is not a safe reason to replay a potentially billable POST.
  let text;
  try {
    text = await response.text();
  } catch {
    return { ok: false, status: response.status, bodyError: true };
  }
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* Preserve non-JSON diagnostics. */ }
  return { ok: response.ok, status: response.status, body: parsed, text: parsed == null ? text : '', retryAfter: parseRetryAfter(response.headers) };
}

function imageApiUrl(config, endpoint) {
  if (!config.apiUrl) fail('No API URL is configured. Set it in Settings, Image generation.');
  if (!config.secret) fail('No API key is configured. Set it in Settings, Image generation.');
  if (!config.model) fail('No model is configured. Set it in Settings, Image generation.');
  // WHATWG URL parsing alone can turn "https:///v1" into a request to a host named "v1".
  const address = config.apiUrl;
  const url = /^https?:\/\/[^/\\?#\s]/i.test(address) && !/[\u0000-\u001f\u007f\\]/u.test(address) && URL.parse(address);
  if (!url || url.username || url.password) {
    fail('Invalid API URL. Set an HTTP or HTTPS base URL without embedded credentials in Settings, Image generation.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + endpoint;
  url.hash = '';
  return url;
}

async function callImageApi(config, url, payload, signal) {
  checkBeforeRequest(signal);
  // Gateway and transport errors may echo the endpoint or Authorization header. Do not put
  // the configured key or bearer credentials into a durable tool/result.
  const rejectResponse = (message) => {
    const text = url.search ? message.replaceAll(url.search, '?[redacted]') : message;
    fail(text.replace(/\bBearer\s+[^\s,;"']+/gi, 'Bearer [redacted]').replaceAll(config.secret, '[redacted]'));
  };
  const timeoutMs = Math.min(2147483647, Math.round(Math.max(30, config.requestTimeoutSec || 600) * 1000));
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const attemptSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const checkStopped = () => {
    if (!attemptSignal.aborted) return;
    if (timeoutSignal.aborted && attemptSignal.reason === timeoutSignal.reason) {
      throw new DOMException(`Image generation timed out after ${timeoutMs / 1000} seconds.`, 'TimeoutError');
    }
    throw new DOMException('Image generation was cancelled.', 'AbortError');
  };

  let last = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {

    checkStopped();
    const result = await postGeneration(url.href, config.secret, payload, attemptSignal);
    checkStopped();
    if (result.bodyError) {
      rejectResponse(`Image API answered HTTP ${result.status}, but the response body could not be read. Check the provider before retrying; the request may have completed.`);
    }
    last = result;

    if (result.ok) {

      if (result.body?.error) rejectResponse(apiError(result.body, result.status));
      if (result.body === null) {
        rejectResponse(`Image API answered HTTP ${result.status} with a non-JSON body: ${printableHead(result.text, 300)}`);
      }
      if (!Array.isArray(result.body.data)) rejectResponse(`Image API returned no data array. ${apiError(result.body, result.status)}`);
      if (!result.body.data.length) rejectResponse(`Image API returned no images. ${apiError(result.body, result.status)}`);
      if (result.body.data.length > 10) fail('Image API returned more than 10 images in one batch.');
      return { data: result.body.data, usage: result.body.usage ?? null };
    }

    const retryable = result.transport || RETRYABLE_STATUS.has(result.status);
    if (!retryable || attempt === MAX_ATTEMPTS) break;
    const wait = result.retryAfter ?? 400 * 3 ** (attempt - 1);
    try {
      await delay(wait, undefined, { signal: attemptSignal });
    } catch (error) {
      checkStopped();
      throw error;
    }
  }

  if (last.transport) rejectResponse(`Could not reach the image endpoint: ${last.text}`);
  rejectResponse(apiError(last.body ?? last.text, last.status));
}

export function resolveOutputDir(config, location, workspace) {
  const requested = String(location ?? '').trim();
  if (requested) return resolve(workspace || outputDirOf(config), requested);
  return workspace ? resolve(workspace, config.outputDir || '') : outputDirOf(config);
}

const RESERVED_DEVICE_NAME = /^(CON|PRN|AUX|NUL|(?:COM|LPT)[1-9¹²³]) *(?=\.|$)/i;

// Probe the nearest existing ancestor without creating anything before a billable request.
// The real mkdir and exclusive writes below still handle changes after this check.
async function checkOutputDir(dir, signal) {
  if (/[\u0000-\u001f\u007f]/u.test(dir)) fail('Invalid output directory: paths cannot contain control characters.');
  if (process.platform === 'win32') {
    const parts = dir.slice(parse(dir).root.length).split('\\');
    if (parts.some(part => /[<>:"|?*]|[. ]$/.test(part) || RESERVED_DEVICE_NAME.test(part) || part.length > 255)) {
      fail(`Invalid Windows output directory: ${dir}`);
    }
  }
  let current = dir;
  for (;;) {
    checkBeforeRequest(signal);
    let entry;
    try {
      entry = await lstat(current);
    } catch (error) {
      checkBeforeRequest(signal);
      const parent = dirname(current);
      if (error?.code !== 'ENOENT' || parent === current) fail(`Cannot inspect output directory: ${error.message}`);
      current = parent;
      continue;
    }
    try {
      // Follow directory symlinks, but do not mistake a dangling link for an absent folder.
      const info = entry.isSymbolicLink() ? await stat(current) : entry;
      if (!info.isDirectory()) fail(`${current} is not a directory.`);
      await access(current, constants.W_OK | constants.X_OK);
    } catch (error) {
      checkBeforeRequest(signal);
      fail(`Cannot use output directory "${dir}": ${error.message}`);
    }
    return;
  }
}

export const FILE_NAME_TOKENS = ['{time}', '{prompt}', '{index}', '{uniq}'];
const DEFAULT_FILE_NAME_PATTERN = '{time}-{prompt}';
const MAX_STEM_CHARS = 120;
const MAX_STEM_BYTES = 240; // Leave space for the collision suffix and extension on byte-limited filesystems.

function clipName(text, maxUnits) {
  let units = 0;
  let bytes = 0;
  for (const character of text) {
    bytes += Buffer.byteLength(character);
    if (units + character.length > maxUnits || bytes > MAX_STEM_BYTES) break;
    units += character.length;
  }
  return text.slice(0, units).replace(/[-.\s]+$/g, '');
}

function slug(text) {
  const cleaned = String(text).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-/, '');
  return clipName(cleaned, 60) || 'image';
}

export function applyNamePattern(pattern, { prompt, index }) {
  const source = String(pattern ?? '').trim() || DEFAULT_FILE_NAME_PATTERN;
  const slugged = slug(prompt);
  const rendered = source
    .replaceAll('{time}', stamp())
    .replaceAll('{prompt}', slugged)
    .replaceAll('{index}', String(index))
    .replaceAll('{uniq}', randomUUID().slice(0, 8))
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f\p{Cs}]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.\s]+|[-.\s]+$/g, '');

  // Trimming after truncation can itself turn a long name into a device name.
  const stem = clipName(rendered || slugged, MAX_STEM_CHARS) || 'image';
  return RESERVED_DEVICE_NAME.test(stem)
    ? clipName(stem.replace(RESERVED_DEVICE_NAME, '$1-image'), MAX_STEM_CHARS)
    : stem;
}

async function writeExclusive(dir, stem, extension, bytes, signal) {
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt += 1) {
    signal?.throwIfAborted();
    const name = attempt === 1 ? stem : `${stem}-${attempt}`;
    const filePath = join(dir, `${name}.${extension}`);
    try {
      await writeFile(filePath, bytes, { flag: 'wx' });
      return filePath;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }
  }
  return fail(`Could not find a free file name for "${stem}" after ${MAX_NAME_ATTEMPTS} attempts in ${dir}.`);
}

async function persistImages(config, data, prompt, outputDir, signal) {
  // Decode every item before creating a directory or writing file 1. A malformed later
  // item must not leave a misleading partial success behind.
  const decoded = [];
  for (const [index, item] of data.entries()) {
    const label = `Image ${index + 1}`;
    const { bytes, format, mime } = decodeImage(item?.b64_json ?? item?.b64Json, label);
    const stem = applyNamePattern(config.fileNameFormat, { prompt, index: index + 1 });
    const revised = typeof item?.revised_prompt === 'string' && item.revised_prompt ? item.revised_prompt : undefined;
    decoded.push({ bytes, format, stem, revised, mime });
  }

  const images = [];
  try {
    signal?.throwIfAborted();
    await mkdir(outputDir, { recursive: true });
    for (const [index, item] of decoded.entries()) {
      // Finish the current file intact, then stop before starting another one.
      const filePath = await writeExclusive(outputDir, item.stem, EXTENSION_BY_FORMAT[item.format], item.bytes, signal);
      images.push({
        index: index + 1,
        path: filePath,
        bytes: item.bytes.byteLength,
        mime: item.mime,
        ...(item.revised === undefined ? {} : { revisedPrompt: item.revised }),
      });
    }
    signal?.throwIfAborted();
  } catch (error) {
    const saved = images.map((image) => image.path).join('\n');
    if (signal?.aborted && error === signal.reason) {
      const details = saved ? ` Saved ${images.length} of ${decoded.length} images.\nSaved paths:\n${saved}` : '';
      const timeout = signal.reason?.name === 'TimeoutError';
      throw new DOMException(`${timeout ? 'Image generation timed out during saving.' : 'Image generation was cancelled during saving.'}${details}`,
        timeout ? 'TimeoutError' : 'AbortError');
    }
    const prefix = `Image save failed. Saved ${images.length} of ${decoded.length} images.`;
    throw new Error(`${prefix} ${error?.message ?? error}${saved ? `\nSaved paths:\n${saved}` : ''}`, { cause: error });
  }
  const format = decoded.every((item) => item.format === decoded[0].format) ? decoded[0].format : 'mixed';
  return { images, format };
}

async function generate(params, config, exec) {
  const signal = exec?.signal;
  checkBeforeRequest(signal);
  const prompt = String(params.prompt ?? '').trim();
  if (!prompt) throw new Error('A prompt is required.');
  if (prompt.length > MAX_PROMPT_CHARS) throw new Error(`The prompt must stay under ${MAX_PROMPT_CHARS} characters.`);

  const format = normalizeFormat(params.format, config);
  const complexity = normalizeComplexity(params.complexity, config);

  const count = Number(params.count ?? (format === 'svg' ? 1 : config.count));
  if (!Number.isInteger(count) || count < 1 || count > 10) {
    throw new Error('count must be an integer between 1 and 10.');
  }
  if (format === 'svg' && count !== 1) {
    throw new Error('SVG output is one image per call; drop count or pick another format.');
  }

  const frames = format === 'gif' ? normalizeFrames(params.frames) : null;
  const frameDurationMs = format === 'gif' ? normalizeFrameDuration(params.frameDurationMs) : null;

  const sizeLimits = format === 'gif' ? { ...config, minPixels: 0 } : config;
  const requested = String(params.resolution ?? config.defaultResolution).trim();
  const size = requested.toLowerCase() === 'auto' ? 'auto' : parseSize(requested, sizeLimits);

  const askedQuality = String(params.quality ?? '').trim().toLowerCase();
  if (askedQuality && !QUALITIES.includes(askedQuality)) {
    throw new Error(`"${params.quality}" is not an available quality. Use one of: ${QUALITIES.join(', ')}.`);
  }
  const quality = askedQuality || DEFAULT_QUALITY;

  const background = normalizeBackground(params.background, config, format);
  const workspace = exec?.agent?.session?.header?.cwd;

  const outputDir = resolveOutputDir(config, params.location, workspace);

  const input = params.images ?? params.image;
  if (input != null && !Array.isArray(input) && typeof input !== 'string') fail('Expected source image paths.');
  if (Array.isArray(input) && input.some((value) => typeof value !== 'string' || !value.trim())) {
    fail('Each source image must have a non-empty file path.');
  }
  const sourcePaths = normalizeSourcePaths(input);
  if (typeof input === 'string' && input && !sourcePaths.length) fail('A source image path was empty.');

  if (format === 'svg' && sourcePaths.length > 0) {
    fail('SVG output comes from the generation endpoint only; drop images or pick png, jpeg, webp, or gif.');
  }
  if (params.mask && params.markup) fail('A markup overlay and a mask cannot be combined; pick one way to point at the change.');
  if (params.mask && sourcePaths.length !== 1) {
    fail(`A mask applies to exactly one source image; ${sourcePaths.length} were given.`);
  }
  if (params.mask && format === 'gif') fail('GIF output cannot carry a mask; describe the change in the prompt instead.');
  if (params.markup && !sourcePaths.length) fail('A markup overlay edits the first source image; pass it in images as well.');

  const url = imageApiUrl(config, sourcePaths.length ? '/images/edits' : '/images/generations');
  await checkOutputDir(outputDir, signal);
  const options = { format, complexity, frames, frameDurationMs };
  let payload;
  if (sourcePaths.length) {
    const sources = await readSourceImages(sourcePaths, workspace, signal);
    const mask = params.mask ? await readOverlay(params.mask, sources[0], workspace, 'mask', signal) : null;
    const markup = params.markup ? await readMarkup(params.markup, sources[0], workspace, signal) : null;
    const { fields } = buildEditForm(config, prompt, size, count, background, quality, sources, options);
    payload = encodeMultipart(fields, sources, mask, markup);
  } else {
    const body = JSON.stringify(buildBody(config, prompt, size, count, background, quality, options));
    payload = { body, contentType: 'application/json' };
  }

  const { data, usage } = await callImageApi(config, url, payload, signal);
  const { images, format: reportedFormat } = await persistImages(config, data, prompt, outputDir, signal);

  return {
    images,
    savedTo: outputDir,
    model: config.model,
    size,
    quality,
    background,
    format: reportedFormat,
    requested: count,
    returned: images.length,
    ...(complexity !== 'auto' && config.sendsComplexity ? { complexity } : {}),
    ...(format === 'gif' && reportedFormat === 'gif' ? { frames, frameDurationMs } : {}),

    ...(Number.isSafeInteger(usage?.total_tokens) ? { usageTokens: usage.total_tokens } : {}),
  };
}

export function toolText(value) {
  const paths = value.images.map((image) => `${image.index}. ${image.path}`);
  const detail = [
    value.model,
    value.size,
    `quality ${value.quality}`,
    `background ${value.background}`,
    `format ${value.format}`,
  ];
  if (value.complexity) detail.push(`complexity ${value.complexity}`);
  if (value.frames) detail.push(`${value.frames} frames at ${value.frameDurationMs}ms`);
  return [
    `Generated ${value.returned} image${value.returned === 1 ? '' : 's'} with ${detail.join(', ')}, written to ${value.savedTo}.`,
    ...paths,
  ].join('\n');
}

const decodeMeta = (value) => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export function apply(ctx, config) {
  const readConfig = () => effectiveConfig(config);

  ctx.effect(() => {
    const presets = presetSizes(readConfig());

    return ctx.tools.register(defineTool({
      name: 'generate_image',
      description: [
        'Generate one or more images from a prompt, save them to disk, and return their absolute paths. Show them with present, or read one back with read_image.',
        'Write the prompt as ordinary language that says what the picture is for and what it must contain. Do not use weight syntax, quality tags, or parameter flags, and do not pad it with style adjectives: this model reads intent well and has its own taste.',
        'What it is good at: posters, knowledge cards, knowledge maps, infographics, charts, slides, UI mockups, and multi-panel sheets with correct text and real layout; photorealistic people, places, products, food, interiors, and everyday scenes; illustrations and plain scenes; and game or image assets such as sprites, sprite sheets, tilesets, icons, item and character art, textures, and UI elements, on a transparent background when the asset needs one.',
        'Use one call with count for variations of one image. Use separate calls when the frames or the content differ.',
        'A custom frame must satisfy the endpoint exactly: every side a multiple of 16, the longest edge within the cap, 655,360 to 8,294,400 pixels total, and a ratio no wider than 3:1.',
        'Files land in location, the configured output directory, or the session workspace, in that order. Settings, Image generation owns the endpoint, credentials, model, and output format. Resolution, quality, format, complexity, count, background, animation timing, location, and the source images are per-call arguments.',
        'Passing images turns this from a generation into an edit: the source pictures are sent to the endpoint as the basis of the result, and the prompt describes the change rather than the whole scene.',
        'GPT Image 2.6 adds three things worth reaching for: complexity for how much the model plans before it renders, markup for circling or annotating the exact spot to change, and gif or svg output for animated or vector assets. All three are model-side features, so a gateway that serves an older model will refuse them; the error names what it refused.',
      ].join(' '),
      parameters: {
        prompt: {
          type: 'string',
          required: true,
          description:
            "What to make, in ordinary language. Everything the caller specified must survive into this prompt verbatim: the exact text that must appear, names, numbers, and any style they named. Everything else is yours to decide: composition, palette, and finish. Quote every string that must be readable in the image, and say where it sits and how it is set; this model renders the characters it is given. For a poster, card, infographic, or knowledge map, lead with the format and the count of sections, panels, or rows, then say what each one holds. When several images must share a look or a subject, say so in each prompt and name what stays fixed.",
        },
        resolution: {
          type: 'string',
          description: `Output frame, written as WIDTHxHEIGHT, or "auto" to let the model choose a fitting ratio. Omit the parameter to inherit the configured default. The endpoint accepts a custom size when every side is a multiple of 16, the longest edge is at most ${readConfig().maxEdge}, the total is between 655,360 and 8,294,400 pixels, and the ratio is no wider than 3:1. For gif output this is the size of each finished frame and the pixel floor does not apply, so a small loop is allowed; the whole request still has to fit the model's budget. Ready-made sizes that pass: ${presets.join(', ')}.`,
        },
        quality: {
          type: 'string',
          enum: QUALITIES,
          description: `Render quality, lowest effort first: ${QUALITIES.join(', ')}. Omit to use ${DEFAULT_QUALITY}.`,
        },
        format: {
          type: 'string',
          enum: OUTPUT_FORMATS,
          description:
            'File format to return. png, jpeg, and webp always work; gif makes a looping animation and svg returns editable vector paths. gif and svg need a GPT Image 2.6 model. svg takes exactly one image and no source images, and both gif and svg ignore compression. Omit to inherit the configured format.',
        },
        complexity: {
          type: 'string',
          enum: ['auto', ...COMPLEXITIES],
          description:
            'How much the model plans before it renders, on GPT Image 2.6: low suits a focused edit such as a background or a sign, high helps dense text and complex layouts, and medium sits between them. It is not render quality; quality is a separate knob. Higher planning can be slower and can move details nobody asked about. Omit to inherit the configured default; the model default is high.',
        },
        count: {
          type: 'integer',
          description:
            'How many images to generate in this call, 1 to 10. Use it for variations of one prompt. Omit to use the configured default. svg output always returns exactly one.',
        },
        background: {
          type: 'string',
          enum: BACKGROUNDS,
          description:
            'auto keeps the model default, transparent leaves no background and needs png or webp output (use it for an asset meant to be dropped onto another surface), opaque fills it.',
        },
        frames: {
          type: 'integer',
          description: `Only for gif output: how many frames the loop holds, ${GIF_MIN_FRAMES} to ${GIF_MAX_FRAMES}. Omit to use ${GIF_DEFAULT_FRAMES}. Say the motion and how the loop closes in the prompt; more frames cost more.`,
        },
        frameDurationMs: {
          type: 'integer',
          description: `Only for gif output: how long each frame stays on screen, ${GIF_MIN_FRAME_MS} to ${GIF_MAX_FRAME_MS} milliseconds, rounded to 10. Omit to use ${GIF_DEFAULT_FRAME_MS}.`,
        },
        location: {
          type: 'string',
          description:
            'Where to write the files. Omit it to use the configured output directory or, if unset, the session workspace. A relative path resolves against the workspace, and an absolute path is taken as given. The directory is created when it does not exist. Point this at the project folder the images belong to rather than leaving loose files in the workspace root when a call belongs to one.',
        },
        images: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Source images to edit, as file paths. Giving one or more switches the call to the edit endpoint, where these pictures are the basis of the result and the prompt describes the change: "replace the background with a plain studio wall", "make the fur ginger", "add a red scarf". A path may be absolute or relative to the session workspace. At most 16 images, 50MB each. Omit this entirely and the call is a generation from the prompt alone, which is the right tool when there is nothing to edit.',
        },
        mask: {
          type: 'string',
          description:
            'Optional PNG that marks the region to change, used with exactly one source image in images. Transparent pixels are the area the model is free to repaint and opaque pixels are kept, so it must be the same size as the source and have an alpha channel. Omit it to let the model decide what to change across the whole image. Not available with gif output, and cannot be combined with markup.',
        },
        markup: {
          type: 'string',
          description:
            'Optional transparent PNG laid over the first source image to show the change: circle the vase that should turn cobalt, sketch the door that should move. It must match that image pixel for pixel and keep its alpha channel, and the prompt says what the marked area becomes. GPT Image 2.5 and 2.6 only. Omit it when a mask or plain words are enough.',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            images: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  index: { type: 'integer', required: true },
                  path: { type: 'string', required: true },
                  bytes: { type: 'integer', required: true },
                  mime: { type: 'string', required: true },
                  revisedPrompt: { type: 'string' },
                },
              },
            },
            model: { type: 'string', required: true },
            savedTo: { type: 'string', required: true },
            size: { type: 'string', required: true },
            quality: { type: 'string', required: true },
            background: { type: 'string', required: true },
            format: { type: 'string', required: true },
            complexity: { type: 'string' },
            frames: { type: 'integer' },
            frameDurationMs: { type: 'integer' },
            requested: { type: 'integer', required: true },
            returned: { type: 'integer', required: true },
            usageTokens: { type: 'integer' },
          },
        },
        render: (_args, value) => [{ type: 'text', text: toolText(value) }],
        presentationMeta: (_args, value) => ({
          previewVersion: 2,
          title: `Generated ${value.returned} image${value.returned === 1 ? '' : 's'}`,
          summary: [
            value.model,
            value.size,
            `quality ${value.quality}`,
            `background ${value.background}`,
            `format ${value.format}`,
            value.complexity ? `complexity ${value.complexity}` : null,
            value.frames ? `${value.frames} frames` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          savedTo: value.savedTo,
          size: value.size,
          format: value.format,
          images: value.images.map(({ path, bytes, mime }) => ({ path, bytes, mime })),
        }),
      },
      presentCall: (args) => ({
        card: 'generic',
        title: `Generate image: ${String(args.prompt ?? '').slice(0, 80)}`,
        kind: 'other',
      }),
      presentResult: (_args, result) => {
        if (result.isError) return undefined;
        const meta = decodeMeta(result.meta);
        if (!meta || !Array.isArray(meta.images)) return undefined;
        const lines = meta.images.flatMap((image) => {
          if (typeof image?.path !== 'string' || !image.path) return [];
          return [Number.isFinite(image.bytes) ? `${image.path} (${Math.round(image.bytes / 1024)} KB)` : image.path];
        });
        const heading = meta.savedTo ? `${meta.summary} · written to ${meta.savedTo}` : meta.summary;
        return {
          card: 'generic',
          title: meta.title,
          content: [{ type: 'text', text: [heading, ...lines].join('\n') }],
        };
      },
      execute: (args, exec) => generate(args, readConfig(), exec),
    }));
  });
}

export {
  BACKGROUNDS,
  buildBody,
  buildEditForm,
  effectiveConfig,
  encodeMultipart,
  imageDimensions,
  normalizeBackground,
  normalizeComplexity,
  normalizeFormat,
  normalizeFrameDuration,
  normalizeFrames,
  normalizeSourcePaths,
  readMarkup,
  readSourceImages,
  safeFileName,
};
