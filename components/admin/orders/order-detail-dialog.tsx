"use client"

import { useEffect, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  MessageCircle,
  Pencil,
  Percent,
  Printer,
  Trash2,
  XCircle,
} from "lucide-react"
import {
  getOrderDetailAction,
  updateOrderNotesAction,
  setOrderPaymentStatusAction,
  deleteOrderAction,
  setOrderDiscountAction,
  updateOrderStatusAction,
  type OrderDetail,
} from "@/app/(admin)/pedidos/actions"
import {
  PAYMENT_PREFERENCE_LABEL,
  STATUS_COLUMNS,
  type OrderStatus,
  type OrderWithCustomer,
} from "@/lib/services/order"
import { formatBRL } from "@/lib/utils/money"
import { formatAddress } from "@/lib/utils/address"
import { buildWhatsappLink } from "@/lib/utils/whatsapp"
import {
  buildStatusMessage,
  type WhatsappTemplates,
} from "@/lib/whatsapp-templates"
import type { ProductWithTins } from "@/lib/services/product"
import type { DeliveryZone } from "@/lib/services/delivery"
import { EditOrderDialog } from "@/components/admin/orders/edit-order-dialog"
import {
  DiscountField,
  NO_DISCOUNT,
  discountToCents,
  type DiscountValue,
} from "@/components/admin/orders/discount-field"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

// "confirmed" isn't a step of its own on the board: it sits with "new".
const STAGES: OrderStatus[] = [
  "new",
  "preparing",
  "out_for_delivery",
  "completed",
]
const STATUS_LABEL = new Map(STATUS_COLUMNS.map((c) => [c.status, c.label]))

function formatDateTime(iso: string) {
  const date = new Date(iso)
  const dd = String(date.getDate()).padStart(2, "0")
  const mm = String(date.getMonth() + 1).padStart(2, "0")
  const hh = String(date.getHours()).padStart(2, "0")
  const min = String(date.getMinutes()).padStart(2, "0")
  return `${hh}:${min} - ${dd}/${mm}`
}

export function OrderDetailDialog({
  order,
  storeSlug,
  storeName,
  templates,
  products,
  deliveryZones,
  storeCity,
  storeState,
  open,
  onOpenChange,
  onStatusChange,
  onDeleted,
  onPatched,
}: {
  order: OrderWithCustomer
  storeSlug: string
  storeName: string
  templates: WhatsappTemplates
  products: ProductWithTins[]
  deliveryZones: DeliveryZone[]
  storeCity: string
  storeState: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onStatusChange?: (orderId: string, status: OrderStatus) => void
  onDeleted?: (orderId: string) => void
  /** Local update for fields changed here, so the board doesn't depend on
   * realtime to show them. */
  onPatched?: (orderId: string, patch: Partial<OrderWithCustomer>) => void
}) {
  const router = useRouter()
  const [detail, setDetail] = useState<OrderDetail | null>(null)
  const [notes, setNotes] = useState("")
  const [copied, setCopied] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [status, setStatus] = useState(order.status)
  // Set right after a status change so the owner can tell the customer.
  const [notifyMessage, setNotifyMessage] = useState<string | null>(null)

  const [editOpen, setEditOpen] = useState(false)
  const [discountOpen, setDiscountOpen] = useState(false)
  const [discount, setDiscount] = useState<DiscountValue>(NO_DISCOUNT)
  const [discountError, setDiscountError] = useState<string | null>(null)
  const grossCents = order.subtotal_cents + order.delivery_fee_cents

  function loadDetail() {
    return getOrderDetailAction(order.id).then((result) => {
      setDetail(result)
      setNotes(result?.notes ?? "")
    })
  }

  useEffect(() => {
    if (!open) return
    void loadDetail()
    // loadDetail only depends on order.id, already listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order.id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows status changes made elsewhere (realtime, another device). Deliberately does not clear the pending customer notification.
    setStatus(order.status)
  }, [order.status])

  const currentIndex = STAGES.indexOf(status === "confirmed" ? "new" : status)
  const nextStatus =
    currentIndex >= 0 && currentIndex < STAGES.length - 1
      ? STAGES[currentIndex + 1]
      : null
  const prevStatus = currentIndex > 0 ? STAGES[currentIndex - 1] : null

  const whatsappLink = order.customer?.whatsapp
    ? buildWhatsappLink(
        order.customer.whatsapp,
        `Olá, ${order.customer.name}! Sobre seu pedido #${order.order_number}...`,
      )
    : null

  const trackingPath = `/cardapio/${storeSlug}/pedido/${order.id}`

  function changeStatus(newStatus: OrderStatus) {
    setStatus(newStatus)
    onStatusChange?.(order.id, newStatus)
    setNotifyMessage(null)
    const manualMessage = order.customer?.whatsapp
      ? buildStatusMessage({
          templates,
          status: newStatus,
          fulfillmentType: order.fulfillment_type,
          customerName: order.customer.name,
          orderNumber: order.order_number,
          trackingUrl: `${window.location.origin}${trackingPath}`,
          menuUrl: `${window.location.origin}/cardapio/${storeSlug}`,
          storeName,
        })
      : null
    startTransition(async () => {
      const { notified } = await updateOrderStatusAction(order.id, newStatus)
      if (notified === "sent") {
        toast.success("Cliente avisado no WhatsApp")
      } else if (notified === "unavailable") {
        // Bot not connected (or the send failed): offer the manual button.
        setNotifyMessage(manualMessage)
      }
      router.refresh()
    })
  }

  function handleCopyLink() {
    const url = `${window.location.origin}${trackingPath}`
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  function handleSaveNotes() {
    startTransition(() => updateOrderNotesAction(order.id, notes))
  }

  function handleSetPaymentStatus(status: "pending" | "paid") {
    startTransition(() =>
      setOrderPaymentStatusAction(
        order.id,
        order.payment_preference,
        status,
        order.total_cents,
      ),
    )
    setDetail((prev) => (prev ? { ...prev, paymentStatus: status } : prev))
  }

  function handleApplyDiscount(cents: number) {
    setDiscountError(null)
    startTransition(async () => {
      const result = await setOrderDiscountAction(order.id, cents)
      if (result.error) {
        setDiscountError(result.error)
        return
      }
      onPatched?.(order.id, {
        discount_cents: result.discountCents ?? cents,
        total_cents: result.totalCents ?? order.total_cents,
      })
      toast.success(
        cents > 0
          ? `Desconto de ${formatBRL(result.discountCents ?? cents)} aplicado`
          : "Desconto removido",
      )
      setDiscountOpen(false)
      setDiscount(NO_DISCOUNT)
      router.refresh()
    })
  }

  function handleDelete() {
    startTransition(() => deleteOrderAction(order.id))
    onDeleted?.(order.id)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pedido #{order.order_number}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {status === "cancelled" ? (
            <div className="bg-muted flex items-center justify-between rounded-lg p-3 text-sm">
              <span>Este pedido foi cancelado.</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() => changeStatus("new")}
              >
                Reabrir pedido
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!prevStatus || isPending}
                onClick={() => prevStatus && changeStatus(prevStatus)}
              >
                <ChevronLeft />
                Voltar
              </Button>
              <span className="text-sm font-medium">
                {STATUS_LABEL.get(status)}
              </span>
              <Button
                type="button"
                size="sm"
                disabled={!nextStatus || isPending}
                onClick={() => nextStatus && changeStatus(nextStatus)}
              >
                Avançar
                <ChevronRight />
              </Button>
            </div>
          )}

          {notifyMessage !== null && order.customer?.whatsapp ? (
            <div className="space-y-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm dark:border-green-900 dark:bg-green-950/40">
              <p className="font-medium">
                Avisar o cliente: {STATUS_LABEL.get(status)}
              </p>
              <Textarea
                value={notifyMessage}
                onChange={(e) => setNotifyMessage(e.target.value)}
                rows={4}
                className="bg-background"
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="flex-1 bg-green-600 text-white hover:bg-green-700"
                  nativeButton={false}
                  render={
                    <a
                      href={buildWhatsappLink(
                        order.customer.whatsapp,
                        notifyMessage,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setNotifyMessage(null)}
                    />
                  }
                >
                  <MessageCircle />
                  Enviar pelo WhatsApp
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setNotifyMessage(null)}
                >
                  Agora não
                </Button>
              </div>
            </div>
          ) : null}

          <div className="space-y-1 rounded-lg border p-3 text-sm">
            <div className="flex items-center justify-between">
              <p className="font-medium">{order.customer?.name ?? "Cliente"}</p>
              {detail ? (
                <span className="text-muted-foreground text-xs">
                  {detail.customerOrderCount}{" "}
                  {detail.customerOrderCount === 1 ? "pedido" : "pedidos"} nesta
                  loja
                </span>
              ) : null}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {order.customer?.whatsapp}
              </span>
              {whatsappLink ? (
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary flex items-center gap-1 text-xs font-medium"
                >
                  <MessageCircle className="size-3.5" />
                  Enviar mensagem
                </a>
              ) : null}
            </div>
            {order.fulfillment_type === "delivery" && order.delivery_address ? (
              <p className="text-muted-foreground pt-1">
                {formatAddress(order.delivery_address)}
              </p>
            ) : null}
          </div>

          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <p className="font-medium">Itens do pedido</p>
            {!detail ? (
              <p className="text-muted-foreground text-xs">Carregando...</p>
            ) : detail.items.length === 0 ? (
              <p className="text-muted-foreground text-xs">Nenhum item.</p>
            ) : (
              <ul className="space-y-2">
                {detail.items.map((item, index) => (
                  <li key={index} className="flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.imageUrl ?? "/placeholder-image.svg"}
                      alt=""
                      className="bg-muted size-10 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{item.productName}</p>
                      {item.tinDescription ? (
                        <p className="text-muted-foreground text-xs">
                          {item.tinDescription}
                        </p>
                      ) : null}
                      <p className="text-muted-foreground text-xs">
                        {item.quantity}x {formatBRL(item.unitPriceCents)}
                      </p>
                    </div>
                    <span className="font-medium">
                      {formatBRL(item.subtotalCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <div className="flex items-center justify-between">
              <p className="font-medium">
                Pagamento
                {order.payment_preference
                  ? ` — ${PAYMENT_PREFERENCE_LABEL[order.payment_preference]}`
                  : ""}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={
                  detail?.paymentStatus === "pending" || !detail?.paymentStatus
                    ? "default"
                    : "outline"
                }
                disabled={isPending}
                onClick={() => handleSetPaymentStatus("pending")}
              >
                Pendente
              </Button>
              <Button
                type="button"
                size="sm"
                variant={
                  detail?.paymentStatus === "paid" ? "default" : "outline"
                }
                disabled={isPending}
                onClick={() => handleSetPaymentStatus("paid")}
              >
                Pago
              </Button>
            </div>
            <div className="space-y-1 border-t pt-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <span>{formatBRL(order.subtotal_cents)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Frete</span>
                <span>{formatBRL(order.delivery_fee_cents)}</span>
              </div>
              {order.discount_cents > 0 ? (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Desconto</span>
                  <span className="tabular-nums">
                    −{formatBRL(order.discount_cents)}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between font-semibold">
                <span>Total</span>
                <span className="tabular-nums">
                  {formatBRL(order.total_cents)}
                </span>
              </div>
            </div>

            {status !== "cancelled" ? (
              discountOpen ? (
                <div className="bg-muted/50 space-y-2 rounded-md border p-3">
                  <p className="text-xs font-medium">
                    Novo desconto (substitui o atual)
                  </p>
                  <DiscountField
                    id={`discount-${order.id}`}
                    value={discount}
                    baseCents={grossCents}
                    onChange={setDiscount}
                  />
                  <p className="text-muted-foreground text-xs">
                    Novo total:{" "}
                    <span className="text-foreground font-medium tabular-nums">
                      {formatBRL(
                        grossCents - discountToCents(discount, grossCents),
                      )}
                    </span>
                  </p>
                  {discountError ? (
                    <p className="text-destructive text-xs" role="alert">
                      {discountError}
                    </p>
                  ) : null}
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1"
                      disabled={
                        isPending || discountToCents(discount, grossCents) <= 0
                      }
                      onClick={() =>
                        handleApplyDiscount(
                          discountToCents(discount, grossCents),
                        )
                      }
                    >
                      Aplicar desconto
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setDiscountOpen(false)
                        setDiscount(NO_DISCOUNT)
                        setDiscountError(null)
                      }}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={isPending}
                    onClick={() => setDiscountOpen(true)}
                  >
                    <Percent />
                    {order.discount_cents > 0
                      ? "Alterar desconto"
                      : "Aplicar desconto"}
                  </Button>
                  {order.discount_cents > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      disabled={isPending}
                      onClick={() => handleApplyDiscount(0)}
                    >
                      Remover
                    </Button>
                  ) : null}
                </div>
              )
            ) : null}
          </div>

          <div className="space-y-2 rounded-lg border p-3 text-sm">
            <p className="font-medium">Anotações internas</p>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Registre observações sobre este pedido..."
              rows={2}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={handleSaveNotes}
            >
              Salvar nota
            </Button>
          </div>

          <div className="text-muted-foreground flex items-center justify-between text-xs">
            <span>Criado em {formatDateTime(order.created_at)}</span>
            <span>Atualizado em {formatDateTime(order.updated_at)}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!detail || status === "cancelled"}
              onClick={() => setEditOpen(true)}
            >
              <Pencil />
              Editar pedido
            </Button>
            <Button
              type="button"
              onClick={() =>
                window.open(`/imprimir/pedido/${order.id}`, "_blank")
              }
            >
              <Printer />
              Imprimir pedido
            </Button>
          </div>

          {editOpen && detail ? (
            <EditOrderDialog
              order={order}
              items={detail.items}
              products={products}
              deliveryZones={deliveryZones}
              storeCity={storeCity}
              storeState={storeState}
              open={editOpen}
              onOpenChange={setEditOpen}
              onSaved={() => {
                void loadDetail()
                router.refresh()
              }}
            />
          ) : null}

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={handleCopyLink}
            >
              <Copy />
              {copied ? "Copiado!" : "Copiar link do pedido"}
            </Button>
            <Button
              type="button"
              variant="outline"
              nativeButton={false}
              render={<Link href={trackingPath} target="_blank" />}
            >
              Ver
            </Button>
          </div>

          {status !== "cancelled" ? (
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    className="text-destructive w-full"
                    disabled={isPending}
                  />
                }
              >
                <XCircle />
                Cancelar pedido
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Cancelar este pedido?</AlertDialogTitle>
                  <AlertDialogDescription>
                    O pedido #{order.order_number} vai para a coluna Cancelados
                    e deixa de contar nas vendas e relatórios. Ele continua no
                    histórico e pode ser reaberto depois.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Voltar</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive hover:bg-destructive/90 text-white"
                    onClick={() => changeStatus("cancelled")}
                  >
                    Cancelar pedido
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}

          <AlertDialog>
            <AlertDialogTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive w-full"
                />
              }
            >
              <Trash2 />
              Excluir pedido
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir este pedido?</AlertDialogTitle>
                <AlertDialogDescription>
                  Essa ação não pode ser desfeita. O pedido #
                  {order.order_number} será removido permanentemente.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive hover:bg-destructive/90 text-white"
                  onClick={handleDelete}
                >
                  Excluir
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </DialogContent>
    </Dialog>
  )
}
