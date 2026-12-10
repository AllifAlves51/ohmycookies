import type { SupabaseClient } from "@supabase/supabase-js"

type RequestedItem = {
  productId: string
  quantity: number
  tinColorId?: string
  tinFlavors?: { productId: string; quantity: number }[]
}

export type ItemsCheck =
  { ok: true } | { ok: false; error: string; unavailableProductIds: string[] }

/** Validates an order's items *before* the order row is created, so a
 * deleted/deactivated product or missing stock can't leave an empty order
 * behind. The database triggers still have the final say (races). */
export async function checkOrderItems(
  supabase: SupabaseClient,
  storeId: string,
  items: RequestedItem[],
): Promise<ItemsCheck> {
  const wanted = new Map<string, number>()
  for (const item of items) {
    wanted.set(
      item.productId,
      (wanted.get(item.productId) ?? 0) + item.quantity,
    )
  }

  const flavorIds = new Set(
    items.flatMap((item) => (item.tinFlavors ?? []).map((f) => f.productId)),
  )

  const { data: products, error } = await supabase
    .from("products")
    .select("*")
    .eq("store_id", storeId)
    .in("id", [...new Set([...wanted.keys(), ...flavorIds])])
    .returns<
      {
        id: string
        name: string
        active: boolean
        stock_control_enabled: boolean
        stock_quantity: number | null
        tin_flavor_count?: number | null
        available_in_tin?: boolean
      }[]
    >()

  if (error) {
    return {
      ok: false,
      error: "Não foi possível conferir os itens. Tente novamente.",
      unavailableProductIds: [],
    }
  }

  const byId = new Map((products ?? []).map((p) => [p.id, p]))
  const unavailable = [...wanted.keys()].filter((id) => !byId.get(id)?.active)
  if (unavailable.length > 0) {
    return {
      ok: false,
      error:
        unavailable.length === 1
          ? "Um item do carrinho não está mais disponível e foi removido. Confira o carrinho e finalize de novo."
          : "Alguns itens do carrinho não estão mais disponíveis e foram removidos. Confira o carrinho e finalize de novo.",
      unavailableProductIds: unavailable,
    }
  }

  const tinCheck = await checkTins(supabase, items, byId)
  if (tinCheck) return tinCheck

  // Cookie stock: loose cookies plus the flavors inside tins, which come
  // from the same stock.
  const inTins = new Map<string, number>()
  for (const item of items) {
    if ((byId.get(item.productId)?.tin_flavor_count ?? 0) <= 0) continue
    for (const flavor of item.tinFlavors ?? []) {
      inTins.set(
        flavor.productId,
        (inTins.get(flavor.productId) ?? 0) + flavor.quantity * item.quantity,
      )
    }
  }

  for (const id of new Set([...wanted.keys(), ...inTins.keys()])) {
    const product = byId.get(id)!
    if (!product.stock_control_enabled) continue
    const loose = wanted.get(id) ?? 0
    const tinned = inTins.get(id) ?? 0
    const left = product.stock_quantity ?? 0
    if (left >= loose + tinned) continue
    if (tinned === 0) {
      return {
        ok: false,
        error:
          left === 0
            ? `${product.name} esgotou. Remova do carrinho para continuar.`
            : `Só temos ${left} unidade(s) de ${product.name}. Ajuste a quantidade para continuar.`,
        unavailableProductIds: left === 0 ? [id] : [],
      }
    }
    return {
      ok: false,
      error:
        left === 0
          ? `O sabor ${product.name} esgotou. Remova a lata com esse sabor e monte de novo.`
          : `Só temos ${left} cookie(s) de ${product.name} e o carrinho precisa de ${loose + tinned}, contando os das latas. Ajuste o carrinho para continuar.`,
      unavailableProductIds: [],
    }
  }

  return { ok: true }
}

/** Tin lines: an active color of that tin with stock, and exactly the
 * tin's number of flavors among the cookies allowed in tins. */
async function checkTins(
  supabase: SupabaseClient,
  items: RequestedItem[],
  byId: Map<
    string,
    {
      id: string
      name: string
      active: boolean
      tin_flavor_count?: number | null
      available_in_tin?: boolean
    }
  >,
): Promise<ItemsCheck | null> {
  const tinItems = items.filter(
    (item) => (byId.get(item.productId)?.tin_flavor_count ?? 0) > 0,
  )
  if (tinItems.length === 0) return null

  const colorIds = [
    ...new Set(tinItems.flatMap((i) => (i.tinColorId ? [i.tinColorId] : []))),
  ]
  const { data: colors, error } = colorIds.length
    ? await supabase
        .from("product_tin_colors")
        .select("id, product_id, name, active, stock_quantity")
        .in("id", colorIds)
    : { data: [], error: null }
  if (error) {
    return {
      ok: false,
      error: "Não foi possível conferir as latas. Tente novamente.",
      unavailableProductIds: [],
    }
  }
  const colorById = new Map((colors ?? []).map((c) => [c.id as string, c]))
  const wantedByColor = new Map<string, number>()

  for (const item of tinItems) {
    const product = byId.get(item.productId)!
    const color = item.tinColorId ? colorById.get(item.tinColorId) : undefined
    if (!color || color.product_id !== product.id || !color.active) {
      return {
        ok: false,
        error: `A cor escolhida para ${product.name} não está mais disponível. Remova a lata e monte de novo.`,
        unavailableProductIds: [product.id],
      }
    }
    wantedByColor.set(
      color.id,
      (wantedByColor.get(color.id) ?? 0) + item.quantity,
    )

    const flavors = item.tinFlavors ?? []
    const total = flavors.reduce((sum, f) => sum + f.quantity, 0)
    const flavorsOk = flavors.every((f) => {
      const flavor = byId.get(f.productId)
      return flavor?.active && flavor.available_in_tin
    })
    if (!flavorsOk || total !== product.tin_flavor_count) {
      return {
        ok: false,
        error: flavorsOk
          ? `Escolha ${product.tin_flavor_count} sabores para ${product.name}.`
          : `Um dos sabores de ${product.name} não está mais disponível. Remova a lata e monte de novo.`,
        unavailableProductIds: flavorsOk ? [] : [product.id],
      }
    }
  }

  for (const [colorId, quantity] of wantedByColor) {
    const color = colorById.get(colorId)!
    if (color.stock_quantity === null) continue
    const left = color.stock_quantity as number
    if (left < quantity) {
      const product = byId.get(color.product_id)
      return {
        ok: false,
        error:
          left === 0
            ? `A lata ${color.name} de ${product?.name ?? ""} esgotou. Remova do carrinho para continuar.`
            : `Só temos ${left} lata(s) ${color.name} de ${product?.name ?? ""}. Ajuste a quantidade para continuar.`,
        unavailableProductIds: left === 0 && product ? [product.id] : [],
      }
    }
  }

  return null
}

/** tin_* columns for an order_items insert (empty for regular items, so
 * the insert works even before the tins migration runs). */
export function tinInsertFields(item: RequestedItem) {
  if (!item.tinColorId) return {}
  return {
    tin_color_id: item.tinColorId,
    tin_flavors: (item.tinFlavors ?? []).map((f) => ({
      product_id: f.productId,
      quantity: f.quantity,
    })),
  }
}

/** Friendly text for an order_items insert rejected by the database. */
export function itemsInsertErrorMessage(message: string | undefined) {
  if (message?.startsWith("Estoque insuficiente")) {
    return `${message}. Ajuste o carrinho e tente de novo.`
  }
  // Raised by stamp_order_item_tin.
  if (
    message &&
    /^(Escolha uma cor|Escolha os sabores|A lata precisa|Um dos sabores|Quantidade de sabor)/.test(
      message,
    )
  ) {
    return `${message}. Remova a lata do carrinho e monte de novo.`
  }
  return "Um dos itens não está mais disponível. Atualize a página e tente novamente."
}
