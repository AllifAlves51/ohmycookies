import { z } from "zod"

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da categoria"),
})

export type CategoryInput = z.infer<typeof categorySchema>

function toNumber(value: string) {
  return Number(value.trim().replace(",", "."))
}

const moneyStringSchema = z
  .string()
  .trim()
  .min(1, "Informe o preço")
  .refine((v) => {
    const n = toNumber(v)
    return Number.isFinite(n) && n >= 0
  }, "Valor inválido")

export const NO_CATEGORY_VALUE = "none"

export const tinColorInputSchema = z.object({
  /** Existing product_tin_colors.id, or null for a color added now. */
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(1, "Informe o nome de cada cor da lata"),
  hex: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida"),
  active: z.boolean(),
  /** "" = sem controle de estoque. */
  stock: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= 0),
      "Estoque da cor inválido",
    ),
})

export type TinColorInput = z.infer<typeof tinColorInputSchema>

export const productSchema = z
  .object({
    name: z.string().trim().min(2, "Informe o nome do produto"),
    description: z.string().trim(),
    categoryId: z.string().trim().uuid("Selecione uma categoria").nullable(),
    price: moneyStringSchema,
    promoPrice: z.string().trim(),
    featured: z.boolean(),
    active: z.boolean(),
    stockControlEnabled: z.boolean(),
    stockQuantity: z.string().trim(),
    isTin: z.boolean(),
    tinFlavorCount: z.string().trim(),
    tinColors: z.array(tinColorInputSchema),
    availableInTin: z.boolean(),
  })
  .refine(
    (data) => {
      if (!data.isTin) return true
      const count = Number(data.tinFlavorCount)
      return Number.isInteger(count) && count >= 1 && count <= 12
    },
    {
      message: "Informe quantos sabores vão na lata (de 1 a 12)",
      path: ["tinFlavorCount"],
    },
  )
  .refine((data) => !data.isTin || data.tinColors.length > 0, {
    message: "Cadastre ao menos uma cor de lata",
    path: ["tinColors"],
  })
  .refine(
    (data) => {
      if (data.promoPrice === "") return true
      const promo = toNumber(data.promoPrice)
      const price = toNumber(data.price)
      return Number.isFinite(promo) && promo >= 0 && promo < price
    },
    {
      message: "O preço promocional deve ser menor que o preço normal",
      path: ["promoPrice"],
    },
  )
  .refine(
    (data) => {
      if (!data.stockControlEnabled) return true
      const quantity = Number(data.stockQuantity)
      return (
        data.stockQuantity !== "" && Number.isInteger(quantity) && quantity >= 0
      )
    },
    { message: "Informe a quantidade em estoque", path: ["stockQuantity"] },
  )

export type ProductInput = z.infer<typeof productSchema>
