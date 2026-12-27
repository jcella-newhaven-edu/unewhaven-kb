import { deflateSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import {
  containsOnlyImageData,
  ImageRejectedError,
  imageDimensions,
  maxImageWidth,
  processArticleImage,
} from "@/lib/admin/image-processing";

/** Stands in for a name or GPS position hidden in a file, so a test can look for it in the output. */
const secret = "SECRET-41.2925N-72.9592W";

function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(name: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Adds PNG chunks just before the image data. */
function withPngChunks(png: Buffer, ...chunks: Buffer[]) {
  const data = png.indexOf(Buffer.from("IDAT")) - 4;
  return Buffer.concat([png.subarray(0, data), ...chunks, png.subarray(data)]);
}

/** Adds GIF blocks just before the trailer byte. */
function withGifBlocks(gif: Buffer, ...blocks: Buffer[]) {
  return Buffer.concat([gif.subarray(0, -1), ...blocks, gif.subarray(-1)]);
}

const gifComment = Buffer.concat([Buffer.from([0x21, 0xfe, secret.length]), Buffer.from(secret), Buffer.from([0])]);
const gifXmp = (() => {
  const xmp = Buffer.from(`<x:xmpmeta>${secret}</x:xmpmeta>`);
  return Buffer.concat([Buffer.from([0x21, 0xff, 0x0b]), Buffer.from("XMP DataXMP"), Buffer.from([xmp.length]), xmp, Buffer.from([0])]);
})();

/** Adds a JPEG segment just after the start-of-image marker. */
function withJpegSegment(jpeg: Buffer, marker: number, data: Buffer) {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(data.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, marker]), length, data, jpeg.subarray(2)]);
}

/** A GIF already compressed further than sharp compresses it, so saving it again is larger. */
function palettedGif() {
  return sharp({ create: { width: 200, height: 200, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 60 } } })
    .gif({ effort: 10, colours: 16, dither: 0 }).toBuffer();
}

/** A low-quality JPEG, which saving again at quality 80 makes larger. */
function lowQualityJpeg() {
  return photo(300, 300).jpeg({ quality: 20 }).toBuffer();
}

/** A noisy photo-like image, which compresses about as a real photo does. */
function photo(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 40 } } });
}

/** A screenshot-like image: flat background, coloured bars and dark text. */
async function screenshot(width: number, height: number) {
  const text = Array.from({ length: 12 }, (_, line) =>
    `<text x="40" y="${120 + line * 48}" font-family="sans-serif" font-size="28" fill="#1a1a1a">Line ${line + 1}: Reset your password from the account page</text>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#f4f4f4"/><rect width="100%" height="64" fill="#003a70"/>
    <rect x="20" y="90" width="${width - 40}" height="${height - 120}" fill="#ffffff" stroke="#cccccc"/>${text}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function rejection(promise: Promise<unknown>) {
  const error = await promise.then(() => null, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(ImageRejectedError);
  return (error as ImageRejectedError).reason;
}

describe("processing an uploaded image", () => {
  it("removes EXIF data, including GPS location, from a JPEG", async () => {
    const input = await photo(800, 600).jpeg({ quality: 95 }).withExif({
      IFD0: { Make: "Example Phone", Model: "Model X" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "41/1 17/1 30/1", GPSLongitudeRef: "W", GPSLongitude: "72/1 57/1 0/1" },
    }).toBuffer();
    expect((await sharp(input).metadata()).exif?.toString("latin1")).toContain("Example Phone");

    const result = await processArticleImage(input, "image/jpeg");
    const metadata = await sharp(result.bytes).metadata();
    expect(result.original).toBe(false);
    expect(metadata.format).toBe("jpeg");
    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(metadata.iptc).toBeUndefined();
    expect(result.bytes.toString("latin1")).not.toContain("Example Phone");
    expect(result.bytes.length).toBeLessThan(input.length);
    expect({ width: result.width, height: result.height }).toEqual({ width: 800, height: 600 });
  });

  it("turns a photo upright from its EXIF orientation", async () => {
    // Orientation 6: stored 300 wide and 200 high, shown rotated a quarter turn.
    const input = await photo(300, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const result = await processArticleImage(input, "image/jpeg");
    const metadata = await sharp(result.bytes).metadata();
    expect(metadata.orientation).toBeUndefined();
    expect([metadata.width, metadata.height]).toEqual([200, 300]);
    expect([result.width, result.height]).toEqual([200, 300]);
  });

  it("converts colours from another profile to sRGB and leaves the profile out", async () => {
    const input = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#ff0000" } })
      .withIccProfile("p3").jpeg().toBuffer();
    expect((await sharp(input).metadata()).hasProfile).toBe(true);
    const result = await processArticleImage(input, "image/jpeg");
    const metadata = await sharp(result.bytes).metadata();
    expect(metadata.hasProfile).toBe(false);
    expect(metadata.space).toBe("srgb");
  });

  it("scales an image wider than 1600 px down to 1600 px, keeping its shape", async () => {
    const input = await sharp({ create: { width: 4000, height: 1000, channels: 3, background: "#336699" } }).png().toBuffer();
    const result = await processArticleImage(input, "image/png");
    expect(maxImageWidth).toBe(1600);
    expect([result.width, result.height]).toEqual([1600, 400]);
    expect((await sharp(result.bytes).metadata()).format).toBe("png");
  });

  it("scales a very tall image down to 6400 px high", async () => {
    const input = await sharp({ create: { width: 400, height: 12_800, channels: 3, background: "#ffffff" } }).png().toBuffer();
    const result = await processArticleImage(input, "image/png");
    expect([result.width, result.height]).toEqual([200, 6400]);
  });

  it("never enlarges a small image", async () => {
    const input = await photo(120, 80).webp({ quality: 95 }).toBuffer();
    const result = await processArticleImage(input, "image/webp");
    expect([result.width, result.height]).toEqual([120, 80]);
    expect((await sharp(result.bytes).metadata()).format).toBe("webp");
  });

  it("keeps a PNG lossless, so every pixel of a screenshot is unchanged", async () => {
    const input = await sharp(await screenshot(1200, 700)).png({ compressionLevel: 0 }).toBuffer();
    const result = await processArticleImage(input, "image/png");
    expect(result.original).toBe(false);
    expect(result.bytes.length).toBeLessThan(input.length);
    const before = await sharp(input).removeAlpha().raw().toBuffer();
    const after = await sharp(result.bytes).removeAlpha().raw().toBuffer();
    expect(after.equals(before)).toBe(true);
    expect((await sharp(result.bytes).metadata()).isPalette).toBe(false);
  });

  it("keeps a wide PNG at full size when scaling it down would make the file larger", async () => {
    // Black and white pixels only, like the hard edges of screenshot text: they compress well as
    // they are, and scaling turns them into greys that compress badly. A fixed sequence, so the
    // test is the same every run.
    const width = 2000;
    const height = 400;
    const pixels = Buffer.alloc(width * height * 3);
    let seed = 12345;
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      if (seed & 65536) pixels.fill(255, pixel * 3, pixel * 3 + 3);
    }
    const input = await sharp(pixels, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
    const scaled = await sharp(input).resize({ width: 1600 }).png({ compressionLevel: 9 }).toBuffer();

    const result = await processArticleImage(input, "image/png");
    expect([result.width, result.height]).toEqual([2000, 400]);
    expect(result.bytes.length).toBeLessThan(Math.min(input.length, scaled.length));
    expect((await sharp(result.bytes).raw().toBuffer()).equals(pixels)).toBe(true);
  });

  it("keeps every frame of an animated GIF", async () => {
    const frames = await Promise.all(["#ff0000", "#00ff00", "#0000ff"].map((background) =>
      sharp({ create: { width: 40, height: 30, channels: 3, background } }).raw().toBuffer()));
    const input = await sharp(Buffer.concat(frames), { raw: { width: 40, height: 90, channels: 3, pageHeight: 30 } })
      .gif({ delay: [200, 200, 200], loop: 0 }).toBuffer();
    const result = await processArticleImage(input, "image/gif");
    const metadata = await sharp(result.bytes, { animated: true }).metadata();
    expect(metadata.format).toBe("gif");
    expect(metadata.pages).toBe(3);
    expect(metadata.pageHeight).toBe(30);
    expect([result.width, result.height]).toEqual([40, 30]);
  });

  it("scales each frame of a wide animated GIF", async () => {
    const frames = await Promise.all(["#ff0000", "#0000ff"].map((background) =>
      sharp({ create: { width: 2000, height: 100, channels: 3, background } }).raw().toBuffer()));
    const input = await sharp(Buffer.concat(frames), { raw: { width: 2000, height: 200, channels: 3, pageHeight: 100 } }).gif().toBuffer();
    const result = await processArticleImage(input, "image/gif");
    const metadata = await sharp(result.bytes, { animated: true }).metadata();
    expect([metadata.pages, metadata.width, metadata.pageHeight]).toEqual([2, 1600, 80]);
  });

  it("keeps the upload's own bytes when saving it again gains nothing and there is nothing to remove", async () => {
    // Already compressed as far as the encoder goes, with no metadata and no resize needed.
    const image = sharp({ create: { width: 64, height: 64, channels: 3, background: "#808080" } });
    const [plain, filtered] = await Promise.all([false, true].map((adaptiveFiltering) =>
      image.clone().png({ compressionLevel: 9, adaptiveFiltering }).toBuffer()));
    const input = plain.length <= filtered.length ? plain : filtered;
    const result = await processArticleImage(input, "image/png");
    expect(result.original).toBe(true);
    expect(result.bytes.equals(input)).toBe(true);
    expect([result.width, result.height]).toEqual([64, 64]);
  });

  it("never keeps the upload's own bytes when they carry metadata, even if saving again is no smaller", async () => {
    const plain = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#808080" } })
      .png({ compressionLevel: 9 }).toBuffer();
    const input = await sharp(plain).png({ compressionLevel: 9 }).withExif({ IFD0: { Artist: "Jane Doe" } }).toBuffer();
    const result = await processArticleImage(input, "image/png");
    expect(result.original).toBe(false);
    expect((await sharp(result.bytes).metadata()).exif).toBeUndefined();
    expect(result.bytes.toString("latin1")).not.toContain("Jane Doe");
  });

  it("never keeps the upload's own bytes when they carry data sharp doesn't report as metadata", async () => {
    // Each of these is already smaller than sharp would save it, so only the structure check stops
    // the hidden data being published.
    const gif = await palettedGif();
    expect((await processArticleImage(gif, "image/gif")).original).toBe(true);
    const jpeg = await lowQualityJpeg();
    expect((await processArticleImage(jpeg, "image/jpeg")).original).toBe(true);
    const png = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#3366cc" } }).png({ palette: true, colours: 4 }).toBuffer();

    for (const [input, type] of [
      [withGifBlocks(gif, gifXmp), "image/gif"],
      [withGifBlocks(gif, gifComment), "image/gif"],
      [withJpegSegment(jpeg, 0xfe, Buffer.from(secret)), "image/jpeg"],
      [withJpegSegment(jpeg, 0xec, Buffer.from(secret)), "image/jpeg"],
      [Buffer.concat([jpeg, Buffer.from(secret)]), "image/jpeg"],
      [withPngChunks(png, pngChunk("gpSx", Buffer.from(secret))), "image/png"],
    ] as const) {
      const result = await processArticleImage(input, type);
      expect(result.original).toBe(false);
      expect(result.bytes.includes(Buffer.from(secret))).toBe(false);
    }
  });

  it("refuses a file that is cut short after a valid PNG signature", async () => {
    const valid = await photo(400, 400).png().toBuffer();
    expect(await rejection(processArticleImage(valid.subarray(0, valid.length >> 1), "image/png"))).toBe("unreadable");
  });

  it("refuses a PNG signature followed by anything else", async () => {
    const garbage = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]);
    expect(await rejection(processArticleImage(garbage, "image/png"))).toBe("unreadable");
  });

  it("refuses a JPEG that is cut short", async () => {
    const valid = await photo(800, 600).jpeg().toBuffer();
    expect(await rejection(processArticleImage(valid.subarray(0, valid.length - 4000), "image/jpeg"))).toBe("unreadable");
  });

  it("accepts a JPEG with a small recoverable glitch, as some cameras write", async () => {
    const valid = await photo(400, 300).jpeg().toBuffer();
    const scan = valid.indexOf(Buffer.from([0xff, 0xda]));
    // A stray marker inside the image data: libjpeg warns and carries on.
    const glitched = Buffer.concat([valid.subarray(0, scan + 400), Buffer.from([0xff, 0xd3]), valid.subarray(scan + 400)]);
    const result = await processArticleImage(glitched, "image/jpeg");
    expect([result.width, result.height]).toEqual([400, 300]);
  });

  it("refuses a file whose content is another format than its signature claims", async () => {
    const png = await photo(50, 50).png().toBuffer();
    expect(await rejection(processArticleImage(png, "image/jpeg"))).toBe("unreadable");
  });

  it("refuses an image over 50 megapixels before decoding it", async () => {
    // 10000 × 5001 is just over the limit, and a flat colour keeps the file small.
    const input = await sharp({ create: { width: 10_000, height: 5_001, channels: 3, background: "#000000" } }).png().toBuffer();
    expect(await rejection(processArticleImage(input, "image/png"))).toBe("too-many-pixels");
  });

  it("refuses an animation over 50 megapixels across its frames, saying it's the animation", async () => {
    // Sixty 1000 × 1000 frames: 60 megapixels in all, though each frame is small.
    const one = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#204060" } }).gif().toBuffer();
    const header = 13 + 3 * (2 << (one[10] & 7));
    const frames = Array.from({ length: 60 }, () => one.subarray(header, -1));
    const input = Buffer.concat([one.subarray(0, header), ...frames, one.subarray(-1)]);
    expect(await rejection(processArticleImage(input, "image/gif"))).toBe("animation-too-large");
    // Forty frames, 40 megapixels, are accepted.
    const shorter = Buffer.concat([one.subarray(0, header), ...frames.slice(0, 40), one.subarray(-1)]);
    expect((await processArticleImage(shorter, "image/gif")).width).toBe(1000);
  });
});

describe("checking a file holds only its image", () => {
  it("accepts files as sharp saves them, with nothing but the image", async () => {
    const image = sharp({ create: { width: 32, height: 32, channels: 3, background: "#336699" } });
    expect(containsOnlyImageData(await image.clone().png().toBuffer(), "image/png")).toBe(true);
    expect(containsOnlyImageData(await image.clone().jpeg().toBuffer(), "image/jpeg")).toBe(true);
    expect(containsOnlyImageData(await image.clone().webp().toBuffer(), "image/webp")).toBe(true);
    expect(containsOnlyImageData(await palettedGif(), "image/gif")).toBe(true);
    const frames = await Promise.all(["#ff0000", "#0000ff"].map((background) =>
      sharp({ create: { width: 20, height: 20, channels: 3, background } }).raw().toBuffer()));
    const raw = { raw: { width: 20, height: 40, channels: 3, pageHeight: 20 } } as const;
    expect(containsOnlyImageData(await sharp(Buffer.concat(frames), raw).gif({ loop: 0 }).toBuffer(), "image/gif")).toBe(true);
    expect(containsOnlyImageData(await sharp(Buffer.concat(frames), raw).webp({ loop: 0 }).toBuffer(), "image/webp")).toBe(true);
  });

  it("refuses PNG text, EXIF, colour profiles, unknown chunks and data after the end", async () => {
    const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#336699" } }).png().toBuffer();
    for (const chunk of [
      pngChunk("tEXt", Buffer.from(`Comment\0${secret}`)),
      pngChunk("zTXt", Buffer.concat([Buffer.from("Comment\0\0"), deflateSync(Buffer.from(secret))])),
      pngChunk("iTXt", Buffer.from(`XML:com.adobe.xmp\0\0\0\0\0${secret}`)),
      pngChunk("eXIf", Buffer.from(secret)),
      pngChunk("gpSx", Buffer.from(secret)),
    ]) {
      expect(containsOnlyImageData(withPngChunks(png, chunk), "image/png")).toBe(false);
    }
    expect(containsOnlyImageData(await sharp(png).withIccProfile("p3").png().toBuffer(), "image/png")).toBe(false);
    expect(containsOnlyImageData(Buffer.concat([png, Buffer.from(secret)]), "image/png")).toBe(false);
    expect(containsOnlyImageData(png.subarray(0, -6), "image/png")).toBe(false);
  });

  it("refuses GIF comments, XMP and other extensions, and data after the end", async () => {
    const gif = await palettedGif();
    expect(containsOnlyImageData(withGifBlocks(gif, gifComment), "image/gif")).toBe(false);
    expect(containsOnlyImageData(withGifBlocks(gif, gifXmp), "image/gif")).toBe(false);
    const plainText = Buffer.concat([Buffer.from([0x21, 0x01, 12]), Buffer.alloc(12), Buffer.from([secret.length]), Buffer.from(secret), Buffer.from([0])]);
    expect(containsOnlyImageData(withGifBlocks(gif, plainText), "image/gif")).toBe(false);
    expect(containsOnlyImageData(Buffer.concat([gif, Buffer.from(secret)]), "image/gif")).toBe(false);
  });

  it("refuses JPEG comments, EXIF and other APPn segments, and data after the end", async () => {
    const jpeg = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#336699" } }).jpeg().toBuffer();
    for (const marker of [0xfe, 0xe1, 0xe2, 0xec, 0xed, 0xee]) {
      expect(containsOnlyImageData(withJpegSegment(jpeg, marker, Buffer.from(secret)), "image/jpeg")).toBe(false);
    }
    expect(containsOnlyImageData(await sharp(jpeg).withExif({ IFD0: { Artist: secret } }).jpeg().toBuffer(), "image/jpeg")).toBe(false);
    expect(containsOnlyImageData(Buffer.concat([jpeg, Buffer.from(secret)]), "image/jpeg")).toBe(false);
    expect(containsOnlyImageData(jpeg.subarray(0, -2), "image/jpeg")).toBe(false);
  });

  it("refuses WebP EXIF and XMP chunks, unknown chunks and data after the end", async () => {
    const image = sharp({ create: { width: 32, height: 32, channels: 3, background: "#336699" } });
    expect(containsOnlyImageData(await image.clone().webp().withExif({ IFD0: { Artist: secret } }).toBuffer(), "image/webp")).toBe(false);
    expect(containsOnlyImageData(await image.clone().webp().withXmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/">${secret}</x:xmpmeta>`).toBuffer(), "image/webp")).toBe(false);
    const webp = await image.clone().webp().toBuffer();
    const unknown = Buffer.concat([Buffer.from("gpSx", "latin1"), Buffer.from([secret.length, 0, 0, 0]), Buffer.from(secret)]);
    const withUnknown = Buffer.concat([webp, unknown]);
    withUnknown.writeUInt32LE(withUnknown.length - 8, 4);
    expect(containsOnlyImageData(withUnknown, "image/webp")).toBe(false);
    expect(containsOnlyImageData(Buffer.concat([webp, Buffer.from(secret)]), "image/webp")).toBe(false);
  });
});

describe("image dimensions", () => {
  it("reads the shown size, upright and per frame, or null for a file that isn't an image", async () => {
    expect(await imageDimensions(await photo(300, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer())).toEqual({ width: 200, height: 300 });
    expect(await imageDimensions(Buffer.from("not an image"))).toBeNull();
  });
});

describe("when sharp can't load", () => {
  it("fails uploads and dimension reads only, not importing the module", async () => {
    vi.resetModules();
    vi.doMock("sharp", () => {
      throw new Error("Prebuilt binaries for Linux x64 require v2 microarchitecture");
    });
    try {
      // Image cleanup and article saves import this module, so importing it must not load sharp.
      const processing = await import("@/lib/admin/image-processing");
      expect(await processing.imageDimensions(Buffer.from("anything"))).toBeNull();
      const error = await processing.processArticleImage(Buffer.from("anything"), "image/png").catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(processing.ImageRejectedError);
    } finally {
      vi.doUnmock("sharp");
      vi.resetModules();
    }
  });
});
