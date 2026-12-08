import type { SupabaseClient } from "@supabase/supabase-js"
import type { TinColor } from "@/lib/tin"

export type Category = {
  id: string
  store_id: string
  name: string
  position: number
  active: boolean
  created_at: string
  updated_at: string
}

export type Product = {
  id: string
  store_id: string
  category_id: string | null
  name: string
  description: string | null
  price_cents: number
  promo_price_cents: number | null
  image_url: string | null
  featured: boolean
  active: boolean
  stock_control_enabled: boolean
  stock_quantity: number | null
  /** Set → the product is a tin of this many flavors (see lib/tin.ts).
   * Optional: undefined until the cookie_tins migration runs. */
  tin_flavor_count?: number | null
  /** Can be picked as a flavor inside a tin. */
  available_in_tin?: boolean
  position: number
  created_at: string
  updated_at: string
}

export type ProductWithTins = Product & { tin_colors: TinColor[] }

export function getCategories(supabase: SupabaseClient, storeId: string) {
  return supabase
    .from("categories")
    .select("*")
    .eq("store_id", storeId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .returns<Category[]>()
}

export function createCategory(
  supabase: SupabaseClient,
  storeId: string,
  name: string,
) {
  return supabase
    .from("categories")
    .insert({ store_id: storeId, name })
    .select()
    .single<Category>()
}

export function updateCategory(
  supabase: SupabaseClient,
  categoryId: string,
  patch: Partial<Pick<Category, "name" | "active" | "position">>,
) {
  return supabase.from("categories").update(patch).eq("id", categoryId)
}

export function getProducts(supabase: SupabaseClient, storeId: string) {
  return supabase
    .from("products")
    .select("*")
    .eq("store_id", storeId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .returns<Product[]>()
}

export function getTinColors(supabase: SupabaseClient, storeId: string) {
  return supabase
    .from("product_tin_colors")
    .select("*")
    .eq("store_id", storeId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .returns<TinColor[]>()
}

/** Products with their tin colors attached (RLS limits the storefront to
 * active colors). A missing tin table (migration not run yet) just means
 * no colors, so the menu keeps working. */
export async function getProductsWithTins(
  supabase: SupabaseClient,
  storeId: string,
) {
  const [products, { data: colors }] = await Promise.all([
    getProducts(supabase, storeId),
    getTinColors(supabase, storeId),
  ])
  const byProduct = new Map<string, TinColor[]>()
  for (const color of colors ?? []) {
    const list = byProduct.get(color.product_id) ?? []
    list.push(color)
    byProduct.set(color.product_id, list)
  }
  return {
    data: products.data?.map((product): ProductWithTins => ({
      ...product,
      tin_colors: byProduct.get(product.id) ?? [],
    })),
    error: products.error,
  }
}

export function getProductById(supabase: SupabaseClient, productId: string) {
  return supabase
    .from("products")
    .select("*")
    .eq("id", productId)
    .single<Product>()
}

export function createProduct(
  supabase: SupabaseClient,
  storeId: string,
  patch: Omit<Product, "id" | "store_id" | "created_at" | "updated_at">,
) {
  return supabase
    .from("products")
    .insert({ store_id: storeId, ...patch })
    .select()
    .single<Product>()
}

export function updateProduct(
  supabase: SupabaseClient,
  productId: string,
  patch: Partial<
    Pick<
      Product,
      | "name"
      | "description"
      | "category_id"
      | "price_cents"
      | "promo_price_cents"
      | "image_url"
      | "featured"
      | "active"
      | "stock_control_enabled"
      | "stock_quantity"
      | "tin_flavor_count"
      | "available_in_tin"
    >
  >,
) {
  return supabase
    .from("products")
    .update(patch)
    .eq("id", productId)
    .select()
    .single<Product>()
}

export function deleteProduct(supabase: SupabaseClient, productId: string) {
  return supabase.from("products").delete().eq("id", productId)
}
