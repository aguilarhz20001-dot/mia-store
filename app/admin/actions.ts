"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { computeCash } from "@/lib/admin/cash";
import type { ActionResult, PaidFrom } from "@/lib/admin/types";
import { slugify } from "@/lib/format";
import { loadRawData } from "@/lib/admin/data";
import { computeClosing } from "@/lib/admin/closing";
import { isValidDate } from "@/lib/admin/periods";

export type ProductInput = {
  id?: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  price: number;
  sizes: string[];
  badge: string | null;
  featured: boolean;
  active: boolean;
  images: string[];
  video_url: string | null;
};

export type PurchaseInput = {
  product_id: string;
  variant_id?: string | null;
  qty: number;
  unit_cost: number;
  supplier: string | null;
  purchased_at: string;
  notes: string | null;
  /** Con qué dinero se pagó. Si no se indica, se toma de la caja. */
  paid_from?: PaidFrom;
  /** Si se escribe, se crea este estilo nuevo en el producto y la compra queda en él. */
  new_variant_name?: string | null;
};

export type ReceiveStockInput = {
  name: string;
  category: string;
  qty: number;
  unit_cost: number;
  supplier: string | null;
  purchased_at: string;
  notes: string | null;
  paid_from?: PaidFrom;
};

export type CategoryInput = {
  id?: string;
  label: string;
  description: string;
  icon: string;
};

export type ClosingInput = {
  name: string;
  start: string;
  end: string;
  notes: string | null;
};

export type ExpenseInput = {
  description: string;
  category: string | null;
  amount: number;
  spent_at: string;
  notes: string | null;
  paid_from?: PaidFrom;
};

export type SaleInput = {
  product_id: string;
  variant_id?: string | null;
  qty: number;
  unit_price: number;
  customer: string | null;
  channel: string | null;
  sold_at: string;
  notes: string | null;
};

async function getAdminClient() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? supabase : null;
}

/** Refresca la tienda y el panel después de un cambio. */
function refresh() {
  revalidatePath("/", "layout");
}

function friendly(message: string, code?: string) {
  if (code === "23505") return "Ya existe un producto con ese enlace (slug). Cambia el nombre o el enlace.";
  if (code === "23503") return "Este producto ya tiene compras o ventas. Mejor ocúltalo de la tienda en vez de borrarlo.";
  return message;
}

const NO_SESSION: ActionResult = { ok: false, error: "Tu sesión terminó. Vuelve a entrar al panel." };

export async function saveProduct(input: ProductInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;

  const name = input.name.trim();
  const slug = input.slug.trim();
  if (!name) return { ok: false, error: "Escribe el nombre del producto." };
  if (!slug) return { ok: false, error: "El enlace del producto no puede estar vacío." };
  if (!Number.isFinite(input.price) || input.price < 0) return { ok: false, error: "El precio no es válido." };

  const fields = {
    slug,
    name,
    description: input.description.trim(),
    category: input.category,
    price: input.price,
    sizes: input.sizes,
    badge: input.badge?.trim() || null,
    featured: input.featured,
    active: input.active,
    images: input.images,
    video_url: input.video_url?.trim() || null,
  };

  if (input.id) {
    const { error } = await supabase.from("products").update(fields).eq("id", input.id);
    if (error) return { ok: false, error: friendly(error.message, error.code) };
    refresh();
    return { ok: true, id: input.id };
  }

  const { data, error } = await supabase.from("products").insert(fields).select("id").single();
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true, id: data.id as string };
}

/**
 * Borra un producto por completo: sus ventas, compras, estilos y el producto mismo.
 * (deleteProduct de abajo solo funciona si el producto nunca tuvo compras ni ventas.)
 * Si el producto está en algún pedido de clientes, no se borra: primero hay que borrar ese pedido.
 */
export async function deleteProductFully(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;

  const { count, error: countError } = await supabase.from("order_items").select("id", { count: "exact", head: true }).eq("product_id", id);
  // Si la tabla de pedidos aún no existe (PGRST205 / 42P01) no hay nada que revisar
  if (countError && countError.code !== "PGRST205" && countError.code !== "42P01") return { ok: false, error: countError.message };
  if ((count ?? 0) > 0) {
    return { ok: false, error: "Este producto aparece en pedidos de clientes. Borra primero esos pedidos (o ocúltalo de la tienda en Productos)." };
  }

  const steps = [
    supabase.from("sales").delete().eq("product_id", id),
    supabase.from("purchases").delete().eq("product_id", id),
  ];
  for (const step of steps) {
    const { error } = await step;
    if (error) return { ok: false, error: error.message };
  }
  const { error } = await supabase.from("products").delete().eq("id", id); // los estilos se borran con él
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true };
}

export async function deleteProduct(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("products").delete().eq("id", id);
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true };
}

/** Si falta la columna/tabla de la caja, explica qué hacer. */
function cashError(message: string, code?: string) {
  if (code === "PGRST204" || code === "42703" || code === "PGRST205" || code === "42P01")
    return "Falta activar la caja. Corre el archivo supabase/caja.sql en el SQL Editor de Supabase y vuelve a intentar.";
  return message;
}

const paidFromOf = (v?: PaidFrom): PaidFrom => (v === "personal" ? "personal" : "caja");

export async function createPurchase(input: PurchaseInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  if (!input.product_id) return { ok: false, error: "Elige el producto." };
  if (!Number.isInteger(input.qty) || input.qty <= 0) return { ok: false, error: "La cantidad debe ser un número entero mayor a 0." };
  if (!Number.isFinite(input.unit_cost) || input.unit_cost < 0) return { ok: false, error: "El costo por unidad no es válido." };

  // Estilo nuevo: se crea primero (solo en productos que ya tienen estilos) y la compra se anota en él.
  let variantId = input.variant_id || null;
  let createdVariantId: string | null = null;
  const newName = input.new_variant_name?.trim();
  if (newName) {
    const { data: existing, error: existingError } = await supabase
      .from("product_variants")
      .select("sort_order")
      .eq("product_id", input.product_id)
      .order("sort_order", { ascending: false })
      .limit(1);
    if (existingError) return { ok: false, error: variantError(existingError.message, existingError.code) };
    if (!existing || existing.length === 0) {
      return { ok: false, error: "Este producto todavía no tiene estilos. Agrégalos primero desde Productos." };
    }
    const { data: created, error: createError } = await supabase
      .from("product_variants")
      .insert({ product_id: input.product_id, name: newName, images: [], active: true, sort_order: ((existing[0].sort_order as number) ?? -1) + 1 })
      .select("id")
      .single();
    if (createError) {
      if (createError.code === "23505") return { ok: false, error: `Ya existe un estilo llamado «${newName}». Elígelo de la lista.` };
      return { ok: false, error: variantError(createError.message, createError.code) };
    }
    createdVariantId = created.id as string;
    variantId = createdVariantId;
  }

  const { error } = await supabase.from("purchases").insert({
    product_id: input.product_id,
    variant_id: variantId,
    qty: input.qty,
    unit_cost: input.unit_cost,
    supplier: input.supplier?.trim() || null,
    purchased_at: input.purchased_at,
    notes: input.notes?.trim() || null,
    paid_from: paidFromOf(input.paid_from),
  });
  if (error) {
    if (createdVariantId) await supabase.from("product_variants").delete().eq("id", createdVariantId); // no dejar un estilo vacío a medias
    return { ok: false, error: cashError(friendly(error.message, error.code), error.code) };
  }
  refresh();
  return { ok: true };
}

/**
 * Ingresa mercadería nueva a la bodega: crea el producto (oculto en la tienda y con precio 0)
 * y registra su primera compra con el costo. Luego se completa en Productos (precio, fotos, etc.).
 */
export async function receiveNewStock(input: ReceiveStockInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;

  const name = input.name.trim();
  if (!name) return { ok: false, error: "Escribe el nombre del producto." };
  if (!input.category) return { ok: false, error: "Elige la categoría del producto." };
  if (!Number.isInteger(input.qty) || input.qty <= 0) return { ok: false, error: "La cantidad debe ser un número entero mayor a 0." };
  if (!Number.isFinite(input.unit_cost) || input.unit_cost < 0) return { ok: false, error: "El costo por unidad no es válido." };

  const base = slugify(name) || "producto";
  let productId = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    const { data, error } = await supabase
      .from("products")
      .insert({ slug, name, category: input.category, price: 0, active: false })
      .select("id")
      .single();
    if (!error) {
      productId = data.id as string;
      break;
    }
    if (error.code === "23503") return { ok: false, error: "Esa categoría ya no existe. Elige otra." };
    if (error.code !== "23505") return { ok: false, error: friendly(error.message, error.code) };
  }
  if (!productId) return { ok: false, error: "No se pudo crear el producto. Intenta con otro nombre." };

  const { error: purchaseError } = await supabase.from("purchases").insert({
    product_id: productId,
    qty: input.qty,
    unit_cost: input.unit_cost,
    supplier: input.supplier?.trim() || null,
    purchased_at: input.purchased_at,
    notes: input.notes?.trim() || null,
    paid_from: paidFromOf(input.paid_from),
  });
  if (purchaseError) {
    await supabase.from("products").delete().eq("id", productId); // no dejar un producto vacío a medias
    return { ok: false, error: cashError(friendly(purchaseError.message, purchaseError.code), purchaseError.code) };
  }

  refresh();
  return { ok: true, id: productId };
}

function categoryError(message: string, code?: string) {
  if (code === "PGRST205" || code === "42P01")
    return "Todavía no existe la tabla de categorías. Corre el archivo supabase/categorias.sql en el SQL Editor de Supabase.";
  if (code === "23505") return "Ya existe una categoría con ese nombre.";
  return message;
}

/** Crea una categoría nueva o edita nombre, descripción e ícono de una existente. */
export async function saveCategory(input: CategoryInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;

  const label = input.label.trim();
  if (!label) return { ok: false, error: "Escribe el nombre de la categoría." };
  const fields = { label, description: input.description.trim(), icon: input.icon || "package" };

  if (input.id) {
    // El "enlace" (id) no cambia al renombrar, así los productos y los links siguen funcionando.
    const { error } = await supabase.from("categories").update(fields).eq("id", input.id);
    if (error) return { ok: false, error: categoryError(error.message, error.code) };
    refresh();
    return { ok: true, id: input.id };
  }

  const id = slugify(label);
  if (!id) return { ok: false, error: "El nombre debe tener letras o números." };

  const { data: last, error: lastError } = await supabase
    .from("categories")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1);
  if (lastError) return { ok: false, error: categoryError(lastError.message, lastError.code) };
  const sortOrder = ((last?.[0]?.sort_order as number | undefined) ?? -1) + 1;

  const { error } = await supabase.from("categories").insert({ id, ...fields, sort_order: sortOrder });
  if (error) return { ok: false, error: categoryError(error.message, error.code) };
  refresh();
  return { ok: true, id };
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) {
    if (error.code === "23503")
      return { ok: false, error: "Esta categoría todavía tiene productos. Pásalos a otra categoría antes de borrarla." };
    return { ok: false, error: categoryError(error.message, error.code) };
  }
  refresh();
  return { ok: true };
}

/** Sube o baja una categoría en el orden en que se muestra en la tienda. */
export async function moveCategory(id: string, direction: -1 | 1): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;

  const { data, error } = await supabase
    .from("categories")
    .select("id")
    .order("sort_order", { ascending: true })
    .order("label", { ascending: true });
  if (error || !data) return { ok: false, error: categoryError(error?.message ?? "No se pudo leer las categorías.", error?.code) };

  const ids = data.map((r) => r.id as string);
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return { ok: true };
  [ids[from], ids[to]] = [ids[to], ids[from]];

  const results = await Promise.all(ids.map((cid, i) => supabase.from("categories").update({ sort_order: i }).eq("id", cid)));
  const failed = results.find((r) => r.error);
  if (failed?.error) return { ok: false, error: categoryError(failed.error.message, failed.error.code) };
  refresh();
  return { ok: true };
}

function closingError(message: string, code?: string) {
  if (code === "PGRST205" || code === "42P01")
    return "Todavía no existe la tabla de cuadres. Corre el archivo supabase/cuadres.sql en el SQL Editor de Supabase.";
  return message;
}

/** Guarda un cuadre: calcula los números del período en el servidor y los deja congelados. */
export async function saveClosing(input: ClosingInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;

  const name = input.name.trim();
  if (!name) return { ok: false, error: "Ponle un nombre al cuadre." };
  if (!isValidDate(input.start) || !isValidDate(input.end)) return { ok: false, error: "Las fechas no son válidas." };
  if (input.end < input.start) return { ok: false, error: "La fecha final no puede ser antes de la inicial." };

  const raw = await loadRawData(supabase);
  if (raw.error) return { ok: false, error: raw.error };
  const snapshot = computeClosing(raw.products, raw.purchases, raw.sales, input.start, input.end, raw.expenses, raw.variants);

  const { data, error } = await supabase
    .from("closings")
    .insert({ name, period_start: input.start, period_end: input.end, notes: input.notes?.trim() || null, snapshot })
    .select("id")
    .single();
  if (error) return { ok: false, error: closingError(error.message, error.code) };
  refresh();
  return { ok: true, id: data.id as string };
}

export async function deleteClosing(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("closings").delete().eq("id", id);
  if (error) return { ok: false, error: closingError(error.message, error.code) };
  refresh();
  return { ok: true };
}

/**
 * Corrige el stock a la cantidad real. Solo sirve para BAJARLO (por si pusiste de más):
 * se le quita lo que sobra a las compras más recientes de ese producto/estilo, así el costo
 * promedio y las ganancias quedan bien. Para subirlo hay que registrar una compra (Reponer).
 */
export async function setStock(input: { product_id: string; variant_id: string | null; target: number }): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  if (!Number.isInteger(input.target) || input.target < 0) return { ok: false, error: "El stock debe ser un número entero, 0 o más." };

  const { data: product, error: pError } = await supabase.from("products").select("id").eq("id", input.product_id).maybeSingle();
  if (pError) return { ok: false, error: pError.message };
  if (!product) return { ok: false, error: "No se encontró el producto." };

  const { count: styles } = await supabase.from("product_variants").select("id", { count: "exact", head: true }).eq("product_id", input.product_id);
  if ((styles ?? 0) > 0 && !input.variant_id) return { ok: false, error: "Este producto tiene estilos: corrige el stock de cada estilo." };

  const scope = (q: any) => (input.variant_id ? q.eq("variant_id", input.variant_id) : q.eq("product_id", input.product_id));

  const { data: purchases, error: buyError } = await scope(supabase.from("purchases").select("id, qty, created_at").order("created_at", { ascending: false }));
  if (buyError) return { ok: false, error: buyError.message };
  const { data: sales, error: sellError } = await scope(supabase.from("sales").select("qty"));
  if (sellError) return { ok: false, error: sellError.message };

  const bought = (purchases ?? []).reduce((n: number, p: { qty: number }) => n + p.qty, 0);
  const sold = (sales ?? []).reduce((n: number, s: { qty: number }) => n + s.qty, 0);
  const current = bought - sold;

  if (input.target === current) return { ok: true };
  if (input.target > current) {
    return { ok: false, error: `Ahora hay ${current}. Para subirlo registra una compra con «+ Reponer», así queda el costo.` };
  }

  let remaining = current - input.target; // unidades que sobran
  for (const p of purchases ?? []) {
    if (remaining <= 0) break;
    if (p.qty <= remaining) {
      const { error } = await supabase.from("purchases").delete().eq("id", p.id);
      if (error) return { ok: false, error: friendly(error.message, error.code) };
      remaining -= p.qty;
    } else {
      const { error } = await supabase.from("purchases").update({ qty: p.qty - remaining }).eq("id", p.id);
      if (error) return { ok: false, error: friendly(error.message, error.code) };
      remaining = 0;
    }
  }
  refresh();
  return { ok: true };
}

export async function deletePurchase(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("purchases").delete().eq("id", id);
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true };
}

function expenseError(message: string, code?: string) {
  if (code === "PGRST205" || code === "42P01")
    return "Todavía no existe la tabla de gastos. Corre el archivo supabase/gastos.sql en el SQL Editor de Supabase.";
  return message;
}

export async function createExpense(input: ExpenseInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const description = input.description.trim();
  if (!description) return { ok: false, error: "Escribe en qué se gastó (ej. bolsas, gasolina)." };
  if (!Number.isFinite(input.amount) || input.amount <= 0) return { ok: false, error: "El monto debe ser mayor a 0." };
  if (!isValidDate(input.spent_at)) return { ok: false, error: "La fecha no es válida." };

  const { error } = await supabase.from("expenses").insert({
    description,
    category: input.category || null,
    amount: input.amount,
    spent_at: input.spent_at,
    notes: input.notes?.trim() || null,
    paid_from: paidFromOf(input.paid_from),
  });
  if (error) return { ok: false, error: cashError(expenseError(error.message, error.code), error.code) };
  refresh();
  return { ok: true };
}

export async function deleteExpense(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("expenses").delete().eq("id", id);
  if (error) return { ok: false, error: expenseError(error.message, error.code) };
  refresh();
  return { ok: true };
}

function cashTableError(message: string, code?: string) {
  if (code === "PGRST205" || code === "42P01") return cashError(message, code);
  return message;
}

/** Mete o saca dinero de la caja (ej. "Dinero inicial", "Pusimos de nuestro bolsillo", "Retiro de ganancia"). */
export async function createCashMovement(input: { kind: "deposito" | "retiro"; amount: number; concept: string; moved_at: string }): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const concept = input.concept.trim();
  if (input.kind !== "deposito" && input.kind !== "retiro") return { ok: false, error: "Elige si metes o sacas dinero." };
  if (!concept) return { ok: false, error: "Escribe el motivo (ej. dinero inicial, retiro de ganancia)." };
  if (!Number.isFinite(input.amount) || input.amount <= 0) return { ok: false, error: "El monto debe ser mayor a 0." };
  if (!isValidDate(input.moved_at)) return { ok: false, error: "La fecha no es válida." };

  const { error } = await supabase.from("cash_movements").insert({ kind: input.kind, amount: input.amount, concept, moved_at: input.moved_at });
  if (error) return { ok: false, error: cashTableError(error.message, error.code) };
  refresh();
  return { ok: true };
}

export async function deleteCashMovement(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("cash_movements").delete().eq("id", id);
  if (error) return { ok: false, error: cashTableError(error.message, error.code) };
  refresh();
  return { ok: true };
}

/** "Contar la caja": se escribe cuánto hay de verdad y el sistema registra la diferencia como ajuste. */
export async function countCash(input: { real: number; today: string }): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  if (!Number.isFinite(input.real) || input.real < 0) return { ok: false, error: "Escribe cuánto dinero hay en la caja (0 o más)." };
  if (!isValidDate(input.today)) return { ok: false, error: "La fecha no es válida." };

  const raw = await loadRawData(supabase);
  if (raw.cashMissing) return { ok: false, error: cashError("", "42P01") };
  const { balance } = computeCash(raw.purchases, raw.sales, raw.expenses, raw.cashMovements);
  const diff = Math.round((input.real - balance) * 100) / 100;
  if (diff === 0) return { ok: true };

  const { error } = await supabase.from("cash_movements").insert({
    kind: diff > 0 ? "deposito" : "retiro",
    amount: Math.abs(diff),
    concept: "Ajuste al contar la caja",
    moved_at: input.today,
  });
  if (error) return { ok: false, error: cashTableError(error.message, error.code) };
  refresh();
  return { ok: true };
}

export async function createSale(input: SaleInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  if (!input.product_id) return { ok: false, error: "Elige el producto." };
  if (!Number.isInteger(input.qty) || input.qty <= 0) return { ok: false, error: "La cantidad debe ser un número entero mayor a 0." };
  if (!Number.isFinite(input.unit_price) || input.unit_price < 0) return { ok: false, error: "El precio de venta no es válido." };

  // unit_cost se deja en null: la base de datos le pone el costo promedio y valida el stock.
  const { error } = await supabase.from("sales").insert({
    product_id: input.product_id,
    variant_id: input.variant_id || null,
    qty: input.qty,
    unit_price: input.unit_price,
    unit_cost: null,
    customer: input.customer?.trim() || null,
    channel: input.channel || null,
    sold_at: input.sold_at,
    notes: input.notes?.trim() || null,
  });
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true };
}

export async function deleteSale(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("sales").delete().eq("id", id);
  if (error) return { ok: false, error: friendly(error.message, error.code) };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
//  Estilos (variantes) de un producto
// ---------------------------------------------------------------------------

export type VariantInput = {
  id?: string;
  product_id: string;
  name: string;
  /** Talla de este estilo (ej. «M»). Vacío = el estilo no se divide en tallas. */
  size?: string | null;
  images: string[];
  active: boolean;
  /** Solo al crear: unidades iniciales de este estilo y lo que costó cada una */
  initial_qty?: number;
  initial_cost?: number;
  /** Solo al crear: pasar unidades que YA tienes de otro estilo (no se compra nada nuevo, el total no cambia) */
  take_from?: string;
  take_qty?: number;
};

function variantError(message: string, code?: string) {
  if (code === "PGRST205" || code === "42P01")
    return "Todavía no existe la tabla de estilos. Corre el archivo supabase/variantes-y-pedidos.sql en el SQL Editor de Supabase.";
  if (code === "23505") return "Ya hay un estilo con ese nombre y esa talla en este producto.";
  if (code === "42703") return "Falta activar las tallas por estilo. Corre el archivo supabase/tallas-por-estilo.sql en el SQL Editor de Supabase.";
  if (code === "23503") return "Este estilo ya tiene compras, ventas o pedidos. Mejor ocúltalo en vez de borrarlo.";
  if (code === "PGRST202" || code === "42883")
    return "Falta activar el paso de unidades entre estilos. Corre el archivo supabase/mover-stock-estilos.sql en el SQL Editor de Supabase.";
  return message;
}

export async function saveVariant(input: VariantInput): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;

  const name = input.name.trim();
  if (!name) return { ok: false, error: "Escribe el nombre del estilo." };

  const size = input.size?.trim() || null;

  if (input.id) {
    const { data: current, error: currentError } = await supabase.from("product_variants").select("name, product_id").eq("id", input.id).single();
    if (currentError || !current) return { ok: false, error: currentError ? variantError(currentError.message, currentError.code) : "No se encontró el estilo." };
    const { error } = await supabase
      .from("product_variants")
      .update({ name, size, images: input.images, active: input.active })
      .eq("id", input.id);
    if (error) return { ok: false, error: variantError(error.message, error.code) };
    // Las otras tallas del mismo estilo comparten nombre, fotos y visibilidad: se actualizan juntas.
    const { error: siblingsError } = await supabase
      .from("product_variants")
      .update({ name, images: input.images, active: input.active })
      .eq("product_id", current.product_id as string)
      .eq("name", current.name as string)
      .neq("id", input.id);
    if (siblingsError) return { ok: false, error: `Se guardó, pero no se pudieron actualizar las otras tallas: ${variantError(siblingsError.message, siblingsError.code)}` };
    refresh();
    return { ok: true, id: input.id };
  }

  const qty = input.initial_qty ?? 0;
  const cost = input.initial_cost ?? 0;
  const takeQty = input.take_qty ?? 0;
  if (takeQty && (!Number.isInteger(takeQty) || takeQty <= 0)) return { ok: false, error: "La cantidad a pasar debe ser un número entero." };
  if (takeQty > 0 && !input.take_from) return { ok: false, error: "Elige de cuál estilo salen las unidades." };
  if (qty && (!Number.isInteger(qty) || qty <= 0)) return { ok: false, error: "La cantidad inicial debe ser un número entero." };
  if (qty > 0 && (!Number.isFinite(cost) || cost < 0)) return { ok: false, error: "Escribe cuánto te costó cada unidad." };

  const { data: existing, error: existingError } = await supabase
    .from("product_variants")
    .select("sort_order")
    .eq("product_id", input.product_id)
    .order("sort_order", { ascending: false })
    .limit(1);
  if (existingError) return { ok: false, error: variantError(existingError.message, existingError.code) };
  const isFirst = !existing || existing.length === 0;
  let sortOrder = ((existing?.[0]?.sort_order as number | undefined) ?? -1) + 1;

  // Otra talla de un estilo que ya existe: usa sus fotos y queda junto a él.
  let images = input.images;
  let active = input.active;
  const { data: sibling } = await supabase
    .from("product_variants")
    .select("images, sort_order, active")
    .eq("product_id", input.product_id)
    .eq("name", name)
    .order("sort_order")
    .limit(1);
  if (sibling && sibling.length > 0) {
    if (images.length === 0) images = (sibling[0].images as string[] | null) ?? [];
    sortOrder = sibling[0].sort_order as number;
    active = sibling[0].active as boolean;
  }

  const { data, error } = await supabase
    .from("product_variants")
    .insert({ product_id: input.product_id, name, size, images, active, sort_order: sortOrder })
    .select("id")
    .single();
  if (error) return { ok: false, error: variantError(error.message, error.code) };
  const variantId = data.id as string;

  // Primer estilo de un producto que ya tenía stock: esas unidades pasan a este estilo.
  if (isFirst) {
    const [p, s] = await Promise.all([
      supabase.from("purchases").update({ variant_id: variantId }).eq("product_id", input.product_id).is("variant_id", null),
      supabase.from("sales").update({ variant_id: variantId }).eq("product_id", input.product_id).is("variant_id", null),
    ]);
    const failed = p.error ?? s.error;
    if (failed) return { ok: false, error: `El estilo se creó, pero no se pudo asignar el stock que ya tenías: ${failed.message}` };
  }

  // Unidades que ya existían en otro estilo: se pasan a este (el total del producto no cambia).
  if (input.take_from && takeQty > 0) {
    const { error: moveError } = await supabase.rpc("transfer_variant_stock", {
      p_from: input.take_from,
      p_to: variantId,
      p_qty: takeQty,
    });
    if (moveError) return { ok: false, error: `El estilo se creó, pero no se pudieron pasar las unidades: ${variantError(moveError.message, moveError.code)}` };
  }

  if (qty > 0) {
    const { error: purchaseError } = await supabase.from("purchases").insert({
      product_id: input.product_id,
      variant_id: variantId,
      qty,
      unit_cost: cost,
      purchased_at: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala" }).format(new Date()),
      notes: `Stock inicial · estilo ${name}`,
    });
    if (purchaseError) return { ok: false, error: `El estilo se creó, pero no la compra inicial: ${purchaseError.message}` };
  }

  refresh();
  return { ok: true, id: variantId };
}

/** Deja el stock de un estilo en la cantidad indicada (sube con una compra de corrección, baja quitando de las compras recientes). */
export async function adjustVariantStock(input: { variant_id: string; new_stock: number; unit_cost?: number }): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  if (!Number.isInteger(input.new_stock) || input.new_stock < 0) return { ok: false, error: "La cantidad debe ser un número entero, 0 o más." };
  if (input.unit_cost !== undefined && (!Number.isFinite(input.unit_cost) || input.unit_cost < 0))
    return { ok: false, error: "El costo debe ser un número válido." };
  const { error } = await supabase.rpc("adjust_variant_stock", {
    p_variant: input.variant_id,
    p_new_stock: input.new_stock,
    p_unit_cost: input.unit_cost ?? null,
  });
  if (error) return { ok: false, error: variantError(error.message, error.code) };
  refresh();
  return { ok: true };
}

/** Pasa unidades de un estilo a otro del mismo producto (el total no cambia). */
export async function moveVariantStock(input: { from: string; to: string; qty: number }): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  if (!Number.isInteger(input.qty) || input.qty <= 0) return { ok: false, error: "La cantidad debe ser un número entero mayor que cero." };
  const { error } = await supabase.rpc("transfer_variant_stock", { p_from: input.from, p_to: input.to, p_qty: input.qty });
  if (error) return { ok: false, error: variantError(error.message, error.code) };
  refresh();
  return { ok: true };
}

export async function deleteVariant(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("product_variants").delete().eq("id", id);
  if (error) return { ok: false, error: variantError(error.message, error.code) };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
//  Pedidos guardados desde el carrito (WhatsApp)
// ---------------------------------------------------------------------------

function orderError(message: string, code?: string) {
  if (code === "PGRST205" || code === "42P01" || code === "PGRST202")
    return "Todavía no existen los pedidos. Corre el archivo supabase/variantes-y-pedidos.sql en el SQL Editor de Supabase.";
  return message;
}

/** Marca el pedido como vendido: crea las ventas y descuenta el stock (todo o nada). */
export async function fulfillOrder(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.rpc("fulfill_order", { p_order_id: id });
  if (error) return { ok: false, error: orderError(error.message, error.code) };
  refresh();
  return { ok: true };
}

/** Deshace un pedido vendido: borra sus ventas y las unidades vuelven a la bodega. */
export async function reopenOrder(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.rpc("reopen_order", { p_order_id: id });
  if (error) return { ok: false, error: orderError(error.message, error.code) };
  refresh();
  return { ok: true };
}

export async function cancelOrder(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("orders").update({ status: "cancelado" }).eq("id", id).eq("status", "pendiente");
  if (error) return { ok: false, error: orderError(error.message, error.code) };
  refresh();
  return { ok: true };
}

/** Vuelve a poner como pendiente un pedido cancelado por error. */
export async function restoreOrder(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("orders").update({ status: "pendiente" }).eq("id", id).eq("status", "cancelado");
  if (error) return { ok: false, error: orderError(error.message, error.code) };
  refresh();
  return { ok: true };
}

/** Borra un pedido cancelado (los vendidos se deshacen primero). */
export async function deleteOrder(id: string): Promise<ActionResult> {
  const supabase = await getAdminClient();
  if (!supabase) return NO_SESSION;
  const { error } = await supabase.from("orders").delete().eq("id", id).eq("status", "cancelado");
  if (error) return { ok: false, error: orderError(error.message, error.code) };
  refresh();
  return { ok: true };
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}
