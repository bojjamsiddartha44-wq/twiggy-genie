import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import {
  ALLERGEN_LABELS,
  type AllergenKey,
  type CartItem,
  type OrderConfirmation,
  type OrderRecord,
  type UserProfile,
} from '../types';
import {
  FREE_DELIVERY_THRESHOLD,
  HIGH_VALUE_ORDER_THRESHOLD,
  calculateCartTotals,
  findAllergenConflicts,
  formatMoney,
  parseCoordinates,
} from '../utils/dietary';

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  user: UserProfile | null;
  selectedAllergens: AllergenKey[];
  onClose: () => void;
  onUpdateQty: (menuItemId: string, quantity: number) => void;
  onClearCart: () => void;
  onRequireAuth: () => void;
  onOrderPlaced: (order: OrderRecord) => void;
}

export function CartDrawer({
  isOpen,
  items,
  user,
  selectedAllergens,
  onClose,
  onUpdateQty,
  onClearCart,
  onRequireAuth,
  onOrderPlaced,
}: CartDrawerProps) {
  const [customerName, setCustomerName] = useState(user?.name ?? '');
  const [contactPhone, setContactPhone] = useState(user?.phone ?? '');
  const [deliveryAddress, setDeliveryAddress] = useState(user?.defaultAddress ?? '');
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'card_demo'>('cod');
  const [dietaryNotes, setDietaryNotes] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [allergenAck, setAllergenAck] = useState(false);
  const [pendingHighValue, setPendingHighValue] = useState<{
    confirmation: OrderConfirmation;
    userLat?: number;
    userLng?: number;
  } | null>(null);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.name);
      setContactPhone((prev) => prev || user.phone);
      setDeliveryAddress((prev) => prev || user.defaultAddress);
    }
  }, [user]);

  useEffect(() => {
    setPendingHighValue(null);
    setAllergenAck(false);
  }, [items.length, isOpen]);

  if (!isOpen) return null;

  const totals = calculateCartTotals(items);
  const progressPct = Math.min(
    100,
    Math.round((totals.subtotal / FREE_DELIVERY_THRESHOLD) * 100)
  );

  const conflictingItems = items.filter(
    (item) => findAllergenConflicts(item.allergens, selectedAllergens).length > 0
  );

  const isHighValue = totals.total > HIGH_VALUE_ORDER_THRESHOLD;
  const exceedsUserBudget = Boolean(
    user?.maxBudgetInr && totals.total > user.maxBudgetInr
  );

  async function finalizeOrder(
    confirmation: OrderConfirmation,
    userLat: number | undefined,
    userLng: number | undefined,
    highValueConfirmed: boolean
  ) {
    const { order } = await api.placeOrder({
      customerName,
      contactPhone,
      deliveryAddress,
      paymentMethod,
      dietaryNotes,
      allergens: selectedAllergens,
      userLat,
      userLng,
      confirmationId: confirmation.confirmationId,
      confirmAllergenOverride: conflictingItems.length > 0 && allergenAck,
      highValueConfirmed,
    });
    setDietaryNotes('');
    setPendingHighValue(null);
    setAllergenAck(false);
    onOrderPlaced(order);
  }

  async function handleCheckout(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!user) {
      onRequireAuth();
      return;
    }

    if (conflictingItems.length > 0 && !allergenAck) {
      setError('Please acknowledge the allergen alert checkbox or remove conflicting items.');
      return;
    }

    setSubmitting(true);
    const { userLat, userLng } = parseCoordinates(latInput, lngInput);
    try {
      const { confirmation } = await api.confirmOrder({
        contactPhone,
        deliveryAddress,
        paymentMethod,
        dietaryNotes,
        userLat,
        userLng,
        confirmAllergenOverride: conflictingItems.length > 0 && allergenAck,
      });

      if (confirmation.requiresHighValueConfirmation) {
        setPendingHighValue({ confirmation, userLat, userLng });
        return;
      }

      await finalizeOrder(confirmation, userLat, userLng, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmHighValue() {
    if (!pendingHighValue) return;
    setError('');
    setSubmitting(true);
    try {
      await finalizeOrder(
        pendingHighValue.confirmation,
        pendingHighValue.userLat,
        pendingHighValue.userLng,
        true
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm high-value order.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-surface border-l border-line flex flex-col animate-drawer-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-line flex items-center justify-between">
          <div>
            <h2 id="cart-drawer-title" className="font-serif text-xl font-semibold text-ink">
              Your Bag
            </h2>
            <p className="text-xs text-ink-muted tabular-nums">
              {items.reduce((sum, i) => sum + i.quantity, 0)} item(s) selected
            </p>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                aria-label="Clear bag"
                className="p-2 rounded-lg text-ink-muted hover:text-amber-warn hover:bg-canvas transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bag drawer"
              className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-canvas transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {items.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag
                className="w-10 h-10 text-ink-muted/40 mx-auto"
                aria-hidden="true"
              />
              <p className="font-serif text-xl font-semibold text-ink">
                Your bag is empty
              </p>
              <p className="text-sm text-ink-muted max-w-xs mx-auto">
                Explore vegetarian and Jain dishes or ask Genie AI to build a meal within your budget.
              </p>
            </div>
          ) : (
            <>
              {/* Free delivery threshold */}
              <div className="space-y-2">
                <p className="text-xs text-ink-muted">
                  {totals.freeDeliveryRemaining > 0 ? (
                    <>
                      Add{' '}
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {formatMoney(totals.freeDeliveryRemaining)}
                      </span>{' '}
                      more for free delivery.
                    </>
                  ) : (
                    <span className="text-forest font-medium">
                      Free delivery unlocked on this order.
                    </span>
                  )}
                </p>
                <div className="h-1.5 rounded-full bg-canvas overflow-hidden">
                  <div
                    className="h-full bg-forest transition-transform origin-left"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {conflictingItems.length > 0 && (
                <div className="space-y-2 p-3.5 rounded-lg bg-amber-soft text-amber-warn text-xs">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="w-4 h-4 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>
                      Allergen review: <strong>{conflictingItems.length}</strong> item(s) in your bag overlap with your excluded allergens. Please remove or confirm before checkout.
                    </span>
                  </div>
                  <label className="flex items-center gap-2 pt-1 cursor-pointer text-ink">
                    <input
                      type="checkbox"
                      checked={allergenAck}
                      onChange={(e) => setAllergenAck(e.target.checked)}
                      className="rounded border-amber-warn accent-amber-warn"
                    />
                    <span>I acknowledge these allergens and still want to order.</span>
                  </label>
                </div>
              )}

              {(isHighValue || exceedsUserBudget) && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-soft text-amber-warn text-xs">
                  <AlertTriangle
                    className="w-4 h-4 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    {isHighValue && (
                      <>
                        Orders above{' '}
                        <strong className="font-mono">
                          {formatMoney(HIGH_VALUE_ORDER_THRESHOLD)}
                        </strong>{' '}
                        require an extra confirmation step before placement.{' '}
                      </>
                    )}
                    {exceedsUserBudget && user?.maxBudgetInr && (
                      <>
                        This total exceeds your saved budget cap of{' '}
                        <strong className="font-mono">
                          {formatMoney(user.maxBudgetInr)}
                        </strong>
                        .
                      </>
                    )}
                  </span>
                </div>
              )}

              {/* Itemized list */}
              <div className="divide-y divide-line border-y border-line">
                {items.map((item) => {
                  const conflicts = findAllergenConflicts(
                    item.allergens,
                    selectedAllergens
                  );
                  return (
                    <div key={item.menuItemId} className="py-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-ink">
                            {item.name}
                          </h3>
                          <p className="text-xs text-ink-muted mt-0.5">
                            {item.restaurantName}
                            {item.isJain ? ' · Jain' : item.vegType === 'veg' ? ' · Veg' : item.vegType === 'egg' ? ' · Egg' : ''}
                          </p>
                          {conflicts.length > 0 && (
                            <p className="text-xs text-amber-warn mt-1">
                              Contains {conflicts.map((a) => ALLERGEN_LABELS[a]).join(', ')}
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-sm font-medium text-ink tabular-nums shrink-0">
                          {formatMoney(item.price * item.quantity)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div className="inline-flex items-center gap-1.5 border border-line rounded-lg px-1 py-0.5">
                          <button
                            type="button"
                            aria-label={`Decrease quantity for ${item.name}`}
                            onClick={() => onUpdateQty(item.menuItemId, item.quantity - 1)}
                            className="w-7 h-7 flex items-center justify-center rounded text-ink hover:bg-canvas cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <span className="w-6 text-center text-sm font-medium tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${item.name}`}
                            onClick={() => onUpdateQty(item.menuItemId, item.quantity + 1)}
                            className="w-7 h-7 flex items-center justify-center rounded text-ink hover:bg-canvas cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.menuItemId, 0)}
                          className="text-xs text-ink-muted hover:text-amber-warn underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Delivery & Payment Form */}
              <form id="checkout-form" onSubmit={handleCheckout} className="space-y-4">
                <h3 className="font-serif text-lg font-semibold text-ink">
                  Delivery details
                </h3>

                {!user && (
                  <div className="p-3.5 rounded-lg bg-forest-soft text-forest text-xs flex items-center justify-between gap-3">
                    <span>Sign in to confirm and track your order.</span>
                    <button
                      type="button"
                      onClick={onRequireAuth}
                      className="font-semibold underline whitespace-nowrap cursor-pointer"
                    >
                      Sign in
                    </button>
                  </div>
                )}

                <div>
                  <label htmlFor="checkout-name" className="block text-xs font-medium text-ink mb-1">
                    Full name
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Meera Sharma"
                    className="w-full px-3 py-2 rounded-lg border border-line text-sm text-ink focus:outline-none focus:border-forest"
                  />
                </div>

                <div>
                  <label htmlFor="checkout-phone" className="block text-xs font-medium text-ink mb-1">
                    Phone number
                  </label>
                  <input
                    id="checkout-phone"
                    type="tel"
                    required
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 rounded-lg border border-line text-sm text-ink focus:outline-none focus:border-forest"
                  />
                </div>

                <div>
                  <label htmlFor="checkout-address" className="block text-xs font-medium text-ink mb-1">
                    Delivery address
                  </label>
                  <textarea
                    id="checkout-address"
                    rows={2}
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Street, apartment, landmark"
                    className="w-full px-3 py-2 rounded-lg border border-line text-sm text-ink focus:outline-none focus:border-forest resize-none"
                  />
                </div>

                <div>
                  <label htmlFor="checkout-notes" className="block text-xs font-medium text-ink mb-1">
                    Dietary or kitchen notes (optional)
                  </label>
                  <input
                    id="checkout-notes"
                    type="text"
                    value={dietaryNotes}
                    onChange={(e) => setDietaryNotes(e.target.value)}
                    placeholder="e.g. Strictly Jain, separate utensils"
                    className="w-full px-3 py-2 rounded-lg border border-line text-sm text-ink focus:outline-none focus:border-forest"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-ink">
                      Coordinates for exact ETA (optional)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!navigator.geolocation) return;
                        navigator.geolocation.getCurrentPosition(
                          (pos) => {
                            setLatInput(pos.coords.latitude.toFixed(5));
                            setLngInput(pos.coords.longitude.toFixed(5));
                          },
                          () => {}
                        );
                      }}
                      className="text-[11px] font-medium text-forest hover:underline cursor-pointer"
                    >
                      Use current location
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      id="checkout-lat"
                      aria-label="Delivery latitude"
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      value={latInput}
                      onChange={(e) => setLatInput(e.target.value)}
                      placeholder="Lat (e.g. 12.9716)"
                      className="w-full px-3 py-2 rounded-lg border border-line text-xs text-ink font-mono focus:outline-none focus:border-forest"
                    />
                    <input
                      id="checkout-lng"
                      aria-label="Delivery longitude"
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      value={lngInput}
                      onChange={(e) => setLngInput(e.target.value)}
                      placeholder="Lng (e.g. 77.5946)"
                      className="w-full px-3 py-2 rounded-lg border border-line text-xs text-ink font-mono focus:outline-none focus:border-forest"
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-ink mb-1.5">Payment method</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cod')}
                      className={`py-2 px-3 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                        paymentMethod === 'cod'
                          ? 'bg-forest-soft border-forest text-forest'
                          : 'border-line text-ink-muted hover:text-ink'
                      }`}
                    >
                      Cash on Delivery
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('card_demo')}
                      className={`py-2 px-3 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                        paymentMethod === 'card_demo'
                          ? 'bg-forest-soft border-forest text-forest'
                          : 'border-line text-ink-muted hover:text-ink'
                      }`}
                    >
                      Pay Online (Demo)
                    </button>
                  </div>
                </div>

                {error && (
                  <p role="alert" className="text-xs text-amber-warn bg-amber-soft px-3 py-2 rounded-lg">
                    {error}
                  </p>
                )}
              </form>
            </>
          )}
        </div>

        {/* Sticky Subtotal & Place Order Footer */}
        {items.length > 0 && (
          <div className="px-6 py-4 border-t border-line bg-canvas space-y-3">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-ink-muted">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(totals.subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-ink-muted">
                <span>Delivery</span>
                <span className="font-mono tabular-nums">
                  {totals.deliveryFee === 0
                    ? 'Free'
                    : formatMoney(totals.deliveryFee)}
                </span>
              </div>
              <div className="flex justify-between text-ink-muted">
                <span>GST (5%)</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(totals.tax)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-ink pt-2 border-t border-line">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(totals.total)}
                </span>
              </div>
            </div>

            {pendingHighValue ? (
              <div className="space-y-2.5 p-3.5 rounded-lg bg-amber-soft border border-amber-warn/40">
                <p className="text-xs text-ink leading-relaxed">
                  Please confirm this high-value order of{' '}
                  <strong className="font-mono tabular-nums">
                    {formatMoney(pendingHighValue.confirmation.total)}
                  </strong>{' '}
                  (above{' '}
                  <span className="font-mono">
                    {formatMoney(HIGH_VALUE_ORDER_THRESHOLD)}
                  </span>
                  ). Estimated delivery:{' '}
                  <strong className="tabular-nums">
                    {pendingHighValue.confirmation.etaMinutes} min
                  </strong>
                  .
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setPendingHighValue(null)}
                    className="py-2 px-3 rounded-lg border border-line bg-surface text-xs font-medium text-ink hover:bg-canvas cursor-pointer disabled:opacity-60"
                  >
                    Go back
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirmHighValue}
                    className="py-2 px-3 rounded-lg bg-amber-warn text-white text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
                  >
                    {submitting
                      ? 'Placing...'
                      : `Confirm ${formatMoney(pendingHighValue.confirmation.total)}`}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="submit"
                form="checkout-form"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? 'Preparing confirmation...'
                  : user
                    ? isHighValue
                      ? `Review & Confirm · ${formatMoney(totals.total)}`
                      : `Place Order · ${formatMoney(totals.total)}`
                    : 'Sign in & Place Order'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
