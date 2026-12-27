import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  UtensilsCrossed,
} from 'lucide-react';
import {
  ALLERGEN_LABELS,
  type AllergenKey,
  type CartItem,
  type DietaryFilter,
  type MenuItem,
  type RestaurantWithMenu,
  type VegType,
} from '../types';
import {
  filterMenuItems,
  findAllergenConflicts,
  formatMoney,
  formatPriceBand,
  formatSpiceLevel,
  formatVegType,
} from '../utils/dietary';

interface RestaurantMenuViewProps {
  restaurant: RestaurantWithMenu;
  loading: boolean;
  dietaryFilter: DietaryFilter;
  selectedAllergens: AllergenKey[];
  hideUnsafeItems: boolean;
  cartItems: CartItem[];
  onBack: () => void;
  onDietaryChange: (dietary: DietaryFilter) => void;
  onOpenAllergens: () => void;
  onAddItem: (
    item: MenuItem,
    instructions?: string,
    confirmAllergenOverride?: boolean
  ) => void;
  onUpdateQty: (menuItemId: string, quantity: number) => void;
}

export function RestaurantMenuView({
  restaurant,
  loading,
  dietaryFilter,
  selectedAllergens,
  hideUnsafeItems,
  cartItems,
  onBack,
  onDietaryChange,
  onOpenAllergens,
  onAddItem,
  onUpdateQty,
}: RestaurantMenuViewProps) {
  const [vegTab, setVegTab] = useState<'all' | VegType>('all');
  const [maxSpice, setMaxSpice] = useState<number>(5);
  const [pendingWarningItem, setPendingWarningItem] = useState<{
    item: MenuItem;
    conflicts: AllergenKey[];
  } | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const filteredItems = useMemo(
    () =>
      filterMenuItems(
        restaurant.menu,
        dietaryFilter,
        selectedAllergens,
        hideUnsafeItems,
        vegTab,
        maxSpice
      ),
    [
      restaurant.menu,
      dietaryFilter,
      selectedAllergens,
      hideUnsafeItems,
      vegTab,
      maxSpice,
    ]
  );

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cartItems) {
      map.set(item.menuItemId, item.quantity);
    }
    return map;
  }, [cartItems]);

  function handleAddClick(item: MenuItem) {
    if (!restaurant.isOpen) return;
    const conflicts = findAllergenConflicts(item.allergens, selectedAllergens);
    if (conflicts.length > 0) {
      setPendingWarningItem({ item, conflicts });
      return;
    }
    onAddItem(item);
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-ink-muted">
        Loading menu...
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back to restaurants
      </button>

      {/* Closed Restaurant Warning Banner */}
      {!restaurant.isOpen && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl bg-amber-soft border border-amber-warn/50 text-amber-warn"
        >
          <Ban className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold">
              {restaurant.name} is currently closed
            </p>
            <p className="text-xs mt-0.5">
              You can browse the full menu, but ordering is disabled until open hours ({restaurant.openHours}).
            </p>
          </div>
        </div>
      )}

      {/* Restaurant Overview Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch border-b border-line pb-8">
        <div className="lg:col-span-5 rounded-xl overflow-hidden bg-forest-soft aspect-[4/3] lg:aspect-auto lg:min-h-[260px] border border-line">
          {!imgFailed ? (
            <img
              src={restaurant.imageUrl}
              alt={`${restaurant.name} signature dish`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={`w-full h-full object-cover ${restaurant.imageFocus} ${!restaurant.isOpen ? 'grayscale opacity-75' : ''}`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-forest">
              <UtensilsCrossed className="w-10 h-10 mb-2" aria-hidden="true" />
              <span className="font-serif text-lg font-semibold">
                {restaurant.name}
              </span>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 flex flex-col justify-center space-y-3">
          <p className="text-xs text-ink-muted tabular-nums">
            <span className="font-mono">{restaurant.id}</span>
            <span aria-hidden="true"> · </span>
            {restaurant.cuisine}
            <span aria-hidden="true"> · </span>
            {restaurant.city}
            <span aria-hidden="true"> · </span>
            {restaurant.rating.toFixed(1)} rating
            <span aria-hidden="true"> · </span>
            {formatPriceBand(restaurant.priceBand)}
            <span aria-hidden="true"> · </span>
            Est. {restaurant.deliveryMinutes} min
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-ink">
            {restaurant.name}
          </h1>
          <p className="text-sm sm:text-base text-ink-muted leading-relaxed max-w-2xl">
            {restaurant.description}
          </p>
          <div className="text-sm text-ink-muted flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Clock className="w-4 h-4 text-ink-muted" aria-hidden="true" />
              Hours: {restaurant.openHours}
            </span>
            <span className={`whitespace-nowrap ${restaurant.isOpen ? 'text-forest font-medium' : 'text-amber-warn font-medium'}`}>
              {restaurant.isOpen ? 'Open for orders' : 'Closed — browsing only'}
            </span>
            <span className="tabular-nums whitespace-nowrap">{restaurant.menuCount} dishes</span>
            {restaurant.jainCount > 0 && (
              <span className="text-forest font-medium tabular-nums whitespace-nowrap">
                {restaurant.jainCount} Jain options
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3">
            <div
              role="group"
              aria-label="Menu dietary filter"
              className="inline-flex items-center p-1 bg-surface border border-line rounded-lg"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'veg', label: 'Veg' },
                  { id: 'egg', label: 'Egg' },
                  { id: 'jain', label: 'Jain' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={dietaryFilter === tab.id}
                  onClick={() => onDietaryChange(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    dietaryFilter === tab.id
                      ? 'bg-forest text-white'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onOpenAllergens}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                selectedAllergens.length > 0
                  ? 'bg-amber-soft border-amber-warn text-amber-warn'
                  : 'bg-surface border-line text-ink hover:bg-canvas'
              }`}
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              Allergen protection
              {selectedAllergens.length > 0 ? ` (${selectedAllergens.length})` : ''}
            </button>
          </div>
        </div>
      </section>

      {/* Veg Type & Spice Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              { id: 'all', label: 'All Dishes' },
              { id: 'veg', label: 'Vegetarian' },
              { id: 'egg', label: 'Egg' },
              { id: 'nonveg', label: 'Non-Veg' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setVegTab(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                vegTab === tab.id
                  ? 'bg-ink text-white'
                  : 'bg-surface border border-line text-ink-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
          <span>Max spice</span>
          <select
            value={maxSpice}
            onChange={(e) => setMaxSpice(Number(e.target.value))}
            aria-label="Maximum spice level"
            className="px-3 py-1.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest cursor-pointer"
          >
            <option value={5}>Any spice (0–5)</option>
            <option value={3}>Up to Medium (0–3)</option>
            <option value={2}>Mild / Light (0–2)</option>
            <option value={1}>Very mild (0–1)</option>
          </select>
        </label>
      </div>

      {/* Menu items grid */}
      {filteredItems.length === 0 ? (
        <div className="border border-line rounded-xl bg-surface p-10 text-center space-y-2">
          <p className="font-serif text-xl font-semibold text-ink">
            No dishes match your active filters
          </p>
          <p className="text-sm text-ink-muted">
            Switch dietary mode to All or relax the spice/allergen filters to see more dishes.
          </p>
          <button
            type="button"
            onClick={() => {
              onDietaryChange('all');
              setVegTab('all');
              setMaxSpice(5);
            }}
            className="mt-3 px-4 py-2 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover cursor-pointer"
          >
            Show full menu
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredItems.map((item) => {
            const conflicts = findAllergenConflicts(
              item.allergens,
              selectedAllergens
            );
            const qty = cartQtyMap.get(item.id) ?? 0;

            return (
              <article
                key={item.id}
                className={`flex flex-col justify-between p-5 rounded-xl border bg-surface transition-colors ${
                  conflicts.length > 0
                    ? 'border-amber-warn/70 bg-amber-soft/30'
                    : 'border-line'
                }`}
              >
                <div className="space-y-2">
                  <p className="text-xs text-ink-muted tabular-nums">
                    <span className="font-mono">{item.id}</span>
                    <span aria-hidden="true"> · </span>
                    <span
                      className={
                        item.vegType === 'veg'
                          ? 'text-forest font-medium'
                          : 'text-ink-muted'
                      }
                    >
                      {formatVegType(item.vegType)}
                    </span>
                    {item.isJain && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="text-forest font-medium">Jain</span>
                      </>
                    )}
                    <span aria-hidden="true"> · </span>
                    <span>
                      Spice {item.spiceLevel}/5 ({formatSpiceLevel(item.spiceLevel)})
                    </span>
                  </p>

                  <div className="flex items-start justify-between gap-4">
                    <h3 className="font-serif text-lg font-semibold text-ink">
                      {item.name}
                    </h3>
                    <span className="font-mono text-sm font-semibold text-ink tabular-nums shrink-0">
                      {formatMoney(item.price)}
                    </span>
                  </div>

                  {item.allergens.length > 0 ? (
                    <p className="text-xs text-ink-muted pt-1">
                      Contains: {item.allergens.map((a) => ALLERGEN_LABELS[a]).join(', ')}
                    </p>
                  ) : (
                    <p className="text-xs text-forest pt-1">
                      Free of all 7 tracked allergens
                    </p>
                  )}

                  {conflicts.length > 0 && (
                    <div className="flex items-start gap-2 text-xs text-amber-warn bg-amber-soft px-3 py-2 rounded-lg mt-2">
                      <AlertTriangle
                        className="w-4 h-4 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        Allergen alert: contains{' '}
                        <strong className="font-semibold">
                          {conflicts.map((a) => ALLERGEN_LABELS[a]).join(', ')}
                        </strong>
                        .
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-4 mt-5 pt-4 border-t border-line">
                  <span className="text-xs text-ink-muted tabular-nums">
                    {item.prepMinutes} min prep · {item.rating.toFixed(1)} rating
                  </span>

                  {!restaurant.isOpen ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-canvas text-ink-muted border border-line cursor-not-allowed whitespace-nowrap"
                    >
                      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                      Closed
                    </button>
                  ) : qty > 0 ? (
                    <div className="inline-flex items-center gap-2 border border-forest rounded-lg bg-forest-soft px-1 py-1">
                      <button
                        type="button"
                        aria-label={`Remove one ${item.name}`}
                        onClick={() => onUpdateQty(item.id, qty - 1)}
                        className="w-7 h-7 flex items-center justify-center rounded-md text-forest hover:bg-surface transition-colors cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <span className="w-6 text-center text-sm font-semibold text-forest tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Add one more ${item.name}`}
                        onClick={() => handleAddClick(item)}
                        className="w-7 h-7 flex items-center justify-center rounded-md text-forest hover:bg-surface transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleAddClick(item)}
                      aria-label={`Add ${item.name} (${item.id}) to bag`}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        conflicts.length > 0
                          ? 'border border-amber-warn text-amber-warn hover:bg-amber-soft'
                          : 'bg-forest text-white hover:bg-forest-hover'
                      }`}
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      {conflicts.length > 0 ? 'Add with alert' : 'Add to bag'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Allergen Warning Confirmation Modal */}
      {pendingWarningItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="allergen-warn-title"
          onClick={() => setPendingWarningItem(null)}
        >
          <div
            className="w-full max-w-md bg-surface rounded-xl border border-amber-warn/50 p-6 shadow-xl animate-panel-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 mb-4">
              <AlertTriangle
                className="w-5 h-5 text-amber-warn shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h3
                  id="allergen-warn-title"
                  className="font-serif text-xl font-semibold text-ink"
                >
                  Allergen Warning
                </h3>
                <p className="text-sm text-ink-muted mt-1">
                  <strong>{pendingWarningItem.item.name}</strong> ({pendingWarningItem.item.id}) contains{' '}
                  <strong>
                    {pendingWarningItem.conflicts
                      .map((a) => ALLERGEN_LABELS[a])
                      .join(', ')}
                  </strong>
                  , which is in your allergen protection list.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={() => setPendingWarningItem(null)}
                className="px-4 py-2 rounded-lg border border-line text-sm font-medium text-ink hover:bg-canvas cursor-pointer"
              >
                Keep safe & cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddItem(
                    pendingWarningItem.item,
                    `Customer acknowledged allergen: ${pendingWarningItem.conflicts.join(', ')}`,
                    true
                  );
                  setPendingWarningItem(null);
                }}
                className="px-4 py-2 rounded-lg bg-amber-warn text-white text-sm font-medium hover:opacity-90 cursor-pointer"
              >
                Add anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
