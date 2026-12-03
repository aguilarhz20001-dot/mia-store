/** Nombre para mostrar de un estilo en el panel: «Negro · M» cuando tiene talla. */
export function variantLabel(name: string, size?: string | null) {
  return size ? `${name} · ${size}` : name;
}
