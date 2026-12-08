"use client"

import { useEffect, useState, useTransition } from "react"
import { MapPin } from "lucide-react"
import { useCart } from "@/components/public-menu/cart-context"
import type { DeliveryZone } from "@/lib/services/delivery"
import { formatBRL } from "@/lib/utils/money"
import { describeTin } from "@/lib/tin"
import { rememberOrder } from "@/lib/utils/order-history"
import {
  clearCustomerProfile,
  loadCustomerProfile,
  saveCustomerProfile,
} from "@/lib/utils/customer-profile"
import type { WhatsappOrderSummary } from "@/lib/utils/whatsapp"
import {
  submitOrderAction,
  estimateDeliveryFeeAction,
  previewCouponAction,
  type DeliveryEstimate,
} from "@/app/(public)/cardapio/[slug]/actions"
import { PixInfo } from "@/components/public-menu/pix-info"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export function CheckoutForm({
  storeSlug,
  pickupEnabled,
  deliveryEnabled,
  deliveryZones,
  onBack,
  onSuccess,
}: {
  storeSlug: string
  pickupEnabled: boolean
  deliveryEnabled: boolean
  deliveryZones: DeliveryZone[]
  onBack: () => void
  onSuccess: (summary: WhatsappOrderSummary) => void
}) {
  const { items, subtotalCents, clear, removeProduct } = useCart()
  // The form only mounts client-side (after opening the cart), so reading
  // storage in the initial state can't cause a hydration mismatch.
  const [saved] = useState(() => loadCustomerProfile(storeSlug))
  const [name, setName] = useState(saved?.name ?? "")
  const [whatsapp, setWhatsapp] = useState(saved?.whatsapp ?? "")
  const [fulfillmentType, setFulfillmentType] = useState<"delivery" | "pickup">(
    () => {
      if (saved?.fulfillmentType === "pickup" && pickupEnabled) return "pickup"
      if (saved?.fulfillmentType === "delivery" && deliveryEnabled) {
        return "delivery"
      }
      return deliveryEnabled ? "delivery" : "pickup"
    },
  )
  const [deliveryZoneId, setDeliveryZoneId] = useState("")
  const [street, setStreet] = useState(saved?.street ?? "")
  const [number, setNumber] = useState(saved?.number ?? "")
  const [neighborhood, setNeighborhood] = useState(saved?.neighborhood ?? "")
  const [complement, setComplement] = useState(saved?.complement ?? "")
  const [city] = useState("Primavera do Leste")
  const [uf] = useState("MT")
  const [zip, setZip] = useState(saved?.zip ?? "")
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "pix" | "card">(
    saved?.paymentMethod ?? "cash",
  )
  const [hasSavedProfile, setHasSavedProfile] = useState(Boolean(saved))
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [estimate, setEstimate] = useState<DeliveryEstimate | null>(null)
  const [isEstimating, setIsEstimating] = useState(false)
  const [couponInput, setCouponInput] = useState("")
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string
    discountCents: number
  } | null>(null)
  const [isCheckingCoupon, setIsCheckingCoupon] = useState(false)
  const [couponError, setCouponError] = useState<string | null>(null)

  const canOrder = pickupEnabled || deliveryEnabled
  const selectedZone = deliveryZones.find((zone) => zone.id === deliveryZoneId)
  const deliveryFeeCents =
    fulfillmentType === "delivery"
      ? (estimate?.feeCents ?? selectedZone?.fee_cents ?? 0)
      : 0
  const discountCents = appliedCoupon?.discountCents ?? 0
  const totalCents = subtotalCents + deliveryFeeCents - discountCents

  function handleApplyCoupon() {
    const code = couponInput.trim()
    if (!code) return

    setCouponError(null)
    setIsCheckingCoupon(true)
    previewCouponAction(storeSlug, code, subtotalCents)
      .then((discount) => {
        if (discount > 0) {
          setAppliedCoupon({ code, discountCents: discount })
        } else {
          setAppliedCoupon(null)
          setCouponError("Cupom inválido, expirado ou esgotado")
        }
      })
      .finally(() => setIsCheckingCoupon(false))
  }

  function handleForgetProfile() {
    clearCustomerProfile(storeSlug)
    setHasSavedProfile(false)
    setName("")
    setWhatsapp("")
    setStreet("")
    setNumber("")
    setNeighborhood("")
    setComplement("")
    setZip("")
    setDeliveryZoneId("")
    setEstimate(null)
  }

  function handleRemoveCoupon() {
    setAppliedCoupon(null)
    setCouponInput("")
    setCouponError(null)
  }

  const addressComplete =
    fulfillmentType === "delivery" &&
    street.trim() &&
    number.trim() &&
    neighborhood.trim() &&
    city.trim() &&
    uf.trim() &&
    zip.trim()

  // Tries to auto-detect the delivery zone from the real address once the
  // customer finishes typing it; falls back to the manual Select below
  // whenever Google Maps isn't configured or the lookup fails.
  useEffect(() => {
    if (!addressComplete) {
      return
    }

    let cancelled = false
    const timer = setTimeout(() => {
      setIsEstimating(true)
      estimateDeliveryFeeAction(storeSlug, {
        street,
        number,
        neighborhood,
        complement,
        city,
        state: uf,
        zip,
      })
        .then((result) => {
          if (cancelled) return
          setEstimate(result)
          if (result) setDeliveryZoneId(result.zoneId)
        })
        .finally(() => {
          if (!cancelled) setIsEstimating(false)
        })
    }, 800)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [
    addressComplete,
    street,
    number,
    neighborhood,
    complement,
    city,
    uf,
    zip,
    storeSlug,
  ])

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (items.length === 0) {
      setError("Seu carrinho está vazio. Adicione um item para continuar.")
      return
    }

    startTransition(async () => {
      const result = await submitOrderAction({
        storeSlug,
        customerName: name,
        customerWhatsapp: whatsapp,
        fulfillmentType,
        deliveryZoneId:
          fulfillmentType === "delivery" ? deliveryZoneId || null : null,
        address:
          fulfillmentType === "delivery"
            ? { street, number, neighborhood, complement, city, state: uf, zip }
            : null,
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          notes: item.notes,
          ...(item.tin
            ? {
                tinColorId: item.tin.colorId,
                tinFlavors: item.tin.flavors.map((f) => ({
                  productId: f.productId,
                  quantity: f.quantity,
                })),
              }
            : {}),
        })),
        paymentMethod,
        couponCode: appliedCoupon?.code,
      })

      if (result.error) {
        setError(result.error)
        for (const productId of result.unavailableProductIds ?? []) {
          removeProduct(productId)
        }
        return
      }

      if (result.orderId) {
        rememberOrder(storeSlug, result.orderId)
      }

      // Keep the previously saved address when this order was a pickup.
      saveCustomerProfile(storeSlug, {
        name: name.trim(),
        whatsapp: whatsapp.trim(),
        fulfillmentType,
        street: fulfillmentType === "delivery" ? street : (saved?.street ?? ""),
        number: fulfillmentType === "delivery" ? number : (saved?.number ?? ""),
        neighborhood:
          fulfillmentType === "delivery"
            ? neighborhood
            : (saved?.neighborhood ?? ""),
        complement:
          fulfillmentType === "delivery"
            ? complement
            : (saved?.complement ?? ""),
        zip: fulfillmentType === "delivery" ? zip : (saved?.zip ?? ""),
        paymentMethod,
      })

      const finalDiscountCents = result.discountCents ?? 0

      const summary: WhatsappOrderSummary = {
        orderId: result.orderId ?? "",
        orderNumber: result.orderNumber ?? 0,
        customerName: name,
        items: items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          notes: item.notes,
          details: item.tin
            ? describeTin(item.tin.colorName, item.tin.flavors)
            : undefined,
        })),
        subtotalCents,
        deliveryFeeCents,
        discountCents: finalDiscountCents,
        totalCents: subtotalCents + deliveryFeeCents - finalDiscountCents,
        fulfillmentType,
        address:
          fulfillmentType === "delivery"
            ? { street, number, neighborhood, complement, city, state: uf, zip }
            : null,
        paymentMethod,
        estimatedMinutes:
          fulfillmentType === "delivery"
            ? (selectedZone?.estimated_time_minutes ?? null)
            : null,
      }

      clear()
      onSuccess(summary)
    })
  }

  if (!canOrder) {
    return (
      <div className="flex-1 p-4">
        <p className="text-muted-foreground text-sm">
          Esta loja não está aceitando pedidos no momento.
        </p>
      </div>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-1 flex-col overflow-y-auto"
    >
      <div className="flex-1 space-y-4 px-4">
        {hasSavedProfile ? (
          <div className="bg-secondary flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
            <span className="text-muted-foreground">
              Preenchemos com seus dados do último pedido.
            </span>
            <button
              type="button"
              onClick={handleForgetProfile}
              className="text-primary shrink-0 font-medium"
            >
              Não sou eu
            </button>
          </div>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="customerName">Nome</Label>
          <Input
            id="customerName"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="customerWhatsapp">WhatsApp (DDD + número)</Label>
          <Input
            id="customerWhatsapp"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="66999990000"
            required
          />
        </div>

        {pickupEnabled && deliveryEnabled ? (
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={fulfillmentType === "delivery" ? "default" : "outline"}
              onClick={() => setFulfillmentType("delivery")}
            >
              Entrega
            </Button>
            <Button
              type="button"
              variant={fulfillmentType === "pickup" ? "default" : "outline"}
              onClick={() => setFulfillmentType("pickup")}
            >
              Retirada
            </Button>
          </div>
        ) : null}

        {fulfillmentType === "delivery" ? (
          <>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">Endereço</legend>
              <div className="grid grid-cols-[1fr_100px] gap-2">
                <div className="space-y-1">
                  <Label htmlFor="street">Rua</Label>
                  <Input
                    id="street"
                    autoComplete="address-line1"
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="number">Número</Label>
                  <Input
                    id="number"
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="neighborhood">Bairro</Label>
                <Input
                  id="neighborhood"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="complement">Complemento</Label>
                <Input
                  id="complement"
                  autoComplete="address-line2"
                  value={complement}
                  onChange={(e) => setComplement(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-[1fr_80px_120px] gap-2">
                <div className="space-y-1">
                  <Label htmlFor="city">Cidade</Label>
                  <Input id="city" value={city} disabled />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="uf">UF</Label>
                  <Input id="uf" value={uf} disabled />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="zip">CEP</Label>
                  <Input
                    id="zip"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    value={zip}
                    onChange={(e) => setZip(e.target.value)}
                    required
                  />
                </div>
              </div>
              <p className="text-muted-foreground text-xs">
                No momento entregamos apenas em Primavera do Leste - MT.
              </p>
            </fieldset>

            {addressComplete && (estimate || isEstimating) ? (
              <div className="bg-secondary flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm">
                <MapPin className="text-primary size-4 shrink-0" />
                {isEstimating ? (
                  <span className="text-muted-foreground">
                    Calculando distância...
                  </span>
                ) : estimate ? (
                  <span>
                    <span className="font-medium">{estimate.zoneName}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      ({estimate.distanceKm} km) —{" "}
                      {formatBRL(estimate.feeCents)}
                    </span>
                  </span>
                ) : null}
              </div>
            ) : null}

            {addressComplete && !isEstimating && !estimate ? (
              <div className="space-y-2">
                <Label htmlFor="deliveryZoneId">Região de entrega</Label>
                <Select
                  value={deliveryZoneId}
                  onValueChange={(value) => setDeliveryZoneId(value ?? "")}
                  items={deliveryZones.map((zone) => ({
                    value: zone.id,
                    label: `${zone.name} — ${formatBRL(zone.fee_cents)}`,
                  }))}
                >
                  <SelectTrigger id="deliveryZoneId" className="w-full">
                    <SelectValue placeholder="Selecione sua região" />
                  </SelectTrigger>
                  <SelectContent>
                    {deliveryZones.map((zone) => (
                      <SelectItem key={zone.id} value={zone.id}>
                        {zone.name} — {formatBRL(zone.fee_cents)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {deliveryZones.length === 0 ? (
                  <p className="text-destructive text-xs">
                    Nenhuma região de entrega disponível no momento.
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Forma de pagamento</legend>
          <p className="text-muted-foreground text-xs">
            Combinado diretamente com a loja — não é cobrado por aqui.{" "}
            <strong className="text-foreground font-medium">
              Cartão de crédito ou débito. Não aceitamos VR/VA.
            </strong>
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Button
              type="button"
              variant={paymentMethod === "cash" ? "default" : "outline"}
              onClick={() => setPaymentMethod("cash")}
            >
              Dinheiro
            </Button>
            <Button
              type="button"
              variant={paymentMethod === "pix" ? "default" : "outline"}
              onClick={() => setPaymentMethod("pix")}
            >
              Pix
            </Button>
            <Button
              type="button"
              variant={paymentMethod === "card" ? "default" : "outline"}
              onClick={() => setPaymentMethod("card")}
            >
              Cartão
            </Button>
          </div>
          {paymentMethod === "pix" ? <PixInfo /> : null}
        </fieldset>
      </div>

      <div className="space-y-2 border-t p-4">
        {appliedCoupon ? (
          <div className="bg-secondary flex items-center justify-between rounded-xl px-3 py-2 text-sm">
            <span>
              Cupom <span className="font-medium">{appliedCoupon.code}</span>{" "}
              aplicado
            </span>
            <button
              type="button"
              onClick={handleRemoveCoupon}
              className="text-primary text-xs font-medium"
            >
              Remover
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Input
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value)}
              placeholder="Cupom de desconto"
              className="uppercase"
            />
            <Button
              type="button"
              variant="outline"
              disabled={isCheckingCoupon || !couponInput.trim()}
              onClick={handleApplyCoupon}
            >
              {isCheckingCoupon ? "..." : "Aplicar"}
            </Button>
          </div>
        )}
        {couponError ? (
          <p className="text-destructive text-xs">{couponError}</p>
        ) : null}

        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span>{formatBRL(subtotalCents)}</span>
        </div>
        {fulfillmentType === "delivery" ? (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              Entrega{selectedZone ? ` (${selectedZone.name})` : ""}
            </span>
            <span>{formatBRL(deliveryFeeCents)}</span>
          </div>
        ) : null}
        {discountCents > 0 ? (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Desconto</span>
            <span>-{formatBRL(discountCents)}</span>
          </div>
        ) : null}
        <div className="flex items-center justify-between font-semibold">
          <span>Total</span>
          <span>{formatBRL(totalCents)}</span>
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
            onClick={onBack}
            disabled={isPending}
          >
            Voltar
          </Button>
          <Button
            type="submit"
            className="flex-1 rounded-xl"
            disabled={isPending || items.length === 0}
          >
            {isPending ? "Enviando..." : "Confirmar pedido"}
          </Button>
        </div>
      </div>
    </form>
  )
}
