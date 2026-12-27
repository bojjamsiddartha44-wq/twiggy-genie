import { ShieldCheck, X } from 'lucide-react';
import {
  ALLERGEN_LABELS,
  ALL_ALLERGENS,
  type AllergenKey,
  type DietaryFilter,
} from '../types';

interface AllergenModalProps {
  isOpen: boolean;
  selectedAllergens: AllergenKey[];
  dietaryFilter: DietaryFilter;
  hideUnsafeItems: boolean;
  onToggleAllergen: (allergen: AllergenKey) => void;
  onChangeDietary: (dietary: DietaryFilter) => void;
  onToggleHideUnsafe: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

export function AllergenModal({
  isOpen,
  selectedAllergens,
  dietaryFilter,
  hideUnsafeItems,
  onToggleAllergen,
  onChangeDietary,
  onToggleHideUnsafe,
  onClearAll,
  onClose,
}: AllergenModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="allergen-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-surface rounded-xl border border-line p-6 sm:p-8 shadow-xl animate-panel-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h2
              id="allergen-modal-title"
              className="font-serif text-2xl font-semibold text-ink"
            >
              Dietary & Allergen Protection
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              Dishes matching your exclusions are warned or hidden across menus, cart, and Genie AI.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close allergen protection dialog"
            className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-canvas transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-6">
          <div>
            <p className="text-sm font-medium text-ink mb-2">Dietary preference</p>
            <div className="grid grid-cols-4 gap-1 p-1 bg-canvas border border-line rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'veg', label: 'Veg' },
                  { id: 'egg', label: 'Egg' },
                  { id: 'jain', label: 'Jain' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onChangeDietary(option.id)}
                  className={`py-2 px-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    dietaryFilter === option.id
                      ? 'bg-forest text-white'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {dietaryFilter === 'jain' && (
              <p className="text-xs text-forest mt-2">
                Showing dishes tagged Jain-friendly (vegetarian, no onion, no garlic, no root vegetables).
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-medium text-ink">Exclude allergens</p>
              {selectedAllergens.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="text-xs text-ink-muted hover:text-ink underline cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {ALL_ALLERGENS.map((allergen) => {
                const active = selectedAllergens.includes(allergen);
                return (
                  <button
                    key={allergen}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onToggleAllergen(allergen)}
                    className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-soft border-amber-warn text-amber-warn'
                        : 'bg-surface border-line text-ink hover:bg-canvas'
                    }`}
                  >
                    <span>{ALLERGEN_LABELS[allergen]}</span>
                    {active && <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 border-t border-line pt-4 cursor-pointer">
            <div>
              <span className="block text-sm font-medium text-ink">
                Hide unsafe dishes completely
              </span>
              <span className="block text-xs text-ink-muted">
                When off, unsafe dishes remain visible with a clear allergen warning banner.
              </span>
            </div>
            <input
              type="checkbox"
              checked={hideUnsafeItems}
              onChange={onToggleHideUnsafe}
              className="w-4 h-4 accent-forest cursor-pointer"
            />
          </label>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover transition-colors cursor-pointer"
          >
            Save & Apply
          </button>
        </div>
      </div>
    </div>
  );
}
