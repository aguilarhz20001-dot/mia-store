import type { ProductVariant } from "./products";

/** Un estilo tal como lo ve el cliente: una tarjeta, con sus tallas (si tiene) y el stock de cada una. */
export type VariantGroup = {
  name: string;
  images: string[];
  image?: string;
  /** Una fila por talla (o una sola, sin talla) */
  rows: ProductVariant[];
  hasSizes: boolean;
  stock: number;
  inStock: boolean;
  /** Fila que representa al estilo en la galería (la primera con stock) */
  rep: ProductVariant;
};

/** Junta las filas con el mismo nombre en un solo estilo, respetando el orden. */
export function groupVariants(variants: ProductVariant[] = []): VariantGroup[] {
  const map = new Map<string, ProductVariant[]>();
  for (const v of variants) map.set(v.name, [...(map.get(v.name) ?? []), v]);
  return [...map.entries()].map(([name, rows]) => {
    const stock = rows.reduce((n, r) => n + r.stock, 0);
    const first = rows.find((r) => r.images.length > 0) ?? rows[0];
    return {
      name,
      images: first.images,
      image: first.image,
      rows,
      hasSizes: rows.some((r) => !!r.size),
      stock,
      inStock: stock > 0,
      rep: rows.find((r) => r.inStock) ?? rows[0],
    };
  });
}
