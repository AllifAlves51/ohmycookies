-- Tin flavors draw from the cookie stock.
--
-- A tin of 2x Nutella + 1x Clássico takes 2 Nutella and 1 Clássico from
-- the products' stock (times the number of tins), with the same rules as
-- loose cookies: refused when short, given back on cancel/delete, taken
-- again on reopen.
--
-- order_items.tin_flavor_stock_taken marks the items that follow this
-- rule. Tin items ordered before this migration never took flavor stock,
-- so they stay false and are never given back (that would inflate stock).

alter table order_items
  add column if not exists tin_flavor_stock_taken boolean not null default false;

-- 1) Stamp: new tin items take flavor stock ---------------------------------------

create or replace function stamp_order_item_tin_flavor_stock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.tin_flavor_stock_taken := new.tin_color_id is not null
    and jsonb_typeof(new.tin_flavors) = 'array';
  return new;
end;
$$;

-- Runs after trg_stamp_order_item_tin (triggers fire in name order), so
-- tin_color_id/tin_flavors are already validated and stamped.
drop trigger if exists trg_stamp_order_item_tin_stock on order_items;
create trigger trg_stamp_order_item_tin_stock
  before insert on order_items
  for each row execute function stamp_order_item_tin_flavor_stock();

-- 2) Helpers ------------------------------------------------------------------------

create or replace function take_tin_flavor_stock(p_flavors jsonb, p_tins integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_flavor jsonb;
begin
  if p_tins <= 0 or jsonb_typeof(p_flavors) <> 'array' then
    return;
  end if;
  -- Fixed order so two orders sharing flavors lock rows the same way.
  for v_flavor in
    select value from jsonb_array_elements(p_flavors)
    where value->>'product_id' is not null
    order by value->>'product_id'
  loop
    perform take_product_stock(
      (v_flavor->>'product_id')::uuid,
      (v_flavor->>'quantity')::integer * p_tins
    );
  end loop;
end;
$$;

create or replace function give_back_tin_flavor_stock(p_flavors jsonb, p_tins integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_flavor jsonb;
begin
  if p_tins <= 0 or jsonb_typeof(p_flavors) <> 'array' then
    return;
  end if;
  for v_flavor in
    select value from jsonb_array_elements(p_flavors)
    where value->>'product_id' is not null
  loop
    perform give_back_product_stock(
      (v_flavor->>'product_id')::uuid,
      (v_flavor->>'quantity')::integer * p_tins
    );
  end loop;
end;
$$;

-- 3) Stock sync: same as 20261208120000, plus the flavors -----------------------------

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
    if new.tin_flavor_stock_taken then
      perform take_tin_flavor_stock(new.tin_flavors, new.quantity);
    end if;
  elsif tg_op = 'UPDATE' then
    if new.quantity > old.quantity then
      perform take_product_stock(new.product_id, new.quantity - old.quantity);
      if new.tin_color_id is not null then
        perform take_tin_color_stock(new.tin_color_id, new.quantity - old.quantity);
      end if;
      if new.tin_flavor_stock_taken then
        perform take_tin_flavor_stock(new.tin_flavors, new.quantity - old.quantity);
      end if;
    elsif new.quantity < old.quantity then
      perform give_back_product_stock(new.product_id, old.quantity - new.quantity);
      if new.tin_color_id is not null then
        perform give_back_tin_color_stock(new.tin_color_id, old.quantity - new.quantity);
      end if;
      if new.tin_flavor_stock_taken then
        perform give_back_tin_flavor_stock(new.tin_flavors, old.quantity - new.quantity);
      end if;
    end if;
  elsif tg_op = 'DELETE' then
    perform give_back_product_stock(old.product_id, old.quantity);
    if old.tin_color_id is not null then
      perform give_back_tin_color_stock(old.tin_color_id, old.quantity);
    end if;
    if old.tin_flavor_stock_taken then
      perform give_back_tin_flavor_stock(old.tin_flavors, old.quantity);
    end if;
  end if;

  return null;
end;
$$;

create or replace function sync_stock_on_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_flavor jsonb;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'cancelled' then
      for v_item in
        select product_id, quantity, tin_color_id, tin_flavors, tin_flavor_stock_taken
        from order_items where order_id = old.id
      loop
        perform give_back_product_stock(v_item.product_id, v_item.quantity);
        if v_item.tin_color_id is not null then
          perform give_back_tin_color_stock(v_item.tin_color_id, v_item.quantity);
        end if;
        if v_item.tin_flavor_stock_taken then
          perform give_back_tin_flavor_stock(v_item.tin_flavors, v_item.quantity);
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
      select product_id, quantity, tin_color_id, tin_flavors, tin_flavor_stock_taken
      from order_items where order_id = new.id
    loop
      perform give_back_product_stock(v_item.product_id, v_item.quantity);
      if v_item.tin_color_id is not null then
        perform give_back_tin_color_stock(v_item.tin_color_id, v_item.quantity);
      end if;
      if v_item.tin_flavor_stock_taken then
        perform give_back_tin_flavor_stock(v_item.tin_flavors, v_item.quantity);
      end if;
    end loop;
  elsif old.status = 'cancelled' then
    for v_item in
      select product_id, quantity, tin_color_id, tin_flavors, tin_flavor_stock_taken
      from order_items where order_id = new.id
    loop
      update products
      set stock_quantity = greatest(coalesce(stock_quantity, 0) - v_item.quantity, 0)
      where id = v_item.product_id and stock_control_enabled;

      update product_tin_colors
      set stock_quantity = greatest(stock_quantity - v_item.quantity, 0)
      where id = v_item.tin_color_id and stock_quantity is not null;

      if v_item.tin_flavor_stock_taken then
        for v_flavor in
          select value from jsonb_array_elements(v_item.tin_flavors)
          where value->>'product_id' is not null
        loop
          update products
          set stock_quantity = greatest(
            coalesce(stock_quantity, 0)
              - (v_flavor->>'quantity')::integer * v_item.quantity,
            0
          )
          where id = (v_flavor->>'product_id')::uuid and stock_control_enabled;
        end loop;
      end if;
    end loop;
  end if;

  return new;
end;
$$;
