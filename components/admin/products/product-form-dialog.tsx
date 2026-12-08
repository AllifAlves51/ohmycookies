"use client"

import { useActionState, useState, useRef } from "react"
import { ImagePlus } from "lucide-react"
import { useFormStatus } from "react-dom"
import {
  createProductAction,
  updateProductAction,
  type ProductActionState,
} from "@/app/(admin)/produtos/actions"
import type { Category, ProductWithTins } from "@/lib/services/product"
import {
  TinColorsEditor,
  tinColorRowsFrom,
  type TinColorRow,
} from "@/components/admin/products/tin-colors-editor"
import { compressFormImage, IMAGE_PRESETS } from "@/lib/utils/compress-image"
import { centsToReais } from "@/lib/utils/money"
import { NO_CATEGORY_VALUE } from "@/lib/validations/product"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

const initialState: ProductActionState = {}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Salvando..." : label}
    </Button>
  )
}

export function ProductFormDialog({
  mode,
  product,
  categories,
  trigger,
}: {
  mode: "create" | "edit"
  product?: ProductWithTins
  categories: Category[]
  trigger: React.ReactNode
}) {
  const action = mode === "create" ? createProductAction : updateProductAction
  const [state, formAction] = useActionState(
    async (prevState: ProductActionState, formData: FormData) => {
      await compressFormImage(formData, "image", IMAGE_PRESETS.product)
      return action(prevState, formData)
    },
    initialState,
  )
  const [open, setOpen] = useState(false)
  const [stockControlEnabled, setStockControlEnabled] = useState(
    product?.stock_control_enabled ?? false,
  )
  const [isTin, setIsTin] = useState(
    (product?.tin_flavor_count ?? null) !== null,
  )
  const [tinColors, setTinColors] = useState<TinColorRow[]>(() =>
    tinColorRowsFrom(product?.tin_colors),
  )
  const [handledSuccess, setHandledSuccess] = useState(state.success)
  const [imagePreview, setImagePreview] = useState<string | null>(
    product?.image_url ?? null,
  )
  const fileInputRef = useRef<HTMLInputElement>(null)

  if (state.success && state.success !== handledSuccess) {
    setHandledSuccess(state.success)
    setOpen(false)
    if (mode === "create") {
      setIsTin(false)
      setTinColors([])
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger as React.ReactElement} />
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Novo produto" : "Editar produto"}
          </DialogTitle>
        </DialogHeader>
        <form action={formAction} className="space-y-4">
          {mode === "edit" && product ? (
            <input type="hidden" name="productId" value={product.id} />
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="name">Nome</Label>
            <Input
              id="name"
              name="name"
              defaultValue={product?.name}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Descrição</Label>
            <Textarea
              id="description"
              name="description"
              defaultValue={product?.description ?? ""}
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="categoryId">Categoria</Label>
            <Select
              name="categoryId"
              defaultValue={product?.category_id ?? NO_CATEGORY_VALUE}
              items={[
                { value: NO_CATEGORY_VALUE, label: "Sem categoria" },
                ...categories.map((category) => ({
                  value: category.id,
                  label: category.name,
                })),
              ]}
            >
              <SelectTrigger id="categoryId" className="w-full">
                <SelectValue placeholder="Selecione uma categoria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CATEGORY_VALUE}>Sem categoria</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="price">Preço (R$)</Label>
              <Input
                id="price"
                name="price"
                type="number"
                step="0.01"
                min="0"
                defaultValue={
                  product ? centsToReais(product.price_cents) : undefined
                }
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="promoPrice">Preço promocional (R$)</Label>
              <Input
                id="promoPrice"
                name="promoPrice"
                type="number"
                step="0.01"
                min="0"
                defaultValue={
                  product?.promo_price_cents
                    ? centsToReais(product.promo_price_cents)
                    : undefined
                }
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Foto do produto</Label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="bg-muted hover:border-primary size-20 shrink-0 overflow-hidden rounded-xl border border-dashed"
              >
                {imagePreview ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={imagePreview}
                    alt=""
                    className="size-full object-cover"
                  />
                ) : (
                  <ImagePlus className="text-muted-foreground mx-auto size-6" />
                )}
              </button>
              <div className="space-y-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {imagePreview ? "Trocar foto" : "Adicionar foto"}
                </Button>
                <p className="text-muted-foreground text-xs">
                  Aparece no cardápio público.
                </p>
              </div>
            </div>
            <Input
              ref={fileInputRef}
              id="image"
              name="image"
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) setImagePreview(URL.createObjectURL(file))
              }}
            />
          </div>

          <div className="bg-muted/40 space-y-3 rounded-xl border p-3">
            <div className="flex items-center gap-3">
              <Switch
                id="isTin"
                name="isTin"
                checked={isTin}
                onCheckedChange={setIsTin}
              />
              <Label htmlFor="isTin">É uma lata de cookies</Label>
            </div>

            {isTin ? (
              <>
                <p className="text-muted-foreground text-xs">
                  O cliente escolhe a cor da lata e os sabores (entre os cookies
                  marcados como &quot;pode ir na lata&quot;). O preço é o deste
                  produto, qualquer que seja a combinação.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="tinFlavorCount">
                    Quantos sabores vão na lata?
                  </Label>
                  <Input
                    id="tinFlavorCount"
                    name="tinFlavorCount"
                    type="number"
                    min="1"
                    max="12"
                    step="1"
                    className="w-24"
                    defaultValue={product?.tin_flavor_count ?? 2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Cores da lata e estoque</Label>
                  <TinColorsEditor rows={tinColors} onChange={setTinColors} />
                </div>
              </>
            ) : (
              <div className="flex items-center gap-3">
                <Switch
                  id="availableInTin"
                  name="availableInTin"
                  defaultChecked={product?.available_in_tin ?? false}
                />
                <Label htmlFor="availableInTin">
                  Pode ir dentro das latas (como sabor)
                </Label>
              </div>
            )}
          </div>

          {isTin ? null : (
            <div className="flex items-center gap-3">
              <Switch
                id="stockControlEnabled"
                name="stockControlEnabled"
                checked={stockControlEnabled}
                onCheckedChange={setStockControlEnabled}
              />
              <Label htmlFor="stockControlEnabled">Controlar estoque</Label>
            </div>
          )}

          {!isTin && stockControlEnabled ? (
            <div className="space-y-2">
              <Label htmlFor="stockQuantity">Quantidade em estoque</Label>
              <Input
                id="stockQuantity"
                name="stockQuantity"
                type="number"
                min="0"
                step="1"
                defaultValue={product?.stock_quantity ?? undefined}
              />
            </div>
          ) : null}

          <div className="flex items-center gap-3">
            <Switch
              id="featured"
              name="featured"
              defaultChecked={product?.featured ?? false}
            />
            <Label htmlFor="featured">Produto em destaque</Label>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="active"
              name="active"
              defaultChecked={product?.active ?? true}
            />
            <Label htmlFor="active">Ativo no cardápio</Label>
          </div>

          {state.error ? (
            <p className="text-destructive text-sm" role="alert">
              {state.error}
            </p>
          ) : null}

          <SubmitButton
            label={mode === "create" ? "Criar produto" : "Salvar"}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}
