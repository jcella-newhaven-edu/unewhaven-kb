import "server-only";
import type { Metadata, Sharp, SharpOptions } from "sharp";
import type { ArticleImageType } from "@/lib/article-media-server";

// Uploads are decoded and saved again before they are stored, which:
// - drops EXIF, GPS, XMP, IPTC and ICC metadata (sharp writes none unless asked), so a phone photo
//   doesn't publish where it was taken; colours are converted to sRGB first;
// - turns photos upright from their EXIF orientation;
// - shrinks anything wider than 1600 px (about twice the article column) or taller than 6400 px,
//   except a PNG or GIF that would come out larger (see processArticleImage);
// - proves the file is a whole, readable image of the type it claims.
// Each image keeps its format. PNG stays lossless, so screenshot text stays sharp.
//
// sharp is a native module, loaded on first use rather than when this file is imported. Image
// cleanup and article saves import modules that import this one, so a sharp that can't load (such
// as on a CPU without x86-64-v2, which its prebuilt Linux binaries need) then breaks only uploads
// and dimension reads, not server start or saving.

/** Images wider than this are scaled down to it (PNG and GIF only when that makes them smaller). */
export const maxImageWidth = 1600;
/** Images (or animation frames) taller than this are scaled down to it, such as long scrolling screenshots. */
export const maxImageHeight = 6400;
/**
 * Larger images are refused before they are decoded. 50 megapixels covers phone and camera photos
 * (a 48-megapixel phone photo is 8064 × 6048) while bounding memory: a decoded 50-megapixel image
 * with transparency is about 200 MB. sharp counts every frame of an animation, since it decodes
 * them all, so an animated GIF or WebP may have up to 50 megapixels across its frames, such as 100
 * frames at 800 × 600.
 */
export const maxInputPixels = 50_000_000;

const sharpFormats = { "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/webp": "webp" } as const;

type SharpFactory = (typeof import("sharp"))["default"];
let loadingSharp: Promise<SharpFactory> | undefined;

/** sharp, loaded and set up on first use. A failed load is tried again on the next call. */
function loadSharp(): Promise<SharpFactory> {
  loadingSharp ??= import("sharp").then(({ default: sharp }) => {
    // The app container has one CPU and 1 GB of memory. One libvips thread, no operation cache,
    // and one image at a time (oneAtATime below) keep an upload at a few hundred megabytes at
    // most, however many arrive together.
    sharp.concurrency(1);
    sharp.cache(false);
    return sharp;
  }, (error: unknown) => {
    loadingSharp = undefined;
    throw error;
  });
  return loadingSharp;
}

export type ImageRejection = "unreadable" | "too-many-pixels" | "animation-too-large";

const rejectionMessages: Record<ImageRejection, string> = {
  unreadable: "The image could not be decoded.",
  "too-many-pixels": "The image has too many pixels.",
  "animation-too-large": "The animation has too many pixels across its frames.",
};

export class ImageRejectedError extends Error {
  constructor(readonly reason: ImageRejection, options?: ErrorOptions) {
    super(rejectionMessages[reason], options);
    this.name = "ImageRejectedError";
  }
}

export type ProcessedImage = {
  bytes: Buffer;
  width: number;
  height: number;
  /** True when the upload's own bytes were kept because saving it again gained nothing. */
  original: boolean;
};

const globalForImages = globalThis as typeof globalThis & { knowledgeBaseImageQueue?: Promise<unknown> };

function oneAtATime<Result>(task: () => Promise<Result>): Promise<Result> {
  const run = (globalForImages.knowledgeBaseImageQueue ?? Promise.resolve()).then(task, task);
  globalForImages.knowledgeBaseImageQueue = run.catch(() => undefined);
  return run;
}

const animatable = new Set<ArticleImageType>(["image/gif", "image/webp"]);

async function rejection(sharp: SharpFactory, input: Buffer, type: ArticleImageType, error: unknown) {
  if (!(error instanceof Error && /pixel limit/i.test(error.message))) {
    return new ImageRejectedError("unreadable", { cause: error });
  }
  // An animation over the limit is usually a long one with small frames, so it gets its own message.
  // The header alone says how many frames there are, so reading it needs no pixel limit.
  const frames = animatable.has(type)
    ? await sharp(input, { animated: true, limitInputPixels: false }).metadata().then(({ pages }) => pages ?? 1, () => 1)
    : 1;
  return new ImageRejectedError(frames > 1 ? "animation-too-large" : "too-many-pixels", { cause: error });
}

function open(sharp: SharpFactory, input: Buffer, type: ArticleImageType) {
  const options: SharpOptions = {
    limitInputPixels: maxInputPixels,
    // "error" refuses truncated and undecodable files but accepts the small recoverable glitches
    // some cameras and scanners write, which the stricter "warning" level refuses.
    failOn: "error",
    // Keep every frame of an animated GIF or WebP.
    animated: animatable.has(type),
  };
  return sharp(input, options);
}

/** Ways to save an image of this type. Each is tried, and the smallest result kept. */
function encoders(type: ArticleImageType): ((image: Sharp) => Sharp)[] {
  switch (type) {
    case "image/jpeg":
      return [(image) => image.jpeg({ quality: 80, mozjpeg: true })];
    case "image/png":
      // Lossless: no palette reduction, so text and gradients keep their exact pixels. Adaptive row
      // filtering makes photos about 40% smaller and screenshots about 40% larger, so try both.
      return [false, true].map((adaptiveFiltering) =>
        (image: Sharp) => image.png({ compressionLevel: 9, adaptiveFiltering, palette: false }));
    case "image/webp":
      return [(image) => image.webp({ quality: 82 })];
    case "image/gif":
      // Reuse the GIF's own palette, so the frames keep their colours.
      return [(image) => image.gif({ reuse: true })];
  }
}

async function smallestEncoding(sharp: SharpFactory, input: Buffer, type: ArticleImageType, resize: boolean) {
  let smallest: Buffer | null = null;
  for (const encode of encoders(type)) {
    let image = open(sharp, input, type).autoOrient();
    if (resize) image = image.resize({ width: maxImageWidth, height: maxImageHeight, fit: "inside", withoutEnlargement: true });
    const output = await encode(image).toBuffer();
    if (!smallest || output.length < smallest.length) smallest = output;
  }
  return smallest!;
}

/** The width and height an image shows at: upright, and one frame of an animation. Null if unreadable. */
export async function imageDimensions(bytes: Buffer): Promise<{ width: number; height: number } | null> {
  try {
    const sharp = await loadSharp();
    // Reads the header only, so there is no pixel limit to apply.
    const metadata = await sharp(bytes, { animated: true, limitInputPixels: false }).metadata();
    if ((metadata.pages ?? 1) > 1) return { width: metadata.width, height: metadata.pageHeight ?? metadata.height };
    return { width: metadata.autoOrient.width, height: metadata.autoOrient.height };
  } catch {
    return null;
  }
}

const lossless = new Set<ArticleImageType>(["image/png", "image/gif"]);

/**
 * Decodes an upload of the given type and saves it again, upright, resized and without metadata.
 *
 * A PNG or GIF is resized only if that makes the file smaller. Scaling a screenshot down adds
 * in-between colours along every edge of its text, so a 1920 × 1080 screenshot scaled to 1600 px
 * can come out twice the size, and blurrier; the full-size lossless copy is then kept instead.
 * JPEG and WebP are lossy anyway, and scaling them down always saves a lot.
 *
 * The upload's own bytes are kept only when saving again would make it no smaller and change
 * nothing else: no resize, no rotation, and nothing in the file but the image itself
 * (containsOnlyImageData). Throws ImageRejectedError for a file that isn't a readable image of
 * that type or is too large, and any other error if sharp itself fails, such as failing to load.
 */
export async function processArticleImage(input: Buffer, type: ArticleImageType): Promise<ProcessedImage> {
  const sharp = await loadSharp();
  return oneAtATime(async () => {
    let metadata: Metadata;
    try {
      metadata = await open(sharp, input, type).metadata();
    } catch (error) {
      throw await rejection(sharp, input, type, error);
    }
    if (metadata.format !== sharpFormats[type]) throw new ImageRejectedError("unreadable");

    const rotated = metadata.orientation !== undefined && metadata.orientation !== 1;
    const frameHeight = metadata.pageHeight ?? metadata.height;
    let resized = metadata.autoOrient.width > maxImageWidth
      || (rotated ? metadata.autoOrient.height : frameHeight) > maxImageHeight;

    let output: Buffer;
    try {
      output = await smallestEncoding(sharp, input, type, true);
      if (resized && lossless.has(type)) {
        const fullSize = await smallestEncoding(sharp, input, type, false);
        if (fullSize.length <= output.length) {
          output = fullSize;
          resized = false;
        }
      }
    } catch (error) {
      throw await rejection(sharp, input, type, error);
    }

    const original = output.length >= input.length && !rotated && !resized && containsOnlyImageData(input, type);
    const bytes = original ? input : output;

    const dimensions = await imageDimensions(bytes);
    if (!dimensions) throw new ImageRejectedError("unreadable");
    return { bytes, ...dimensions, original };
  });
}

// Whether an upload is safe to keep as it is. sharp's metadata() reports EXIF, XMP, IPTC and PNG
// text, but not a GIF comment or application extension, a JPEG comment or unusual APPn segment, a
// PNG chunk it doesn't know, or bytes after the end of the image, and any of these can hold a name,
// an address or a GPS position. So rather than look for metadata, each check walks the file's
// structure and allows only the parts needed to show the image, plus a few colour and density
// settings that hold nothing personal. Anything else, including anything it doesn't recognise, means
// the processed copy is stored instead. Getting this wrong in the strict direction only costs a few
// bytes.

/** PNG chunks that describe or hold the image. No text, EXIF, ICC profile, time or private chunks. */
const pngImageChunks = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND", "gAMA", "cHRM", "sRGB", "sBIT", "bKGD", "pHYs"]);

function pngContainsOnlyImageData(bytes: Buffer) {
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const name = bytes.toString("latin1", offset + 4, offset + 8);
    if (!pngImageChunks.has(name)) return false;
    offset += 12 + length;
    // Nothing may follow the end chunk.
    if (name === "IEND") return offset === bytes.length;
  }
  return false;
}

const netscapeLoop = Buffer.from("NETSCAPE2.0", "latin1");

function gifContainsOnlyImageData(bytes: Buffer) {
  const colourTableSize = (flags: number) => (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0);
  let offset = 13 + colourTableSize(bytes[10] ?? 0);
  // Image data is a run of sub-blocks, each a length byte and that many bytes, ended by a zero length.
  const skipSubBlocks = () => {
    while (offset < bytes.length) {
      const size = bytes[offset];
      offset += 1 + size;
      if (size === 0) return offset <= bytes.length;
    }
    return false;
  };
  while (offset < bytes.length) {
    const introducer = bytes[offset];
    if (introducer === 0x3b) return offset + 1 === bytes.length;
    if (introducer === 0x2c) {
      // Image descriptor, its own colour table, the LZW code size, then the image data.
      if (offset + 10 > bytes.length) return false;
      offset += 10 + colourTableSize(bytes[offset + 9]) + 1;
      if (!skipSubBlocks()) return false;
    } else if (introducer === 0x21 && bytes[offset + 1] === 0xf9) {
      // Graphic control (frame delay and transparency): always 4 bytes, then the end of the block.
      if (bytes[offset + 2] !== 4 || bytes[offset + 7] !== 0) return false;
      offset += 8;
    } else if (introducer === 0x21 && bytes[offset + 1] === 0xff) {
      // Only the NETSCAPE2.0 loop count, which is exactly 11 + 3 bytes. Comments (0xfe), plain text
      // (0x01) and other application extensions, such as XMP, are refused.
      if (bytes[offset + 2] !== 11 || !bytes.subarray(offset + 3, offset + 14).equals(netscapeLoop)) return false;
      if (bytes[offset + 14] !== 3 || bytes[offset + 15] !== 1 || bytes[offset + 18] !== 0) return false;
      offset += 19;
    } else {
      return false;
    }
  }
  return false;
}

/** Start-of-frame markers for every JPEG coding process; 0xc4, 0xc8 and 0xcc are other segments. */
function startOfFrame(marker: number) {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

function jpegContainsOnlyImageData(bytes: Buffer) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return false;
    // A marker may be preceded by any number of 0xff fill bytes.
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset];
    offset += 1;
    if (marker === undefined) return false;
    // End of image: nothing may follow it.
    if (marker === 0xd9) return offset === bytes.length;
    if (offset + 2 > bytes.length) return false;
    const length = bytes.readUInt16BE(offset);
    // A JFIF header without a thumbnail is exactly 16 bytes. Every other APPn segment (EXIF, XMP,
    // ICC, IPTC, Adobe, maker notes) and every comment (0xfe) is refused.
    const jfif = marker === 0xe0 && length === 16 && bytes.toString("latin1", offset + 2, offset + 7) === "JFIF\0";
    const allowed = jfif || startOfFrame(marker)
      || marker === 0xdb // quantisation tables
      || marker === 0xc4 // Huffman tables
      || marker === 0xcc // arithmetic coding conditioning
      || marker === 0xdd // restart interval
      || marker === 0xda; // start of scan
    if (!allowed || length < 2) return false;
    offset += length;
    if (marker === 0xda) {
      // The scan's coded data runs to the next marker other than a stuffed 0xff00 or a restart marker.
      while (offset < bytes.length) {
        if (bytes[offset] === 0xff) {
          const next = bytes[offset + 1];
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
            offset += 2;
            continue;
          }
          break;
        }
        offset += 1;
      }
    }
  }
  return false;
}

/** WebP chunks that hold the image or animation. No EXIF, XMP or ICCP, and nothing unrecognised. */
const webpImageChunks = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF"]);
const webpFrameChunks = new Set(["VP8 ", "VP8L", "ALPH"]);

function riffContainsOnly(bytes: Buffer, start: number, end: number, allowed: ReadonlySet<string>): boolean {
  let offset = start;
  while (offset < end) {
    if (offset + 8 > end) return false;
    const name = bytes.toString("latin1", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (!allowed.has(name) || body + size > end) return false;
    // An animation frame has 16 bytes of position and timing, then its own image chunks.
    if (name === "ANMF" && (size < 16 || !riffContainsOnly(bytes, body + 16, body + size, webpFrameChunks))) return false;
    // Chunks are padded to an even length.
    offset = body + size + (size & 1);
  }
  return offset === end;
}

function webpContainsOnlyImageData(bytes: Buffer) {
  if (bytes.length < 12) return false;
  // The RIFF size must cover the whole file, so nothing follows the image.
  if (bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  return riffContainsOnly(bytes, 12, bytes.length, webpImageChunks);
}

/**
 * True when the file holds only what's needed to show the image: no metadata, comments, unknown
 * chunks or segments, or bytes after its end. Used to decide whether an upload's own bytes may be
 * stored as they are.
 */
export function containsOnlyImageData(bytes: Buffer, type: ArticleImageType): boolean {
  try {
    switch (type) {
      case "image/png":
        return pngContainsOnlyImageData(bytes);
      case "image/gif":
        return gifContainsOnlyImageData(bytes);
      case "image/jpeg":
        return jpegContainsOnlyImageData(bytes);
      case "image/webp":
        return webpContainsOnlyImageData(bytes);
    }
  } catch {
    // A length that runs past the end: not a file to keep.
    return false;
  }
}
