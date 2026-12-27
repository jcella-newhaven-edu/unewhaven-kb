import { after } from "next/server";
import { auditActor, recordAudit } from "@/lib/admin/audit";
import { getAdminSession, isAdminOrigin } from "@/lib/admin/auth";
import { articleImageMaxBytes } from "@/lib/article-media";
import { detectArticleImageType } from "@/lib/article-media-server";
import { removeOrphanedImages } from "@/lib/admin/image-cleanup";
import { log } from "@/lib/log";
import { withTransaction } from "@/lib/postgres";
import { readBoundedBody } from "@/lib/request-body";

const requestLimit = articleImageMaxBytes + 16 * 1024;

async function cleanUpImages() {
  try {
    const removed = await removeOrphanedImages();
    if (removed) log("info", "Removed unused article images.", { removed });
  } catch (error) {
    log("error", "Unused article image cleanup failed.", { error });
  }
}

export async function POST(request: Request) {
  const signIn = "Sign in with an editorial account to upload images.";
  if (!isAdminOrigin(request)) return Response.json({ error: signIn }, { status: 403 });
  const session = await getAdminSession();
  if (!session) return Response.json({ error: signIn, signInRequired: true }, { status: 403 });

  if (Number(request.headers.get("content-length")) > requestLimit) {
    return Response.json({ error: "Upload an image up to 5 MB." }, { status: 413 });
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
  if (!upload) return Response.json({ error: "Upload an image up to 5 MB." }, { status: 413 });

  const images = upload.getAll("image");
  const [image] = images;
  if (images.length !== 1 || !(image instanceof File) || image.size === 0 || image.size > articleImageMaxBytes) {
    return Response.json({ error: "Choose one image up to 5 MB." }, { status: 400 });
  }
  const bytes = Buffer.from(await image.arrayBuffer());
  const type = detectArticleImageType(bytes);
  if (!type) return Response.json({ error: "Use a PNG, JPEG, GIF, or WebP image." }, { status: 415 });

  let saved: { id: string };
  try {
    saved = await withTransaction(async (client) => {
      const { rows: [image] } = await client.query<{ id: string }>(
        "INSERT INTO article_images (content_type, content) VALUES ($1, $2) RETURNING id::text",
        [type, bytes],
      );
      // The type and size only, never the image or its file name.
      await recordAudit(client, auditActor(session), {
        action: "image.uploaded",
        entityId: image.id,
        details: { contentType: type, bytes: bytes.length },
      });
      return image;
    });
  } catch (error) {
    log("error", "Article image upload failed.", { error });
    return Response.json({ error: "The image could not be uploaded. Try again." }, { status: 500 });
  }

  // Clean up after the response so a cleanup problem never affects the upload.
  after(cleanUpImages);
  return Response.json({ src: `/api/article-images/${saved.id}` }, { status: 201 });
}
