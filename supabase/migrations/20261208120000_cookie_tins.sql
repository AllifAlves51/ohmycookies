-- Cookies baked in a tin ("lata"): a product sold as a tin of N flavors.
--
-- * products.tin_flavor_count: set → the product is a tin; the customer
--   picks a tin color and exactly that many cookie flavors (repeats allowed).
-- * products.available_in_tin: which menu cookies can go inside a tin.
-- * product_tin_colors: the colors offered for each tin product, each with
--   its own stock (null = not controlled). Stock is per color *and* size
--   because every tin size is its own product.
-- * order_items.tin_*: the chosen color and flavors, stamped by a trigger
--   (names are snapshots, like product_name), and the color's stock moves
--   with the same rules as product stock.
--
-- Additive: the current app keeps working before and after this runs.

-- 1) Columns -------------------------------------------------------------------

alter table products
  add column if not exists tin_flavor_count integer
    check (tin_flavor_count is null or tin_flavor_count between 1 and 12),
  add column if not exists available_in_tin boolean not null default false;

create table if not exists product_tin_colors (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores (id) on delete cascade,
  product_id uuid not null references products (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  hex text not null default '#d4d4d8' check (hex ~ '^#[0-9a-fA-F]{6}$'),
  active boolean not null default true,
  stock_quantity integer check (stock_quantity is null or stock_quantity >= 0),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_product_tin_colors_product_id
  on product_tin_colors (product_id);
create index if not exists idx_product_tin_colors_store_id
  on product_tin_colors (store_id);

drop trigger if exists trg_product_tin_colors_updated_at on product_tin_colors;
create trigger trg_product_tin_colors_updated_at
  before update on product_tin_colors
  for each row execute function set_updated_at();

alter table order_items
  add column if not exists tin_color_id uuid
    references product_tin_colors (id) on delete set null,
  add column if not exists tin_color_name text,
  add column if not exists tin_flavors jsonb;

-- 2) RLS -------------------------------------------------------------------------

alter table product_tin_colors enable row level security;

drop policy if exists "Owners manage their own tin colors" on product_tin_colors;
create policy "Owners manage their own tin colors"
  on product_tin_colors for all
  to authenticated
  using (is_store_owner(store_id))
  with check (
    is_store_owner(store_id)
    and exists (
      select 1 from products p
      where p.id = product_id and p.store_id = product_tin_colors.store_id
    )
  );

drop policy if exists "Public can read active tin colors" on product_tin_colors;
create policy "Public can read active tin colors"
  on product_tin_colors for select
  to public
  using (active = true);

-- 3) Stamp the tin choice on order items ----------------------------------------
-- Runs after trg_stamp_order_item_snapshot (alphabetical). Input from the
-- app: tin_color_id + tin_flavors = [{ "product_id": uuid, "quantity": int }].
-- Stored: tin_color_name and tin_flavors = [{ product_id, name, quantity }].

create or replace function stamp_order_item_tin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_store_id uuid;
  v_color product_tin_colors%rowtype;
  v_flavor jsonb;
  v_flavor_product products%rowtype;
  v_qty integer;
  v_total integer := 0;
  v_result jsonb := '[]'::jsonb;
begin
  select tin_flavor_count, store_id into v_count, v_store_id
  from products
  where id = new.product_id;

  if v_count is null then
    new.tin_color_id := null;
    new.tin_color_name := null;
    new.tin_flavors := null;
    return new;
  end if;

  select * into v_color
  from product_tin_colors
  where id = new.tin_color_id
    and product_id = new.product_id
    and active = true;

  if not found then
    raise exception 'Escolha uma cor de lata disponível';
  end if;

  new.tin_color_name := v_color.name;

  if new.tin_flavors is null or jsonb_typeof(new.tin_flavors) <> 'array' then
    raise exception 'Escolha os sabores da lata';
  end if;

  for v_flavor in select * from jsonb_array_elements(new.tin_flavors) loop
    v_qty := coalesce((v_flavor->>'quantity')::integer, 0);
    if v_qty <= 0 then
      raise exception 'Quantidade de sabor inválida';
    end if;

    select * into v_flavor_product
    from products
    where id = (v_flavor->>'product_id')::uuid
      and store_id = v_store_id
      and active = true
      and available_in_tin = true;

    if not found then
      raise exception 'Um dos sabores da lata não está mais disponível';
    end if;

    v_total := v_total + v_qty;
    v_result := v_result || jsonb_build_object(
      'product_id', v_flavor_product.id,
      'name', v_flavor_product.name,
      'quantity', v_qty
    );
  end loop;

  if v_total <> v_count then
    raise exception 'A lata precisa de exatamente % sabor(es)', v_count;
  end if;

  new.tin_flavors := v_result;
  return new;
end;
$$;

drop trigger if exists trg_stamp_order_item_tin on order_items;
create trigger trg_stamp_order_item_tin
  before insert on order_items
  for each row execute function stamp_order_item_tin();

-- 4) Tin color stock ---------------------------------------------------------------

create or replace function take_tin_color_stock(p_color_id uuid, p_quantity integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_color product_tin_colors%rowtype;
  v_product_name text;
begin
  select * into v_color from product_tin_colors where id = p_color_id for update;
  if not found or v_color.stock_quantity is null then
    return;
  end if;

  if v_color.stock_quantity < p_quantity then
    select name into v_product_name from products where id = v_color.product_id;
    raise exception 'Estoque insuficiente para % (%): restam % unidade(s)',
      v_product_name, v_color.name, v_color.stock_quantity
      using errcode = 'P0001', hint = 'stock';
  end if;

  update product_tin_colors
  set stock_quantity = stock_quantity - p_quantity
  where id = p_color_id;
end;
$$;

create or replace function give_back_tin_color_stock(p_color_id uuid, p_quantity integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update product_tin_colors
  set stock_quantity = stock_quantity + p_quantity
  where id = p_color_id and stock_quantity is not null;
end;
$$;

-- Same function as 20260927120000, plus the tin color.
create or replace function sync_stock_on_order_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status order_status;
begin
  select status into v_status
  from orders
  where id = coalesce(new.order_id, old.order_id);

  if not found or v_status = 'cancelled' then
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform take_product_stock(new.product_id, new.quantity);
    if new.tin_color_id is not null then
      perform take_tin_color_stock(new.tin_color_id, new.quantity);
    end if;
  elsif tg_op = 'UPDATE' then
    if new.quantity > old.quantity then
      perform take_product_stock(new.product_id, new.quantity - old.quantity);
      if new.tin_color_id is not null then
        perform take_tin_color_stock(new.tin_color_id, new.quantity - old.quantity);
      end if;
    elsif new.quantity < old.quantity then
      perform give_back_product_stock(new.product_id, old.quantity - new.quantity);
      if new.tin_color_id is not null then
        perform give_back_tin_color_stock(new.tin_color_id, old.quantity - new.quantity);
      end if;
    end if;
  elsif tg_op = 'DELETE' then
    perform give_back_product_stock(old.product_id, old.quantity);
    if old.tin_color_id is not null then
      perform give_back_tin_color_stock(old.tin_color_id, old.quantity);
    end if;
  end if;

  return null;
end;
$$;

-- Same function as 20260927120000, plus the tin color.
create or replace function sync_stock_on_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'cancelled' then
      for v_item in
        select product_id, quantity, tin_color_id from order_items where order_id = old.id
      loop
        perform give_back_product_stock(v_item.product_id, v_item.quantity);
        if v_item.tin_color_id is not null then
          perform give_back_tin_color_stock(v_item.tin_color_id, v_item.quantity);
        end if;
      end loop;
    end if;
    return old;
  end if;

  if new.status = old.status then
    return new;
  end if;

  if new.status = 'cancelled' then
    for v_item in
      select product_id, quantity, tin_color_id from order_items where order_id = new.id
    loop
      perform give_back_product_stock(v_item.product_id, v_item.quantity);
      if v_item.tin_color_id is not null then
        perform give_back_tin_color_stock(v_item.tin_color_id, v_item.quantity);
      end if;
    end loop;
  elsif old.status = 'cancelled' then
    for v_item in
      select product_id, quantity, tin_color_id from order_items where order_id = new.id
    loop
      update products
      set stock_quantity = greatest(coalesce(stock_quantity, 0) - v_item.quantity, 0)
      where id = v_item.product_id and stock_control_enabled;

      update product_tin_colors
      set stock_quantity = greatest(stock_quantity - v_item.quantity, 0)
      where id = v_item.tin_color_id and stock_quantity is not null;
    end loop;
  end if;

  return new;
end;
$$;

-- 5) Owner edits: new items may be tins ------------------------------------------------
-- p_items: [{ "id": uuid|null, "product_id": uuid, "quantity": int,
--             "tin_color_id": uuid|null, "tin_flavors": [...]|null }]

create or replace function admin_update_order(
  p_order_id uuid,
  p_items jsonb,
  p_payment payment_method,
  p_address jsonb
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_order orders%rowtype;
  v_item jsonb;
  v_keep uuid[] := '{}';
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found or not is_store_owner(v_order.store_id) then
    raise exception 'Pedido não encontrado';
  end if;

  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'O pedido precisa ter ao menos um item';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if (v_item->>'id') is not null then
      v_keep := v_keep || (v_item->>'id')::uuid;
    end if;
  end loop;

  delete from order_items
  where order_id = p_order_id and not (id = any (v_keep));

  for v_item in select * from jsonb_array_elements(p_items) loop
    if (v_item->>'quantity')::int <= 0 then
      raise exception 'Quantidade inválida';
    end if;

    if (v_item->>'id') is not null then
      update order_items
      set quantity = (v_item->>'quantity')::int
      where id = (v_item->>'id')::uuid
        and order_id = p_order_id
        and quantity <> (v_item->>'quantity')::int;
    else
      insert into order_items (order_id, product_id, quantity, tin_color_id, tin_flavors)
      values (
        p_order_id,
        (v_item->>'product_id')::uuid,
        (v_item->>'quantity')::int,
        nullif(v_item->>'tin_color_id', '')::uuid,
        case when jsonb_typeof(v_item->'tin_flavors') = 'array' then v_item->'tin_flavors' end
      );
    end if;
  end loop;

  update orders
  set payment_preference = p_payment,
      delivery_address = case
        when fulfillment_type = 'delivery' and p_address is not null then p_address
        else delivery_address
      end,
      discount_cents = least(discount_cents, subtotal_cents + delivery_fee_cents),
      total_cents = subtotal_cents + delivery_fee_cents
        - least(discount_cents, subtotal_cents + delivery_fee_cents)
  where id = p_order_id;

  update payments
  set method = p_payment
  where order_id = p_order_id and status = 'pending';
end;
$$;

-- 6) Public tracking page shows the tin choice -----------------------------------------
-- Return type changes, so the function is recreated.

drop function if exists get_order_tracking_items(uuid);
create function get_order_tracking_items(p_order_id uuid)
returns table (
  product_name text,
  quantity integer,
  unit_price_cents integer,
  subtotal_cents integer,
  tin_color_name text,
  tin_flavors jsonb
)
language sql
security definer
stable
set search_path = public
as $$
  select product_name, quantity, unit_price_cents, subtotal_cents,
         tin_color_name, tin_flavors
  from order_items
  where order_id = p_order_id
  order by created_at;
$$;
