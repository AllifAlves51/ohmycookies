"use client"

import { createContext, useContext, useEffect, useMemo, useState } from "react"
import { tinLineKey, type TinChoice } from "@/lib/tin"

export type CartItem = {
  /** Line identity: the product id, or product + color + flavors for a
   * tin. Carts saved before tins existed have none (= productId). */
  lineId: string
  productId: string
  name: string
  unitPriceCents: number
  imageUrl: string | null
  quantity: number
  notes?: string
  tin?: TinChoice
}

/** A cookie that can go inside a tin. */
export type TinFlavorOption = {
  productId: string
  name: string
  imageUrl: string | null
  /** Loose-cookie stock; null = not controlled. */
  stock: number | null
}

type CartContextValue = {
  items: CartItem[]
  addItem: (
    item: Omit<CartItem, "quantity" | "lineId">,
    quantity?: number,
  ) => void
  setQuantity: (lineId: string, quantity: number) => void
  removeItem: (lineId: string) => void
  /** Drops every line of a product (all its tins included). */
  removeProduct: (productId: string) => void
  clear: () => void
  tinFlavors: TinFlavorOption[]
  subtotalCents: number
  itemCount: number
  isOpen: boolean
  openCart: () => void
  closeCart: () => void
  isHistoryOpen: boolean
  openHistory: () => void
  closeHistory: () => void
}

const CartContext = createContext<CartContextValue | null>(null)

/** What's orderable right now, keyed by product id; max null = no stock
 * control. Used to clean up a cart saved on a previous visit. */
export type CartCatalog = Record<
  string,
  {
    name: string
    unitPriceCents: number
    max: number | null
    /** Tins only: stock left per active color (null = not controlled). */
    tinColors?: Record<string, number | null>
    availableInTin?: boolean
  }
>

function minMax(a: number | null, b: number | null) {
  if (a === null) return b
  if (b === null) return a
  return Math.min(a, b)
}

function reconcile(saved: CartItem[], catalog: CartCatalog | undefined) {
  const withIds = saved.map((item) => ({
    ...item,
    lineId: item.lineId ?? tinLineKey(item.productId, item.tin),
  }))
  if (!catalog) return withIds
  return withIds.flatMap((item) => {
    const current = catalog[item.productId]
    // Deleted, deactivated or sold out since the cart was saved.
    if (!current || current.max === 0) return []
    let max = current.max
    if (current.tinColors || item.tin) {
      // A tin whose color or a flavor went away, or a plain item of a
      // product that became a tin: drop it.
      if (!item.tin || !current.tinColors) return []
      const colorMax = current.tinColors[item.tin.colorId]
      if (colorMax === undefined || colorMax === 0) return []
      // Each tin takes its flavors from the cookie stock.
      for (const flavor of item.tin.flavors) {
        const cookie = catalog[flavor.productId]
        if (!cookie?.availableInTin || cookie.max === 0) return []
        if (cookie.max !== null) {
          max = minMax(max, Math.floor(cookie.max / flavor.quantity))
        }
      }
      if (max === 0) return []
      max = minMax(max, colorMax)
    }
    return [
      {
        ...item,
        name: current.name,
        unitPriceCents: current.unitPriceCents,
        quantity: max === null ? item.quantity : Math.min(item.quantity, max),
      },
    ]
  })
}

function storageKey(storeSlug: string) {
  return `ohmycookies:cart:${storeSlug}`
}

export function CartProvider({
  storeSlug,
  catalog,
  tinFlavors = [],
  children,
}: {
  storeSlug: string
  catalog?: CartCatalog
  tinFlavors?: TinFlavorOption[]
  children: React.ReactNode
}) {
  const [items, setItems] = useState<CartItem[]>([])
  const [hydrated, setHydrated] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)

  // Cart state starts empty (matching the server-rendered markup) and is
  // synchronized from localStorage once mounted in the browser — reading
  // it any earlier would either crash during SSR or cause a hydration
  // mismatch.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(storeSlug))
      if (raw) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from a browser-only store; there is no external "change" event to subscribe to instead.
        setItems(reconcile(JSON.parse(raw), catalog))
      }
    } catch {
      // Malformed or inaccessible storage (private mode, etc.) — start empty.
    }
    setHydrated(true)
    // Only on first load: the catalog is server data for this visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeSlug])

  useEffect(() => {
    if (!hydrated) return
    try {
      localStorage.setItem(storageKey(storeSlug), JSON.stringify(items))
    } catch {
      // Storage write failures (quota, private mode) are non-fatal.
    }
  }, [items, storeSlug, hydrated])

  const addItem: CartContextValue["addItem"] = (item, quantity = 1) => {
    const lineId = tinLineKey(item.productId, item.tin)
    setItems((prev) => {
      const existing = prev.find((i) => i.lineId === lineId)
      if (existing) {
        return prev.map((i) =>
          i.lineId === lineId ? { ...i, quantity: i.quantity + quantity } : i,
        )
      }
      return [...prev, { ...item, lineId, quantity }]
    })
  }

  const setQuantity: CartContextValue["setQuantity"] = (lineId, quantity) => {
    setItems((prev) => {
      if (quantity <= 0) {
        return prev.filter((i) => i.lineId !== lineId)
      }
      return prev.map((i) => (i.lineId === lineId ? { ...i, quantity } : i))
    })
  }

  const removeItem: CartContextValue["removeItem"] = (lineId) => {
    setItems((prev) => prev.filter((i) => i.lineId !== lineId))
  }

  const removeProduct: CartContextValue["removeProduct"] = (productId) => {
    setItems((prev) => prev.filter((i) => i.productId !== productId))
  }

  const clear = () => setItems([])

  const subtotalCents = useMemo(
    () => items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0),
    [items],
  )
  const itemCount = useMemo(
    () => items.reduce((sum, i) => sum + i.quantity, 0),
    [items],
  )

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        setQuantity,
        removeItem,
        removeProduct,
        clear,
        tinFlavors,
        subtotalCents,
        itemCount,
        isOpen,
        openCart: () => setIsOpen(true),
        closeCart: () => setIsOpen(false),
        isHistoryOpen,
        openHistory: () => setIsHistoryOpen(true),
        closeHistory: () => setIsHistoryOpen(false),
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) {
    throw new Error("useCart must be used within a CartProvider")
  }
  return ctx
}
