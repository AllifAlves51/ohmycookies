"use client"

import { Check, Minus, Plus } from "lucide-react"
import { cn } from "@/lib/utils"
import { isTinColorAvailable, type TinChoice, type TinColor } from "@/lib/tin"

export type TinFlavorChoiceOption = {
  productId: string
  name: string
  imageUrl: string | null
  /** Loose-cookie stock this flavor draws from; null/undefined = not
   * controlled. */
  stock?: number | null
}

export type TinSelection = {
  colorId: string | null
  /** productId → how many of that flavor go in the tin. */
  counts: Record<string, number>
}

export const EMPTY_TIN_SELECTION: TinSelection = { colorId: null, counts: {} }

export function tinSelectionTotal(selection: TinSelection) {
  return Object.values(selection.counts).reduce((sum, n) => sum + n, 0)
}

/** The finished choice, or null while the color or flavors are missing. */
export function tinChoiceFrom(
  selection: TinSelection,
  flavorCount: number,
  colors: TinColor[],
  flavors: TinFlavorChoiceOption[],
): TinChoice | null {
  const color = colors.find((c) => c.id === selection.colorId)
  if (!color || tinSelectionTotal(selection) !== flavorCount) return null
  return {
    colorId: color.id,
    colorName: color.name,
    flavors: flavors
      .filter((f) => (selection.counts[f.productId] ?? 0) > 0)
      .map((f) => ({
        productId: f.productId,
        name: f.name,
        quantity: selection.counts[f.productId],
      })),
  }
}

/** Color + flavors picker for a cookie tin (storefront and manual orders).
 * Flavors may repeat; the total must reach flavorCount. */
export function TinPicker({
  flavorCount,
  colors,
  flavors,
  value,
  onChange,
  compact = false,
}: {
  flavorCount: number
  colors: TinColor[]
  flavors: TinFlavorChoiceOption[]
  value: TinSelection
  onChange: (value: TinSelection) => void
  compact?: boolean
}) {
  const visibleColors = colors.filter((c) => c.active)
  const total = tinSelectionTotal(value)
  const full = total >= flavorCount

  function setCount(productId: string, count: number) {
    const counts = { ...value.counts }
    if (count <= 0) delete counts[productId]
    else counts[productId] = count
    onChange({ ...value, counts })
  }

  return (
    <div className={cn("space-y-4", compact && "space-y-3")}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Cor da lata</legend>
        {visibleColors.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            Nenhuma cor disponível no momento.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {visibleColors.map((color) => {
              const available = isTinColorAvailable(color)
              const selected = value.colorId === color.id
              return (
                <button
                  key={color.id}
                  type="button"
                  disabled={!available}
                  aria-pressed={selected}
                  onClick={() => onChange({ ...value, colorId: color.id })}
                  className={cn(
                    "flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm transition-colors",
                    selected
                      ? "border-primary ring-primary/30 ring-2"
                      : "hover:bg-muted",
                    !available && "cursor-not-allowed opacity-45",
                  )}
                >
                  <span
                    className="flex size-6 items-center justify-center rounded-full border shadow-inner"
                    style={{ backgroundColor: color.hex }}
                  >
                    {selected ? (
                      <Check className="size-3.5 text-white mix-blend-difference" />
                    ) : null}
                  </span>
                  <span>{color.name}</span>
                  {!available ? (
                    <span className="text-muted-foreground text-xs">
                      esgotada
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="flex w-full items-baseline justify-between gap-2 text-sm font-medium">
          <span>
            Escolha {flavorCount} {flavorCount === 1 ? "sabor" : "sabores"}
          </span>
          <span
            className={cn(
              "text-xs tabular-nums",
              full ? "font-semibold text-green-700" : "text-muted-foreground",
            )}
          >
            {total} de {flavorCount}
          </span>
        </legend>
        {flavorCount > 1 ? (
          <p className="text-muted-foreground -mt-1 text-xs">
            Pode repetir o mesmo sabor.
          </p>
        ) : null}
        {flavors.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            Nenhum sabor disponível no momento.
          </p>
        ) : (
          <div className="divide-y rounded-xl border">
            {flavors.map((flavor) => {
              const count = value.counts[flavor.productId] ?? 0
              const left = flavor.stock ?? null
              const soldOut = left !== null && left <= 0
              const atStock = left !== null && count >= left
              return (
                <div
                  key={flavor.productId}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2",
                    count > 0 && "bg-primary/5",
                    soldOut && count === 0 && "opacity-45",
                  )}
                >
                  {compact ? null : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={flavor.imageUrl ?? "/placeholder-image.svg"}
                      alt=""
                      loading="lazy"
                      className="bg-muted size-9 shrink-0 rounded-lg object-cover"
                    />
                  )}
                  <span className="min-w-0 flex-1 text-sm">
                    {flavor.name}
                    {soldOut ? (
                      <span className="text-muted-foreground block text-xs">
                        esgotado
                      </span>
                    ) : atStock && count > 0 ? (
                      <span className="text-muted-foreground block text-xs">
                        últimas unidades
                      </span>
                    ) : null}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Tirar ${flavor.name}`}
                      disabled={count === 0}
                      onClick={() => setCount(flavor.productId, count - 1)}
                      className="flex size-7 items-center justify-center rounded-full border disabled:opacity-30"
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <span className="w-4 text-center text-sm font-medium tabular-nums">
                      {count}
                    </span>
                    <button
                      type="button"
                      aria-label={`Colocar ${flavor.name}`}
                      disabled={full || atStock}
                      onClick={() => setCount(flavor.productId, count + 1)}
                      className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-full disabled:opacity-30"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </fieldset>
    </div>
  )
}
