import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { getAdminSession, isAdminOrigin } from "@/lib/admin/auth";
import { runImageMaintenance } from "@/lib/admin/image-cleanup";
import {
  ImageRejectedError,
  maxInputPixels,
  processArticleImage,
  type ImageRejection,
  type ProcessedImage,
} from "@/lib/admin/image-processing";
import { removeImageFiles } from "@/lib/admin/image-storage";
import { articleImageStore } from "@/lib/article-image-store";
import { articleImageMaxBytes, articleImageMaxMiB } from "@/lib/article-media";
import { detectArticleImageType } from "@/lib/article-media-server";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { readBoundedBody } from "@/lib/request-body";

const requestLimit = articleImageMaxBytes + 16 * 1024;
const megapixels = maxInputPixels / 1_000_000;

const rejected = {
  unreadable: { error: "This image couldn't be read. Use a PNG, JPEG, GIF, or WebP image.", status: 415 },
  "too-many-pixels": { error: `This image has too many pixels. Use one up to ${megapixels} megapixels, such as 8000 × 6000.`, status: 400 },
  // sharp counts every frame of an animation, so a long screen recording can be over the limit.
  "animation-too-large": {
    error: `This animation is too large. Use one up to ${megapixels} megapixels across all its frames, such as 100 frames at 800 × 600.`,
    status: 400,
  },
} as const satisfies Record<ImageRejection, { error: string; status: number }>;

export async function POST(request: Request) {
  const signIn = "Sign in with an editorial account to upload images.";
  if (!isAdminOrigin(request)) return Response.json({ error: signIn }, { status: 403 });
  const session = await getAdminSession();
  if (!session) return Response.json({ error: signIn, signInRequired: true }, { status: 403 });

  if (Number(request.headers.get("content-length")) > requestLimit) {
    return Response.json({ error: `Upload an image up to ${articleImageMaxMiB} MiB.` }, { status: 413 });
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    return Response.json({ error: "Choose an image to upload." }, { status: 400 });
  }

  let upload: FormData | null;
  try {
    const body = await readBoundedBody(request, requestLimit);
    upload = body && await new Response(body, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return Response.json({ error: "The image upload could not be read." }, { status: 400 });
  }
  if (!upload) return Response.json({ error: `Upload an image up to ${articleImageMaxMiB} MiB.` }, { status: 413 });

  const images = upload.getAll("image");
  const [image] = images;
  if (images.length !== 1 || !(image instanceof File) || image.size === 0 || image.size > articleImageMaxBytes) {
    return Response.json({ error: `Choose one image up to ${articleImageMaxMiB} MiB.` }, { status: 400 });
  }
  const bytes = Buffer.from(await image.arrayBuffer());
  const type = detectArticleImageType(bytes);
  if (!type) return Response.json({ error: "Use a PNG, JPEG, GIF, or WebP image." }, { status: 415 });

  // Upright, resized and without metadata such as GPS location; see lib/admin/image-processing.ts.
  let processed: ProcessedImage;
  try {
    processed = await processArticleImage(bytes, type);
  } catch (error) {
    if (error instanceof ImageRejectedError) {
      const { error: message, status } = rejected[error.reason];
      return Response.json({ error: message }, { status });
    }
    log("error", "Article image processing failed.", { error });
    return Response.json({ error: "The image could not be uploaded. Try again." }, { status: 500 });
  }

  // The file first, then its row: a row never points at a file that isn't there. A file left
  // behind by a failed insert is removed by the store's sweep a day later.
  const id = randomUUID();
  try {
    await articleImageStore().put(id, processed.bytes, type);
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO article_images (id, content_type, byte_size, sha256, width, height)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, type, processed.bytes.length, createHash("sha256").update(processed.bytes).digest(), processed.width, processed.height],
      );
      // The type, sizes and dimensions only, never the image or its file name.
      await recordAudit(client, auditActor(session), {
        action: "image.uploaded",
        entityId: id,
        details: {
          contentType: type,
          bytes: processed.bytes.length,
          originalBytes: bytes.length,
          width: processed.width,
          height: processed.height,
        },
      });
    });
  } catch (error) {
    log("error", "Article image upload failed.", { error });
    // Removes the file only if no row was committed for it after all; otherwise the sweep will.
    await removeImageFiles([id]).catch(() => undefined);
    return Response.json({ error: "The image could not be uploaded. Try again." }, { status: 500 });
  }

  // Clean up after the response so a cleanup problem never affects the upload.
  after(() => runImageMaintenance());
  return Response.json({ src: `/api/article-images/${id}` }, { status: 201 });
}
