/**
 * Color del puntito de cada estilo en la tienda.
 * Si el nombre del estilo trae un color («Negro», «Gris oscuro», «Rosa pastel»…), el puntito
 * sale de ese color. Si el nombre no es un color («Gatitos», «Corazones»…), se usa la paleta
 * de la marca según la posición del estilo.
 */

const BRAND_FALLBACK = ["#d6338a", "#a58cf5", "#ff5fa8", "#1f3a8a", "#c026a3", "#7c5cd6"];

const COLORS: Record<string, string> = {
  negro: "#1a1a1a",
  blanco: "#ffffff",
  gris: "#8e8e93",
  plateado: "#c0c0c0",
  plata: "#c0c0c0",
  dorado: "#d4af37",
  oro: "#d4af37",
  beige: "#d9c2a0",
  crema: "#f3e5c8",
  cafe: "#6f4e37",
  marron: "#6f4e37",
  chocolate: "#5a3825",
  cafe_claro: "#a67b5b",
  rojo: "#d92b2b",
  vino: "#722f37",
  guinda: "#722f37",
  coral: "#ff6f61",
  salmon: "#fa8072",
  durazno: "#ffb38a",
  naranja: "#ff8a1f",
  anaranjado: "#ff8a1f",
  mostaza: "#e1ad01",
  amarillo: "#ffd633",
  verde: "#2e9e5b",
  menta: "#98e0c0",
  oliva: "#6b7f2a",
  turquesa: "#1fb5b0",
  celeste: "#7cc7f2",
  azul: "#2f5fd0",
  "azul marino": "#1b2a5c",
  "azul rey": "#2147c7",
  morado: "#7b3fb8",
  violeta: "#7b3fb8",
  purpura: "#7b3fb8",
  lila: "#c3a6f2",
  lavanda: "#c8b6f0",
  fucsia: "#e0218a",
  magenta: "#d0206f",
  rosa: "#f06ba8",
  rosado: "#f06ba8",
  "rosa fuerte": "#e0218a",
  "rosa palo": "#e8b4c0",
  "rosa pastel": "#f8c8dc",
};

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Las frases más largas primero, para que «azul marino» gane sobre «azul».
const KEYS = Object.keys(COLORS).sort((a, b) => b.length - a.length);

export function variantDotColor(name: string, index: number): string {
  const n = ` ${normalize(name)} `;
  for (const key of KEYS) {
    if (n.includes(` ${key.replace("_", " ")} `)) return COLORS[key];
  }
  return BRAND_FALLBACK[index % BRAND_FALLBACK.length];
}
