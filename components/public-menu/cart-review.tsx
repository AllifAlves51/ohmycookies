"use client"

import { Clock, Trash2 } from "lucide-react"
import { useCart } from "@/components/public-menu/cart-context"
import { formatBRL } from "@/lib/utils/money"
import { describeTin } from "@/lib/tin"
import { Button } from "@/components/ui/button"
import { QuantityStepper } from "@/components/shared/quantity-stepper"

export function CartReview({
  minOrderCents,
  onCheckout,
  onAddMoreItems,
  closedNotice,
}: {
  minOrderCents: number
  /** Set while the store is closed: explains why checkout is locked. */
  closedNotice?: string | null
  onCheckout: () => void
  onAddMoreItems: () => void
}) {
  const { items, subtotalCents, setQuantity, removeItem } = useCart()
  const belowMinimum = minOrderCents > 0 && subtotalCents < minOrderCents

  return (
    <>
      <div className="flex-1 overflow-y-auto px-4">
        {items.map((item) => (
          <div
            key={item.lineId}
            className="flex items-center gap-3 border-b py-3 last:border-b-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.imageUrl ?? "/placeholder-image.svg"}
              alt={item.name}
              className="bg-muted size-12 shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{item.name}</p>
              <p className="text-muted-foreground text-sm">
                {formatBRL(item.unitPriceCents)}
              </p>
              {item.tin ? (
                <p className="text-muted-foreground line-clamp-2 text-xs">
                  {describeTin(item.tin.colorName, item.tin.flavors)}
                </p>
              ) : null}
              {item.notes ? (
                <p className="text-muted-foreground truncate text-xs italic">
                  {item.notes}
                </p>
              ) : null}
            </div>
            <QuantityStepper
              quantity={item.quantity}
              onChange={(quantity) => setQuantity(item.lineId, quantity)}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remover ${item.name}`}
              onClick={() => removeItem(item.lineId)}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <button
          type="button"
          onClick={onAddMoreItems}
          className="text-primary w-full py-3 text-center text-sm font-medium"
        >
          Adicionar mais itens
        </button>
      </div>
      <div className="space-y-2 border-t p-4">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-semibold">{formatBRL(subtotalCents)}</span>
        </div>
        {closedNotice ? (
          <p className="bg-secondary text-foreground flex items-start gap-2 rounded-xl p-3 text-xs">
            <Clock className="text-primary mt-0.5 size-4 shrink-0" />
            {closedNotice}
          </p>
        ) : null}
        {belowMinimum ? (
          <p className="text-destructive text-xs">
            Pedido mínimo de {formatBRL(minOrderCents)}
          </p>
        ) : null}
        <Button
          type="button"
          className="w-full rounded-xl"
          disabled={belowMinimum || Boolean(closedNotice)}
          onClick={onCheckout}
        >
          {closedNotice ? "Loja fechada" : "Finalizar pedido"}
        </Button>
      </div>
    </>
  )
}
