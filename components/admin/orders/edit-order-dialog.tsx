"use client"

import { useState, useTransition } from "react"
import { Minus, Plus, Store, Trash2, Truck } from "lucide-react"
import { toast } from "sonner"
import {
  updateOrderAction,
  type OrderDetailItem,
} from "@/app/(admin)/pedidos/actions"
import type { OrderWithCustomer, PaymentPreference } from "@/lib/services/order"
import type { ProductWithTins } from "@/lib/services/product"
import { describeTin, isTinProduct, type TinChoice } from "@/lib/tin"
import {
  EMPTY_TIN_SELECTION,
  TinPicker,
  tinChoiceFrom,
  type TinSelection,
} from "@/components/shared/tin-picker"
import type { DeliveryZone } from "@/lib/services/delivery"
import type { AddressInput } from "@/lib/validations/store"
import { formatBRL } from "@/lib/utils/money"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Segmented } from "@/components/ui/segmented"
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

type Row = {
  key: string
  /** order_items.id for existing rows, null for products added here. */
  id: string | null
  /** null when the product was deleted after the order — the item can
   * still be kept or removed, just not re-added. */
  productId: string | null
  name: string
  unitPriceCents: number
  quantity: number
  /** Set on tins added here. */
  tin?: TinChoice
  tinDescription: string
}

const PAYMENT_OPTIONS: [PaymentPreference, string][] = [
  ["pix", "Pix"],
  ["cash", "Dinheiro"],
  ["card", "Cartão"],
]

function emptyAddress(city: string, state: string): AddressInput {
  return {
    street: "",
    number: "",
    neighborhood: "",
    complement: "",
    city,
    state,
    zip: "",
  }
}

export function EditOrderDialog({
  order,
  items,
  products,
  deliveryZones,
  storeCity,
  storeState,
  open,
  onOpenChange,
  onSaved,
}: {
  order: OrderWithCustomer
  items: OrderDetailItem[]
  products: ProductWithTins[]
  deliveryZones: DeliveryZone[]
  storeCity: string
  storeState: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    items.map((item) => ({
      key: item.id,
      id: item.id,
      productId: item.productId,
      name: item.productName,
      unitPriceCents: item.unitPriceCents,
      quantity: item.quantity,
      tinDescription: item.tinDescription,
    })),
  )
  const [payment, setPayment] = useState<PaymentPreference>(
    order.payment_preference ?? "pix",
  )
  const [fulfillment, setFulfillment] = useState(order.fulfillment_type)
  const [zoneId, setZoneId] = useState(order.delivery_zone_id ?? "")
  const [address, setAddress] = useState<AddressInput>(
    order.delivery_address ??
      emptyAddress(storeCity || "Primavera do Leste", storeState || "MT"),
  )
  const [productToAdd, setProductToAdd] = useState("")
  const [tinToAdd, setTinToAdd] = useState<TinSelection>(EMPTY_TIN_SELECTION)
  const [error, setError] = useState<string | null>(null)
  const [isSaving, startSaving] = useTransition()

  const isDelivery = fulfillment === "delivery"
  const activeZones = deliveryZones.filter(
    (z) => z.active || z.id === order.delivery_zone_id,
  )
  const activeProducts = products.filter((p) => p.active)
  const tinFlavors = activeProducts
    .filter((p) => p.available_in_tin && !isTinProduct(p))
    .map((p) => ({ productId: p.id, name: p.name, imageUrl: p.image_url }))
  const selectedToAdd = activeProducts.find((p) => p.id === productToAdd)
  const tinChoiceToAdd =
    selectedToAdd && isTinProduct(selectedToAdd)
      ? tinChoiceFrom(
          tinToAdd,
          selectedToAdd.tin_flavor_count ?? 0,
          selectedToAdd.tin_colors,
          tinFlavors,
        )
      : null
  const subtotal = rows.reduce(
    (sum, r) => sum + r.unitPriceCents * r.quantity,
    0,
  )

  function setQuantity(index: number, quantity: number) {
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, quantity } : row)),
    )
  }

  function addProduct() {
    const product = selectedToAdd
    if (!product) return
    if (isTinProduct(product)) {
      if (!tinChoiceToAdd) return
      setRows((prev) => [
        ...prev,
        {
          key: crypto.randomUUID(),
          id: null,
          productId: product.id,
          name: product.name,
          unitPriceCents: product.promo_price_cents ?? product.price_cents,
          quantity: 1,
          tin: tinChoiceToAdd,
          tinDescription: describeTin(
            tinChoiceToAdd.colorName,
            tinChoiceToAdd.flavors,
          ),
        },
      ])
      setProductToAdd("")
      setTinToAdd(EMPTY_TIN_SELECTION)
      return
    }
    setRows((prev) => {
      const existing = prev.findIndex(
        (r) => r.productId === product.id && !r.tinDescription,
      )
      if (existing >= 0) {
        return prev.map((row, i) =>
          i === existing ? { ...row, quantity: row.quantity + 1 } : row,
        )
      }
      return [
        ...prev,
        {
          key: crypto.randomUUID(),
          id: null,
          productId: product.id,
          name: product.name,
          unitPriceCents: product.promo_price_cents ?? product.price_cents,
          quantity: 1,
          tinDescription: "",
        },
      ]
    })
    setProductToAdd("")
  }

  function handleSave() {
    setError(null)
    if (rows.length === 0) {
      setError("O pedido precisa ter ao menos um item.")
      return
    }
    if (isDelivery && !zoneId) {
      setError("Selecione a região de entrega.")
      return
    }
    if (
      isDelivery &&
      (!address.street.trim() ||
        !address.number.trim() ||
        !address.neighborhood.trim())
    ) {
      setError("Preencha rua, número e bairro do endereço de entrega.")
      return
    }

    startSaving(async () => {
      const result = await updateOrderAction(order.id, {
        items: rows.map((row) => ({
          id: row.id,
          productId: row.productId,
          quantity: row.quantity,
          ...(row.id === null && row.tin
            ? {
                tinColorId: row.tin.colorId,
                tinFlavors: row.tin.flavors.map((f) => ({
                  productId: f.productId,
                  quantity: f.quantity,
                })),
              }
            : {}),
        })),
        paymentMethod: payment,
        fulfillmentType: fulfillment,
        deliveryZoneId: isDelivery ? zoneId : null,
        address: isDelivery ? address : null,
      })
      if (result.error) {
        setError(result.error)
        return
      }
      toast.success(`Pedido #${order.order_number} atualizado`)
      onSaved()
      onOpenChange(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Editar pedido #{order.order_number}</DialogTitle>
          <DialogDescription>
            Itens novos entram com o preço atual do cardápio. Total, taxa de
            entrega e estoque são recalculados ao salvar.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Itens</legend>
            {rows.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                Nenhum item — adicione ao menos um.
              </p>
            ) : null}
            {rows.map((row, index) => (
              <div
                key={row.key}
                className="flex items-center gap-2 rounded-lg border p-2 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{row.name}</p>
                  {row.tinDescription ? (
                    <p className="text-muted-foreground text-xs">
                      {row.tinDescription}
                    </p>
                  ) : null}
                  <p className="text-muted-foreground text-xs">
                    {formatBRL(row.unitPriceCents)} cada
                    {row.id === null ? " · novo" : ""}
                    {row.productId === null ? " · produto excluído" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="Diminuir"
                    disabled={row.quantity <= 1}
                    onClick={() => setQuantity(index, row.quantity - 1)}
                  >
                    <Minus />
                  </Button>
                  <span className="w-6 text-center tabular-nums">
                    {row.quantity}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="Aumentar"
                    onClick={() => setQuantity(index, row.quantity + 1)}
                  >
                    <Plus />
                  </Button>
                </div>
                <span className="w-20 text-right font-medium tabular-nums">
                  {formatBRL(row.unitPriceCents * row.quantity)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remover ${row.name}`}
                  onClick={() =>
                    setRows((prev) => prev.filter((_, i) => i !== index))
                  }
                >
                  <Trash2 className="text-destructive" />
                </Button>
              </div>
            ))}

            <div className="flex gap-2">
              <Select
                value={productToAdd}
                onValueChange={(value) => {
                  setProductToAdd(value ?? "")
                  setTinToAdd(EMPTY_TIN_SELECTION)
                }}
                items={activeProducts.map((p) => ({
                  value: p.id,
                  label: `${p.name} — ${formatBRL(p.promo_price_cents ?? p.price_cents)}`,
                }))}
              >
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="Adicionar produto" />
                </SelectTrigger>
                <SelectContent>
                  {activeProducts.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} —{" "}
                      {formatBRL(p.promo_price_cents ?? p.price_cents)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                onClick={addProduct}
                disabled={
                  !productToAdd ||
                  (selectedToAdd !== undefined &&
                    isTinProduct(selectedToAdd) &&
                    !tinChoiceToAdd)
                }
              >
                <Plus />
                Adicionar
              </Button>
            </div>
            {selectedToAdd && isTinProduct(selectedToAdd) ? (
              <div className="rounded-lg border p-3">
                <TinPicker
                  compact
                  flavorCount={selectedToAdd.tin_flavor_count ?? 0}
                  colors={selectedToAdd.tin_colors}
                  flavors={tinFlavors}
                  value={tinToAdd}
                  onChange={setTinToAdd}
                />
              </div>
            ) : null}
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Forma de pagamento</legend>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_OPTIONS.map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  variant={payment === value ? "default" : "outline"}
                  onClick={() => setPayment(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Tipo de pedido</legend>
            <Segmented
              aria-label="Tipo de pedido"
              value={fulfillment}
              onChange={setFulfillment}
              options={[
                [
                  "pickup",
                  <>
                    <Store />
                    Retirada
                  </>,
                ],
                [
                  "delivery",
                  <>
                    <Truck />
                    Entrega
                  </>,
                ],
              ]}
            />
          </fieldset>

          {isDelivery ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                Endereço de entrega
              </legend>
              <div className="space-y-1">
                <Label htmlFor="edit-zone">Região / taxa</Label>
                <Select
                  value={zoneId}
                  onValueChange={(value) => setZoneId(value ?? "")}
                  items={activeZones.map((z) => ({
                    value: z.id,
                    label: `${z.name} — ${formatBRL(z.fee_cents)}`,
                  }))}
                >
                  <SelectTrigger id="edit-zone" className="w-full">
                    <SelectValue placeholder="Selecione a região" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeZones.map((z) => (
                      <SelectItem key={z.id} value={z.id}>
                        {z.name} — {formatBRL(z.fee_cents)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-[1fr_90px] gap-2">
                <div className="space-y-1">
                  <Label htmlFor="edit-street">Rua</Label>
                  <Input
                    id="edit-street"
                    value={address.street}
                    onChange={(e) =>
                      setAddress({ ...address, street: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-number">Número</Label>
                  <Input
                    id="edit-number"
                    value={address.number}
                    onChange={(e) =>
                      setAddress({ ...address, number: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="edit-neighborhood">Bairro</Label>
                  <Input
                    id="edit-neighborhood"
                    value={address.neighborhood}
                    onChange={(e) =>
                      setAddress({ ...address, neighborhood: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-complement">Complemento</Label>
                  <Input
                    id="edit-complement"
                    value={address.complement}
                    onChange={(e) =>
                      setAddress({ ...address, complement: e.target.value })
                    }
                  />
                </div>
              </div>
              <p className="text-muted-foreground text-xs">
                A taxa segue a região escolhida (com frete grátis, se a loja
                tiver configurado).
              </p>
            </fieldset>
          ) : null}

          <div className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span className="text-muted-foreground">Subtotal dos itens</span>
            <span className="font-semibold">{formatBRL(subtotal)}</span>
          </div>

          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="flex-1"
              onClick={handleSave}
              disabled={isSaving}
            >
              {isSaving ? "Salvando..." : "Salvar alterações"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
