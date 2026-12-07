import type { ProductRow } from "@workspace/db";

export function toPublicProduct(row: ProductRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    ingredients: row.ingredients,
    category: row.category,
    unitType: row.unitType,
    weight: row.weight,
    packDescription: row.packDescription,
    price: row.price,
    imageUrl: row.imageData
      ? `/api/products/${encodeURIComponent(row.id)}/image?v=${row.updatedAt.getTime()}`
      : null,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
  };
}

const IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_IMAGE_BYTES = 1_800_000;

export function validateImageData(value: string): boolean {
  const match = IMAGE_RE.exec(value);
  if (!match) return false;
  return Buffer.from(match[2], "base64").length <= MAX_IMAGE_BYTES;
}

export function decodeImageData(value: string): { type: string; buffer: Buffer } | null {
  const match = IMAGE_RE.exec(value);
  if (!match) return null;
  return { type: `image/${match[1]}`, buffer: Buffer.from(match[2], "base64") };
}

