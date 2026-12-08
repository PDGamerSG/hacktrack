import { NextResponse, type NextRequest } from "next/server";
import { saveImage } from "@/lib/db";
import { MAX_IMAGE_BYTES, sniffImageType } from "@/lib/images";

/** Upload one picture for a hackathon's notes. The body is the raw image bytes. */
export async function POST(request: NextRequest) {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_IMAGE_BYTES) return tooLarge();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) return NextResponse.json({ error: "Choose an image to upload." }, { status: 400 });
  if (bytes.byteLength > MAX_IMAGE_BYTES) return tooLarge();
  const type = sniffImageType(bytes);
  if (!type) return NextResponse.json({ error: "Use a PNG, JPEG, WebP or GIF image." }, { status: 415 });
  const id = await saveImage(type, bytes);
  return NextResponse.json({ id }, { status: 201 });
}

const tooLarge = () => NextResponse.json({ error: "The image is too large. Use one under 3 MB." }, { status: 413 });
