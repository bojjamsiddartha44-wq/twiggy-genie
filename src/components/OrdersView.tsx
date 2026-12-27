import { useState } from 'react';
import { Ban, CheckCircle2, Clock, PackageCheck, RefreshCw } from 'lucide-react';
import {
  ALLERGEN_LABELS,
  ORDER_STEPS,
  type OrderRecord,
  type UserProfile,
} from '../types';
import {
  formatMoney,
  getNextOrderStatus,
  getOrderStepIndex,
} from '../utils/dietary';

interface OrdersViewProps {
  user: UserProfile | null;
  orders: OrderRecord[];
  recentOrderId: string | null;
  loading: boolean;
  onOpenAuth: () => void;
  onBrowseRestaurants: () => void;
  onAdvanceOrder: (orderId: string) => void;
  onCancelOrder: (orderId: string, reason?: string) => void;
  onRefresh: () => void;
}

export function OrdersView({
  user,
  orders,
  recentOrderId,
  loading,
  onOpenAuth,
  onBrowseRestaurants,
  onAdvanceOrder,
  onCancelOrder,
  onRefresh,
}: OrdersViewProps) {
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  if (!user) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <PackageCheck className="w-10 h-10 text-ink-muted/50 mx-auto" aria-hidden="true" />
        <h1 className="font-serif text-3xl font-semibold text-ink">
          Track your orders
        </h1>
        <p className="text-sm text-ink-muted leading-relaxed">
          Sign in or create an account to view order confirmations, receipts, and live delivery status.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-5 py-2.5 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover cursor-pointer"
        >
          Sign in to view orders
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-ink">
            Orders & Tracking
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Live confirmation receipts and preparation timelines for {user.name}.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-line bg-surface text-sm font-medium text-ink hover:bg-canvas transition-colors self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-ink-muted py-12 text-center">Loading your orders...</p>
      ) : orders.length === 0 ? (
        <div className="border border-line rounded-xl bg-surface p-12 text-center space-y-3">
          <p className="font-serif text-xl font-semibold text-ink">
            No orders yet
          </p>
          <p className="text-sm text-ink-muted max-w-sm mx-auto">
            Your confirmed meals and live tracking updates will appear here right after checkout.
          </p>
          <button
            type="button"
            onClick={onBrowseRestaurants}
            className="mt-2 px-4 py-2.5 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover cursor-pointer"
          >
            Browse restaurants
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {orders.map((order) => {
            const activeIdx = getOrderStepIndex(order.status);
            const nextStatus = getNextOrderStatus(order.status);
            const isCancelled = order.status === 'cancelled';
            const canCancel =
              order.status === 'confirmed' || order.status === 'preparing';
            const isRecent = recentOrderId === order.id && !isCancelled;

            return (
              <article
                key={order.id}
                className={`rounded-xl border bg-surface p-6 space-y-6 ${
                  isRecent ? 'border-forest' : 'border-line'
                }`}
              >
                {isRecent && (
                  <div className="flex items-center gap-2 text-sm text-forest bg-forest-soft px-4 py-2.5 rounded-lg">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Order <strong>{order.orderNumber}</strong> confirmed — sent to {order.restaurantName}.
                    </span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-xs text-ink-muted">
                      {order.orderNumber}
                      <span aria-hidden="true"> · </span>
                      {new Date(order.createdAt).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </p>
                    <h2 className="font-serif text-2xl font-semibold text-ink mt-1">
                      {order.restaurantName}
                    </h2>
                    <p className="text-sm text-ink-muted mt-1">
                      Delivering to {order.deliveryAddress}
                    </p>
                  </div>

                  <div className="sm:text-right space-y-1">
                    <p className="font-mono text-lg font-semibold text-ink tabular-nums">
                      {formatMoney(order.total)}
                    </p>
                    <p className="text-xs text-ink-muted flex sm:justify-end items-center gap-1">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {isCancelled
                        ? 'Cancelled'
                        : order.status === 'delivered'
                          ? 'Delivered'
                          : `Est. ${order.etaMinutes} min`}
                    </p>
                  </div>
                </div>

                {/* Live 4-step Tracking Timeline or Cancelled Banner */}
                {isCancelled ? (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-soft text-amber-warn text-xs border border-amber-warn/30">
                    <Ban className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">This order was cancelled</p>
                      <p className="mt-0.5">
                        {order.cancelReason || 'Cancelled by customer'}
                        {order.cancelledAt
                          ? ` · ${new Date(order.cancelledAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}`
                          : ''}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2 border-t border-line">
                    {ORDER_STEPS.map((step, idx) => {
                      const completed = idx <= activeIdx;
                      const current = idx === activeIdx;
                      return (
                        <div key={step.key} className="space-y-1.5">
                          <div
                            className={`h-1.5 rounded-full ${
                              completed ? 'bg-forest' : 'bg-line'
                            }`}
                          />
                          <p
                            className={`text-xs font-semibold ${
                              current
                                ? 'text-forest'
                                : completed
                                  ? 'text-ink'
                                  : 'text-ink-muted'
                            }`}
                          >
                            {idx + 1}. {step.label}
                          </p>
                          <p className="text-xs text-ink-muted leading-snug">
                            {step.description}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Receipt Summary */}
                <div className="pt-4 border-t border-line flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1 text-sm">
                    <p className="text-ink">
                      {order.items
                        .map((it) => `${it.quantity}× ${it.name}`)
                        .join(', ')}
                    </p>
                    <p className="text-xs text-ink-muted">
                      Payment:{' '}
                      {order.paymentMethod === 'cod'
                        ? 'Cash on Delivery'
                        : 'Online Card (Demo)'}
                      {order.allergenSnapshot.length > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          Allergen guard:{' '}
                          {order.allergenSnapshot
                            .map((a) => ALLERGEN_LABELS[a])
                            .join(', ')}
                        </>
                      )}
                      {order.dietaryNotes && (
                        <>
                          <span aria-hidden="true"> · </span>
                          Note: {order.dietaryNotes}
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
                    {canCancel && confirmCancelId === order.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onCancelOrder(order.id, 'Cancelled by customer');
                            setConfirmCancelId(null);
                          }}
                          className="px-3 py-2 rounded-lg bg-amber-warn text-white text-xs font-medium hover:opacity-90 whitespace-nowrap cursor-pointer"
                        >
                          Confirm cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(null)}
                          className="px-3 py-2 rounded-lg border border-line text-ink-muted text-xs font-medium hover:text-ink whitespace-nowrap cursor-pointer"
                        >
                          Keep order
                        </button>
                      </>
                    ) : (
                      <>
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(order.id)}
                            className="px-3.5 py-2 rounded-lg border border-amber-warn/60 text-amber-warn text-xs font-medium hover:bg-amber-soft transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Cancel order
                          </button>
                        )}
                        {nextStatus && (
                          <button
                            type="button"
                            onClick={() => onAdvanceOrder(order.id)}
                            className="px-4 py-2 rounded-lg border border-forest text-forest text-xs font-medium hover:bg-forest-soft transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Simulate next stage
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
