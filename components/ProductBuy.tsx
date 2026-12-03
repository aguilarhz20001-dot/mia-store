"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Minus, Plus, ShoppingBag } from "lucide-react";
import type { Product, ProductVariant } from "@/lib/products";
import { addToCart } from "@/lib/cart";
import { formatQ } from "@/lib/format";
import { variantDotColor } from "@/lib/variantColor";
import { groupVariants, type VariantGroup } from "@/lib/variantGroups";
import { useProductView } from "./ProductViewContext";

const MAX_PER_LINE = 99;


export default function ProductBuy({ product }: { product: Product }) {
  const { previewId, setPreviewId, swipeMode } = useProductView();
  const listRef = useRef<HTMLUListElement>(null);
  const [size, setSize] = useState<string | undefined>(undefined);
  const [qty, setQty] = useState(1);
  /** Cantidad elegida por estilo (para productos con estilos) */
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [added, setAdded] = useState(false);
  const [error, setError] = useState("");

  // Los estilos agotados no se muestran al cliente. Las tallas de un mismo estilo se juntan en una sola tarjeta.
  const groups = groupVariants(product.variants).filter((g) => g.inStock);
  const rows = groups.flatMap((g) => g.rows);
  const hasVariants = (product.variants ?? []).length > 0;
  // Si los estilos traen sus propias tallas, no se pide la talla general del producto
  const needsSize = !!product.sizes?.length && !groups.some((g) => g.hasSizes);
  const soldOut = product.inStock === false;
  const maxQty = product.stock && product.stock > 0 ? product.stock : MAX_PER_LINE;
  /** Talla marcada en cada estilo (nombre del estilo → id de la fila de esa talla) */
  const [sizePick, setSizePick] = useState<Record<string, string>>({});

  const pickedList = rows.filter((v) => (picked[v.id] ?? 0) > 0);
  const pickedUnits = pickedList.reduce((n, v) => n + (picked[v.id] ?? 0), 0);

  // Celular: si no se marcó ningún estilo con «Agregar», el que se ve en la galería es el que se lleva
  const viewingGroup = groups.find((g) => g.rows.some((r) => r.id === previewId));
  const implicitGroup = swipeMode && pickedUnits === 0 ? viewingGroup : undefined;
  const implicitVariant = implicitGroup
    ? implicitGroup.hasSizes
      ? implicitGroup.rows.find((r) => r.id === sizePick[implicitGroup.name] && r.inStock)
      : implicitGroup.rep
    : undefined;

  // Al deslizar la galería, la fila de tarjetas se mueve sola hasta el estilo en vista (sin mover la página)
  useEffect(() => {
    const ul = listRef.current;
    if (!ul || !viewingGroup || ul.scrollWidth <= ul.clientWidth) return;
    const li = ul.querySelector<HTMLElement>(`[data-variant="${CSS.escape(viewingGroup.rep.id)}"]`);
    if (!li) return;
    ul.scrollTo({ left: li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2, behavior: "smooth" });
  }, [viewingGroup?.rep.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function changeVariantQty(g: VariantGroup, v: ProductVariant, delta: number) {
    setError("");
    setPicked((prev) => {
      const next = Math.max(0, Math.min(v.stock || MAX_PER_LINE, (prev[v.id] ?? 0) + delta));
      return { ...prev, [v.id]: next };
    });
    if (delta > 0) setPreviewId(g.rep.id);
  }

  /** Tocar un estilo solo muestra sus fotos; no lo agrega a la compra. */
  function viewVariant(g: VariantGroup) {
    setPreviewId(g.rep.id);
  }

  /** El botón «Agregar» del estilo lo pone en la compra (1 unidad) y muestra sus fotos. */
  function addVariant(g: VariantGroup, v: ProductVariant) {
    setError("");
    setPreviewId(g.rep.id);
    setPicked((prev) => ((prev[v.id] ?? 0) > 0 ? prev : { ...prev, [v.id]: 1 }));
  }

  /** Marcar una talla de un estilo (todavía no la agrega a la compra). */
  function pickSize(g: VariantGroup, v: ProductVariant) {
    setError("");
    setPreviewId(g.rep.id);
    setSizePick((prev) => ({ ...prev, [g.name]: v.id }));
  }

  /** Contador de unidades de un estilo (+ / −). */
  function stepper(g: VariantGroup, v: ProductVariant, n: number) {
    return (
      <div className="flex items-center justify-between rounded-full border border-brand-pink/30 bg-white">
        <button
          type="button"
          aria-label={`Menos ${v.name}${v.size ? ` talla ${v.size}` : ""}`}
          onClick={() => changeVariantQty(g, v, -1)}
          className="flex h-8 w-9 items-center justify-center text-brand-pink-dark"
        >
          <Minus size={15} />
        </button>
        <span className="text-sm font-semibold">{n}</span>
        <button
          type="button"
          aria-label={`Más ${v.name}${v.size ? ` talla ${v.size}` : ""}`}
          onClick={() => changeVariantQty(g, v, 1)}
          disabled={n >= v.stock}
          className="flex h-8 w-9 items-center justify-center text-brand-pink-dark disabled:opacity-30"
        >
          <Plus size={15} />
        </button>
      </div>
    );
  }

  function handleAdd() {
    if (needsSize && !size) {
      setError("Elige una talla para continuar.");
      return;
    }
    if (hasVariants) {
      if (pickedUnits === 0) {
        if (!implicitVariant) {
          setError(implicitGroup?.hasSizes ? `Elige una talla del estilo ${implicitGroup.name}.` : "Elige al menos un estilo para continuar.");
          return;
        }
        addToCart(product.slug, 1, undefined, implicitVariant.id);
      } else {
        for (const v of pickedList) addToCart(product.slug, picked[v.id], v.size ? undefined : size, v.id);
        setPicked({});
      }
    } else {
      addToCart(product.slug, qty, size);
    }
    setError("");
    setAdded(true);
    setTimeout(() => setAdded(false), 2500);
  }

  return (
    <div className="mt-4 space-y-4 sm:mt-6 sm:space-y-5">
      {groups.length > 0 && (
        <div>
          <p className="text-sm font-semibold text-brand-ink">
            Elige tu estilo <span className="font-normal text-brand-ink/60">(puedes elegir varios)</span>
          </p>
          {/* Celular: tarjetas pequeñas que se deslizan de lado. Tablet y compu: cuadrícula. */}
          <ul ref={listRef} className="relative -mx-4 mt-2 flex snap-x items-start gap-2 overflow-x-auto overscroll-x-contain px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-2.5 sm:overflow-visible sm:px-0 sm:pb-0">
            {groups.map((g, i) => {
              const single = g.rows[0];
              const rowsPicked = g.rows.filter((r) => (picked[r.id] ?? 0) > 0);
              const selected = rowsPicked.length > 0;
              const viewing = viewingGroup?.name === g.name;
              const chosen = g.hasSizes ? g.rows.find((r) => r.id === sizePick[g.name] && r.inStock) : single;
              const chosenPicked = chosen ? (picked[chosen.id] ?? 0) > 0 : false;
              const lowStock = !g.hasSizes && single.stock <= 3;
              return (
                <li
                  key={g.name}
                  data-variant={g.rep.id}
                  className={`shrink-0 snap-start rounded-2xl border p-2.5 transition-colors sm:w-auto sm:p-3 ${g.hasSizes ? "w-[11.5rem]" : "w-[8.75rem]"} ${
                    selected
                      ? "border-brand-pink bg-brand-pink-light/60"
                      : viewing
                        ? "border-brand-pink/60 bg-white"
                        : "border-brand-pink/20 bg-white"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {/* Tocar el nombre = solo ver las fotos de este estilo */}
                    <button
                      type="button"
                      onClick={() => viewVariant(g)}
                      aria-label={`Ver fotos del estilo ${g.name}`}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left sm:gap-2.5"
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15 sm:h-3.5 sm:w-3.5"
                        style={{ backgroundColor: variantDotColor(g.name, i) }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-brand-ink sm:text-base">{g.name}</span>
                        <span className="block text-xs text-brand-ink/55">
                          {viewing ? (
                            <span className="font-semibold text-brand-pink-dark">{implicitVariant ? "Elegido" : "Viendo"}</span>
                          ) : lowStock ? (
                            `Quedan ${single.stock}`
                          ) : (
                            "Disponible"
                          )}
                        </span>
                      </span>
                    </button>

                    {selected && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-pink-dark text-white sm:h-6 sm:w-6">
                        <Check size={13} strokeWidth={3} />
                      </span>
                    )}
                    {/* Tablet y compu: «Agregar» al lado del nombre (solo estilos sin tallas) */}
                    {!g.hasSizes && !selected && (
                      <button
                        type="button"
                        onClick={() => addVariant(g, single)}
                        aria-label={`Agregar el estilo ${g.name} a la compra`}
                        className="hidden shrink-0 items-center gap-1 rounded-full border border-brand-pink/40 bg-white px-2.5 py-1 text-xs font-semibold text-brand-pink-dark hover:bg-brand-pink-light/60 sm:inline-flex"
                      >
                        <Plus size={13} /> Agregar
                      </button>
                    )}
                  </div>

                  {g.hasSizes ? (
                    <div className="mt-2 space-y-2">
                      {/* Tallas del estilo: cada una con su propio stock */}
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Tallas del estilo ${g.name}`}>
                        {g.rows.map((r) => {
                          const n = picked[r.id] ?? 0;
                          const active = chosen?.id === r.id;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              disabled={!r.inStock}
                              onClick={() => pickSize(g, r)}
                              aria-pressed={active}
                              aria-label={`Talla ${r.size}${r.inStock ? "" : ", agotada"}`}
                              className={`relative min-w-9 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                active
                                  ? "border-brand-pink-dark bg-brand-pink-dark text-white"
                                  : r.inStock
                                    ? "border-brand-pink/40 bg-white text-brand-pink-dark hover:bg-brand-pink-light/60"
                                    : "cursor-not-allowed border-brand-pink/15 bg-white text-brand-ink/30 line-through"
                              }`}
                            >
                              {r.size}
                              {n > 0 && (
                                <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-pink-dark px-1 text-[10px] font-bold text-white ring-2 ring-white">
                                  {n}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {chosen && chosen.stock <= 3 && <p className="text-xs text-brand-ink/55">Talla {chosen.size}: quedan {chosen.stock}</p>}

                      {rowsPicked.map((r) => (
                        <div key={r.id}>
                          <p className="mb-1 text-xs font-medium text-brand-ink/70">Talla {r.size}</p>
                          {stepper(g, r, picked[r.id] ?? 0)}
                        </div>
                      ))}

                      {!chosenPicked && (
                        <button
                          type="button"
                          onClick={() => (chosen ? addVariant(g, chosen) : (setPreviewId(g.rep.id), setError(`Elige una talla del estilo ${g.name}.`)))}
                          aria-label={chosen ? `Agregar ${g.name} talla ${chosen.size} a la compra` : `Elegir talla de ${g.name}`}
                          className="flex h-8 w-full items-center justify-center gap-1 rounded-full border border-brand-pink/40 bg-white text-xs font-semibold text-brand-pink-dark hover:bg-brand-pink-light/60"
                        >
                          <Plus size={13} /> {chosen ? `Agregar talla ${chosen.size}` : selected ? "Agregar otra talla" : "Agregar"}
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Celular: abajo siempre hay una sola fila (Agregar o el contador), así las tarjetas no cambian de alto */}
                      <div className="mt-2 sm:hidden">
                        {selected ? (
                          stepper(g, single, picked[single.id] ?? 0)
                        ) : (
                          <button
                            type="button"
                            onClick={() => addVariant(g, single)}
                            aria-label={`Agregar el estilo ${g.name} a la compra`}
                            className="flex h-8 w-full items-center justify-center gap-1 rounded-full border border-brand-pink/40 bg-white text-xs font-semibold text-brand-pink-dark active:bg-brand-pink-light/60"
                          >
                            <Plus size={13} /> Agregar
                          </button>
                        )}
                      </div>
                      {selected && <div className="mt-2.5 hidden sm:block">{stepper(g, single, picked[single.id] ?? 0)}</div>}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {needsSize && (
        <div>
          <p className="text-sm font-semibold text-brand-ink">Talla</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {product.sizes!.map((s) => (
              <button
                key={s}
                type="button"
                data-active={size === s}
                onClick={() => {
                  setSize(s);
                  setError("");
                }}
                className="chip min-w-12 justify-center"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {!hasVariants && (
        <div>
          <p className="text-sm font-semibold text-brand-ink">Cantidad</p>
          <div className="mt-2 inline-flex items-center rounded-full border border-brand-pink/30 bg-white">
            <button
              type="button"
              aria-label="Menos"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="w-10 h-10 flex items-center justify-center text-brand-pink-dark"
            >
              <Minus size={16} />
            </button>
            <span className="w-8 text-center font-semibold">{qty}</span>
            <button
              type="button"
              aria-label="Más"
              onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
              className="w-10 h-10 flex items-center justify-center text-brand-pink-dark"
            >
              <Plus size={16} />
            </button>
          </div>
        </div>
      )}

      {hasVariants && pickedUnits > 0 && (
        <p className="text-sm text-brand-ink/70">
          {pickedUnits} {pickedUnits === 1 ? "unidad" : "unidades"} ·{" "}
          <strong className="text-brand-pink-dark">{formatQ(pickedUnits * product.price)}</strong>
        </p>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleAdd}
          disabled={soldOut}
          className="btn-primary inline-flex items-center gap-2 px-7 py-3 font-semibold"
        >
          {added ? <Check size={18} /> : <ShoppingBag size={18} />}
          {soldOut ? "Agotado" : added ? "¡Agregado!" : implicitVariant ? `Agregar «${implicitVariant.name}${implicitVariant.size ? ` · ${implicitVariant.size}` : ""}»` : "Agregar al carrito"}
        </button>
        {added && (
          <Link href="/carrito" className="btn-outline inline-flex items-center px-7 py-3 font-semibold">
            Ver carrito
          </Link>
        )}
      </div>
    </div>
  );
}
