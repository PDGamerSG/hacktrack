/** Note images: small raster pictures attached to a hackathon's notes. */

/** The browser shrinks pictures before upload, so real uploads are far below this. */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export type ImageType = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

export interface StoredImage {
  type: ImageType;
  /** Base64 of the image bytes. */
  data: string;
  createdAt: string;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isImageId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

export const imageDocName = (id: string) => `image-${id}`;

export const imageUrl = (id: string) => `/api/images/${id}`;

/**
 * Reads the type from the file's first bytes, not from what the client claims.
 * SVG and other formats are refused because they can carry scripts.
 */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  const at = (offset: number, ...values: number[]) => values.every((v, i) => bytes[offset + i] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (at(4, 0x37, 0x61) || at(4, 0x39, 0x61))) return "image/gif";
  return null;
}
