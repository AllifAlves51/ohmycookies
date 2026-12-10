-- The stock helpers are SECURITY DEFINER functions in the public schema,
-- and Postgres grants EXECUTE on new functions to PUBLIC by default, so
-- anyone holding the public anon key could call them over the REST API
-- (/rest/v1/rpc/...) and raise or drain any product's or tin color's stock.
--
-- Only the stock-sync triggers should call them. Those trigger functions are
-- SECURITY DEFINER too and run as the function owner, who keeps EXECUTE, so
-- revoking it from the API roles changes nothing for orders.

revoke execute on function take_product_stock(uuid, integer) from public, anon, authenticated;
revoke execute on function give_back_product_stock(uuid, integer) from public, anon, authenticated;
revoke execute on function take_tin_color_stock(uuid, integer) from public, anon, authenticated;
revoke execute on function give_back_tin_color_stock(uuid, integer) from public, anon, authenticated;
revoke execute on function take_tin_flavor_stock(jsonb, integer) from public, anon, authenticated;
revoke execute on function give_back_tin_flavor_stock(jsonb, integer) from public, anon, authenticated;
