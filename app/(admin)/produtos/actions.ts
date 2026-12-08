"use server"

import { revalidatePath } from "next/cache"
import type { SupabaseClient } from "@supabase/supabase-js"
import {
  IMAGE_TYPE_ERROR,
  IMMUTABLE_CACHE_CONTROL,
  imageExtension,
  isAllowedImage,
} from "@/lib/utils/image-upload"
import { createClient } from "@/lib/supabase/server"
import { reaisToCents } from "@/lib/utils/money"
import {
  categorySchema,
  productSchema,
  NO_CATEGORY_VALUE,
  type TinColorInput,
} from "@/lib/validations/product"
import { getStoreByOwnerId } from "@/lib/services/store"
import {
  createCategory,
  updateCategory,
  createProduct,
  updateProduct,
  deleteProduct,
  getProductById,
  getTinColors,
} from "@/lib/services/product"

export type ProductActionState = {
  error?: string
  success?: string
}

async function requireOwnedStore(supabase: SupabaseClient) {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return null
  }

  const { data: store } = await getStoreByOwnerId(supabase, user.id)
  return store
}

function parseTinColors(raw: FormDataEntryValue | null): unknown {
  if (typeof raw !== "string" || !raw) return []
  try {
    return JSON.parse(raw)
  } catch {
    return []
  }
}

function parseProductFormData(formData: FormData) {
  const categoryIdRaw = formData.get("categoryId")
  const isTin = formData.get("isTin") === "on"

  return productSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") ?? "",
    categoryId: categoryIdRaw === NO_CATEGORY_VALUE ? null : categoryIdRaw,
    price: formData.get("price"),
    promoPrice: formData.get("promoPrice") ?? "",
    featured: formData.get("featured") === "on",
    active: formData.get("active") === "on",
    // A tin's stock lives on its colors.
    stockControlEnabled: !isTin && formData.get("stockControlEnabled") === "on",
    stockQuantity: formData.get("stockQuantity") ?? "",
    isTin,
    tinFlavorCount: formData.get("tinFlavorCount") ?? "",
    tinColors: isTin ? parseTinColors(formData.get("tinColors")) : [],
    availableInTin: !isTin && formData.get("availableInTin") === "on",
  })
}

function tinFields(data: {
  isTin: boolean
  tinFlavorCount: string
  availableInTin: boolean
}) {
  return {
    tin_flavor_count: data.isTin ? Number(data.tinFlavorCount) : null,
    available_in_tin: data.availableInTin,
  }
}

/** Makes the product's tin colors match the form: updates the ones kept,
 * inserts the new ones and deletes the ones removed (past orders keep the
 * color name they were stamped with). */
async function syncTinColors(
  supabase: SupabaseClient,
  storeId: string,
  productId: string,
  colors: TinColorInput[],
) {
  const { data: existing, error: readError } = await supabase
    .from("product_tin_colors")
    .select("id")
    .eq("product_id", productId)
  if (readError) return "Não foi possível salvar as cores da lata"

  const keep = new Set(colors.flatMap((c) => (c.id ? [c.id] : [])))
  const removed = (existing ?? [])
    .map((row) => row.id as string)
    .filter((id) => !keep.has(id))

  if (removed.length > 0) {
    const { error } = await supabase
      .from("product_tin_colors")
      .delete()
      .in("id", removed)
    if (error) return "Não foi possível remover as cores da lata"
  }

  const rows = colors.map((color, position) => ({
    store_id: storeId,
    product_id: productId,
    name: color.name,
    hex: color.hex.toLowerCase(),
    active: color.active,
    stock_quantity: color.stock === "" ? null : Number(color.stock),
    position,
  }))

  for (const [index, color] of colors.entries()) {
    const { error } = color.id
      ? await supabase
          .from("product_tin_colors")
          .update(rows[index])
          .eq("id", color.id)
          .eq("product_id", productId)
      : await supabase.from("product_tin_colors").insert(rows[index])
    if (error) return "Não foi possível salvar as cores da lata"
  }

  return null
}

async function uploadProductImage(
  supabase: SupabaseClient,
  storeId: string,
  productId: string,
  file: File,
) {
  const extension = imageExtension(file)
  const path = `${storeId}/${productId}/image-${Date.now()}.${extension}`

  const { error } = await supabase.storage
    .from("product-images")
    .upload(path, file, {
      upsert: true,
      contentType: file.type,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    })

  if (error) {
    return null
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("product-images").getPublicUrl(path)

  return publicUrl
}

export async function createCategoryAction(
  _prevState: ProductActionState,
  formData: FormData,
): Promise<ProductActionState> {
  const parsed = categorySchema.safeParse({ name: formData.get("name") })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" }
  }

  const supabase = await createClient()
  const store = await requireOwnedStore(supabase)

  if (!store) {
    return { error: "Loja não encontrada" }
  }

  const { error } = await createCategory(supabase, store.id, parsed.data.name)

  if (error) {
    return { error: "Não foi possível criar a categoria" }
  }

  revalidatePath("/produtos")
  return { success: "Categoria criada" }
}

export async function toggleCategoryActiveAction(
  categoryId: string,
  active: boolean,
) {
  const supabase = await createClient()
  const store = await requireOwnedStore(supabase)

  if (!store) {
    return
  }

  await updateCategory(supabase, categoryId, { active })
  revalidatePath("/produtos")
}

export async function createProductAction(
  _prevState: ProductActionState,
  formData: FormData,
): Promise<ProductActionState> {
  const parsed = parseProductFormData(formData)

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" }
  }

  const imageFile = formData.get("image")
  if (imageFile instanceof File && imageFile.size > 4 * 1024 * 1024) {
    return { error: "A imagem deve ter no máximo 4MB" }
  }
  if (
    imageFile instanceof File &&
    imageFile.size > 0 &&
    !isAllowedImage(imageFile)
  ) {
    return { error: IMAGE_TYPE_ERROR }
  }

  const supabase = await createClient()
  const store = await requireOwnedStore(supabase)

  if (!store) {
    return { error: "Loja não encontrada" }
  }

  const { data: product, error } = await createProduct(supabase, store.id, {
    category_id: parsed.data.categoryId,
    name: parsed.data.name,
    description: parsed.data.description || null,
    price_cents: reaisToCents(parsed.data.price),
    promo_price_cents: parsed.data.promoPrice
      ? reaisToCents(parsed.data.promoPrice)
      : null,
    image_url: null,
    featured: parsed.data.featured,
    active: parsed.data.active,
    stock_control_enabled: parsed.data.stockControlEnabled,
    stock_quantity: parsed.data.stockControlEnabled
      ? Number(parsed.data.stockQuantity)
      : null,
    ...tinFields(parsed.data),
    position: 0,
  })

  if (error || !product) {
    return { error: "Não foi possível criar o produto" }
  }

  if (parsed.data.isTin) {
    const tinError = await syncTinColors(
      supabase,
      store.id,
      product.id,
      parsed.data.tinColors,
    )
    if (tinError) {
      revalidatePath("/produtos")
      return { error: `Produto criado, mas: ${tinError}` }
    }
  }

  const file = formData.get("image")
  if (file instanceof File && file.size > 0) {
    const publicUrl = await uploadProductImage(
      supabase,
      store.id,
      product.id,
      file,
    )
    if (publicUrl) {
      await updateProduct(supabase, product.id, { image_url: publicUrl })
    }
  }

  revalidatePath("/produtos")
  return { success: "Produto criado" }
}

export async function updateProductAction(
  _prevState: ProductActionState,
  formData: FormData,
): Promise<ProductActionState> {
  const productId = formData.get("productId")

  if (typeof productId !== "string" || !productId) {
    return { error: "Produto inválido" }
  }

  const parsed = parseProductFormData(formData)

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos" }
  }

  const imageFile = formData.get("image")
  if (imageFile instanceof File && imageFile.size > 4 * 1024 * 1024) {
    return { error: "A imagem deve ter no máximo 4MB" }
  }
  if (
    imageFile instanceof File &&
    imageFile.size > 0 &&
    !isAllowedImage(imageFile)
  ) {
    return { error: IMAGE_TYPE_ERROR }
  }

  const supabase = await createClient()
  const store = await requireOwnedStore(supabase)

  if (!store) {
    return { error: "Loja não encontrada" }
  }

  let imageUrl: string | undefined
  const file = formData.get("image")
  if (file instanceof File && file.size > 0) {
    const publicUrl = await uploadProductImage(
      supabase,
      store.id,
      productId,
      file,
    )
    if (publicUrl) {
      imageUrl = publicUrl
    }
  }

  const { error } = await updateProduct(supabase, productId, {
    category_id: parsed.data.categoryId,
    name: parsed.data.name,
    description: parsed.data.description || null,
    price_cents: reaisToCents(parsed.data.price),
    promo_price_cents: parsed.data.promoPrice
      ? reaisToCents(parsed.data.promoPrice)
      : null,
    ...(imageUrl ? { image_url: imageUrl } : {}),
    featured: parsed.data.featured,
    active: parsed.data.active,
    stock_control_enabled: parsed.data.stockControlEnabled,
    stock_quantity: parsed.data.stockControlEnabled
      ? Number(parsed.data.stockQuantity)
      : null,
    ...tinFields(parsed.data),
  })

  if (error) {
    return { error: "Não foi possível salvar o produto" }
  }

  if (parsed.data.isTin) {
    const tinError = await syncTinColors(
      supabase,
      store.id,
      productId,
      parsed.data.tinColors,
    )
    if (tinError) {
      revalidatePath("/produtos")
      return { error: tinError }
    }
  }

  revalidatePath("/produtos")
  return { success: "Produto atualizado" }
}

export async function toggleProductActiveAction(
  productId: string,
  active: boolean,
) {
  const supabase = await createClient()
  const store = await requireOwnedStore(supabase)

  if (!store) {
    return
  }

  await updateProduct(supabase, productId, { active })
  revalidatePath("/produtos")
}

export async function deleteProductAction(productId: string) {
  const supabase = await createClient()
  const store = await requireOwnedStore(supabase)

  if (!store) {
    return
  }

  const { data: product } = await getProductById(supabase, productId)

  if (!product || product.store_id !== store.id) {
    return
  }

  await deleteProduct(supabase, productId)
  revalidatePath("/produtos")
}

export async function duplicateProductAction(productId: string) {
  const supabase = await createClient()
  const store = await requireOwnedStore(supabase)

  if (!store) {
    return
  }

  const { data: original } = await getProductById(supabase, productId)

  if (!original || original.store_id !== store.id) {
    return
  }

  const { data: copy } = await createProduct(supabase, store.id, {
    category_id: original.category_id,
    name: `${original.name} (cópia)`,
    description: original.description,
    price_cents: original.price_cents,
    promo_price_cents: original.promo_price_cents,
    image_url: original.image_url,
    featured: false,
    active: false,
    stock_control_enabled: original.stock_control_enabled,
    stock_quantity: original.stock_quantity,
    ...(original.tin_flavor_count != null
      ? { tin_flavor_count: original.tin_flavor_count }
      : {}),
    ...(original.available_in_tin ? { available_in_tin: true } : {}),
    position: original.position,
  })

  if (copy && original.tin_flavor_count != null) {
    const { data: colors } = await getTinColors(supabase, store.id)
    const ofOriginal = (colors ?? []).filter(
      (c) => c.product_id === original.id,
    )
    if (ofOriginal.length > 0) {
      await supabase.from("product_tin_colors").insert(
        ofOriginal.map((c) => ({
          store_id: store.id,
          product_id: copy.id,
          name: c.name,
          hex: c.hex,
          active: c.active,
          stock_quantity: c.stock_quantity,
          position: c.position,
        })),
      )
    }
  }

  revalidatePath("/produtos")
}
