"use client"

import { Plus, Trash2 } from "lucide-react"
import type { TinColor } from "@/lib/tin"
import type { TinColorInput } from "@/lib/validations/product"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"

export type TinColorRow = TinColorInput & { key: string }

const DEFAULT_SWATCHES = ["#f9a8d4", "#93c5fd", "#fde68a", "#a7f3d0", "#e5e7eb"]

export function tinColorRowsFrom(
  colors: TinColor[] | undefined,
): TinColorRow[] {
  return (colors ?? []).map((color) => ({
    key: color.id,
    id: color.id,
    name: color.name,
    hex: color.hex,
    active: color.active,
    stock: color.stock_quantity === null ? "" : String(color.stock_quantity),
  }))
}

/** Colors offered for one tin product, each with its own stock. The rows
 * travel to the server action as JSON in a hidden input. */
export function TinColorsEditor({
  rows,
  onChange,
}: {
  rows: TinColorRow[]
  onChange: (rows: TinColorRow[]) => void
}) {
  function update(index: number, patch: Partial<TinColorRow>) {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  return (
    <div className="space-y-2">
      <input
        type="hidden"
        name="tinColors"
        value={JSON.stringify(
          rows.map(({ id, name, hex, active, stock }) => ({
            id,
            name,
            hex,
            active,
            stock,
          })),
        )}
      />

      {rows.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          Nenhuma cor cadastrada. Adicione as cores de lata que você tem.
        </p>
      ) : (
        <div className="text-muted-foreground grid grid-cols-[2.25rem_1fr_5.5rem_2.5rem_2rem] gap-2 px-0.5 text-[0.7rem] font-medium">
          <span>Cor</span>
          <span>Nome</span>
          <span>Estoque</span>
          <span>Ativa</span>
          <span />
        </div>
      )}

      {rows.map((row, index) => (
        <div
          key={row.key}
          className="grid grid-cols-[2.25rem_1fr_5.5rem_2.5rem_2rem] items-center gap-2"
        >
          <input
            type="color"
            aria-label={`Cor da lata ${row.name || index + 1}`}
            value={row.hex}
            onChange={(e) => update(index, { hex: e.target.value })}
            className="size-9 cursor-pointer rounded-md border bg-transparent p-0.5"
          />
          <Input
            aria-label="Nome da cor"
            placeholder="Ex: Rosa"
            value={row.name}
            onChange={(e) => update(index, { name: e.target.value })}
          />
          <Input
            aria-label="Estoque desta cor"
            type="number"
            min="0"
            step="1"
            placeholder="Livre"
            value={row.stock}
            onChange={(e) => update(index, { stock: e.target.value })}
            className="tabular-nums"
          />
          <Switch
            aria-label="Cor ativa"
            checked={row.active}
            onCheckedChange={(active) => update(index, { active })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remover cor ${row.name}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          onChange([
            ...rows,
            {
              key: crypto.randomUUID(),
              id: null,
              name: "",
              hex: DEFAULT_SWATCHES[rows.length % DEFAULT_SWATCHES.length],
              active: true,
              stock: "",
            },
          ])
        }
      >
        <Plus />
        Adicionar cor
      </Button>
      <p className="text-muted-foreground text-xs">
        Estoque em branco = sem controle. Com número, a cor some do cardápio
        quando chegar a zero e volta se o pedido for cancelado.
      </p>
    </div>
  )
}
