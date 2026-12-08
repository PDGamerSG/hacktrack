import { NextResponse, type NextRequest } from "next/server";
import { deleteImage, imageInUse, readImage } from "@/lib/db";
import { isImageId } from "@/lib/images";

const notFound = () => NextResponse.json({ error: "Image not found." }, { status: 404 });

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isImageId(id)) return notFound();
  const image = await readImage(id);
  if (!image) return notFound();
  return new Response(Buffer.from(image.data, "base64"), {
    headers: {
      "Content-Type": image.type,
      // An id always names the same bytes: a new picture gets a new id.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** Removes an upload that never got attached, for example when saving the hackathon failed. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isImageId(id)) return notFound();
  if (await imageInUse(id))
    return NextResponse.json({ error: "This image is attached to a hackathon. Remove it there." }, { status: 409 });
  await deleteImage(id);
  return NextResponse.json({ ok: true });
}
