/** Cookie tins ("latas"): a product with tin_flavor_count set is sold as a
 * tin; the customer picks one of its colors and that many cookie flavors
 * (repeats allowed) among the products marked available_in_tin. */

export type TinColor = {
  id: string
  store_id: string
  product_id: string
  name: string
  hex: string
  active: boolean
  /** null = stock not controlled for this color. */
  stock_quantity: number | null
  position: number
}

/** What the customer picked for one tin line. */
export type TinChoice = {
  colorId: string
  colorName: string
  flavors: { productId: string; name: string; quantity: number }[]
}

/** As stamped on order_items.tin_flavors by the database. */
export type StampedTinFlavor = {
  product_id: string | null
  name: string
  quantity: number
}

type TinLike = { tin_flavor_count?: number | null }

export function isTinProduct(product: TinLike) {
  return (product.tin_flavor_count ?? 0) > 0
}

/** A color the customer can still pick. */
export function isTinColorAvailable(color: TinColor) {
  return (
    color.active && (color.stock_quantity === null || color.stock_quantity > 0)
  )
}

/** Sold out on the menu: no stock, or a tin with no color left to pick. */
export function isProductSoldOut(product: {
  stock_control_enabled: boolean
  stock_quantity: number | null
  tin_flavor_count?: number | null
  tin_colors?: TinColor[]
}) {
  if (product.stock_control_enabled && (product.stock_quantity ?? 0) <= 0) {
    return true
  }
  if (isTinProduct(product)) {
    return !(product.tin_colors ?? []).some(isTinColorAvailable)
  }
  return false
}

/** "2x Nutella, 1x Clássico" */
export function formatTinFlavors(
  flavors: { name: string; quantity: number }[] | null | undefined,
) {
  return (flavors ?? [])
    .map((f) => (f.quantity > 1 ? `${f.quantity}x ${f.name}` : f.name))
    .join(", ")
}

/** "Lata Rosa · 2x Nutella, 1x Clássico" — empty for non-tin items. */
export function describeTin(
  colorName: string | null | undefined,
  flavors: { name: string; quantity: number }[] | null | undefined,
) {
  if (!colorName && !flavors?.length) return ""
  const parts = []
  if (colorName) parts.push(`Lata ${colorName}`)
  const list = formatTinFlavors(flavors)
  if (list) parts.push(list)
  return parts.join(" · ")
}

/** Cart line identity: tins with a different color or flavors are
 * separate lines of the same product. */
export function tinLineKey(productId: string, tin?: TinChoice | null) {
  if (!tin) return productId
  const flavors = [...tin.flavors]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((f) => `${f.productId}:${f.quantity}`)
    .join(",")
  return `${productId}|${tin.colorId}|${flavors}`
}

/** A cookie that can go inside a tin, with the loose-cookie stock it
 * draws from (null = stock not controlled). */
export type TinFlavorStockOption = {
  productId: string
  name: string
  imageUrl: string | null
  stock: number | null
}

/** The cookies offered as tin flavors: active, allowed in tins, not tins
 * themselves. Sold-out ones stay listed so the picker can show them as
 * "esgotado". */
export function tinFlavorOptions(
  products: {
    id: string
    name: string
    image_url: string | null
    active: boolean
    stock_control_enabled: boolean
    stock_quantity: number | null
    tin_flavor_count?: number | null
    available_in_tin?: boolean
  }[],
): TinFlavorStockOption[] {
  return products
    .filter((p) => p.active && p.available_in_tin && !isTinProduct(p))
    .map((p) => ({
      productId: p.id,
      name: p.name,
      imageUrl: p.image_url,
      stock: p.stock_control_enabled ? (p.stock_quantity ?? 0) : null,
    }))
}

/** How many tins with these flavors the cookie stock covers (null = no
 * limit). Each tin takes its flavors' quantities from the cookie stock. */
export function maxTinsForFlavors(
  chosen: { productId: string; quantity: number }[],
  options: { productId: string; stock?: number | null }[],
): number | null {
  let max: number | null = null
  for (const flavor of chosen) {
    if (flavor.quantity <= 0) continue
    const stock = options.find((o) => o.productId === flavor.productId)?.stock
    if (stock === null || stock === undefined) continue
    const tins = Math.floor(stock / flavor.quantity)
    max = max === null ? tins : Math.min(max, tins)
  }
  return max
}

/** Shape sent to the database for a new tin order item. */
export function tinItemPayload(tin: TinChoice | null | undefined) {
  if (!tin) return {}
  return {
    tin_color_id: tin.colorId,
    tin_flavors: tin.flavors.map((f) => ({
      product_id: f.productId,
      quantity: f.quantity,
    })),
  }
}
