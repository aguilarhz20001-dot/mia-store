-- ============================================================================
--  MIA STORE · Tallas dentro de cada estilo (con stock separado por talla)
--  Pégalo en Supabase → SQL Editor → New query → Run (una sola vez).
--  Se puede correr de nuevo sin problema. Requiere haber corrido antes variantes-y-pedidos.sql.
--
--  Cómo funciona: una talla de un estilo es una fila más de product_variants con el mismo
--  nombre y fotos que su estilo. Ej.: «Negro · S», «Negro · M», «Negro · L». Así compras, ventas,
--  pedidos, pasar unidades y ajustes de stock ya funcionan por talla sin cambiar nada más.
-- ============================================================================

alter table public.product_variants add column if not exists size text;

-- Antes el nombre del estilo era único por producto; ahora lo es la pareja nombre + talla.
alter table public.product_variants drop constraint if exists product_variants_product_id_name_key;
create unique index if not exists product_variants_name_size_idx
  on public.product_variants (product_id, name, coalesce(size, ''));

-- Cuando el estilo trae talla, el pedido guarda esa talla (así «Marcar vendido» la deja en la venta).
create or replace function public.create_order(
  p_name     text,
  p_phone    text,
  p_delivery text,
  p_fee      numeric,
  p_address  text,
  p_notes    text,
  p_items    jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order   public.orders;
  it        jsonb;
  prod      public.products;
  vr        public.product_variants;
  v_qty     integer;
  v_variant uuid;
  v_subtotal numeric := 0;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' or coalesce(trim(p_address), '') = '' then
    raise exception 'Faltan datos del pedido.';
  end if;
  if length(p_name) > 120 or length(p_phone) > 40 or length(p_address) > 500 or length(coalesce(p_notes, '')) > 500 then
    raise exception 'Algún dato del pedido es demasiado largo.';
  end if;
  if p_delivery not in ('chimaltenango', 'nacional') then
    raise exception 'Forma de entrega no válida.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 40 then
    raise exception 'El pedido no tiene productos.';
  end if;

  insert into public.orders (customer_name, customer_phone, delivery, delivery_fee, address, notes)
  values (trim(p_name), trim(p_phone), p_delivery, greatest(0, least(coalesce(p_fee, 0), 500)), trim(p_address), nullif(trim(coalesce(p_notes, '')), ''))
  returning * into v_order;

  for it in select value from jsonb_array_elements(p_items) loop
    v_qty := (it ->> 'qty')::integer;
    v_variant := nullif(it ->> 'variant_id', '')::uuid;
    if v_qty is null or v_qty < 1 or v_qty > 99 then
      raise exception 'Cantidad no válida.';
    end if;

    select * into prod from public.products where slug = (it ->> 'slug') and active = true;
    if not found then
      raise exception 'Un producto de tu carrito ya no está disponible.';
    end if;

    vr := null;
    if v_variant is not null then
      select * into vr from public.product_variants where id = v_variant and product_id = prod.id and active = true;
      if not found then
        raise exception 'Un estilo de tu carrito ya no está disponible.';
      end if;
    elsif exists (select 1 from public.product_variants where product_id = prod.id and active = true) then
      raise exception 'Elige el estilo de %.', prod.name;
    end if;

    insert into public.order_items (order_id, product_id, variant_id, product_name, variant_name, size, qty, unit_price)
    values (v_order.id, prod.id, vr.id, prod.name, vr.name, coalesce(vr.size, nullif(it ->> 'size', '')), v_qty, prod.price);

    v_subtotal := v_subtotal + v_qty * prod.price;
  end loop;

  update public.orders
     set subtotal = v_subtotal, total = v_subtotal + v_order.delivery_fee
   where id = v_order.id;

  return jsonb_build_object('id', v_order.id, 'number', v_order.number);
end $$;

revoke execute on function public.create_order(text, text, text, numeric, text, text, jsonb) from public;
grant execute on function public.create_order(text, text, text, numeric, text, text, jsonb) to anon, authenticated;
