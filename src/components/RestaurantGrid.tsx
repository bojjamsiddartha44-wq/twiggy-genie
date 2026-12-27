import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Ban,
  MessageSquare,
  Search,
  ShieldCheck,
  UtensilsCrossed,
} from 'lucide-react';
import {
  ALLERGEN_LABELS,
  type AllergenKey,
  type DietaryFilter,
  type Restaurant,
} from '../types';
import { formatPriceBand } from '../utils/dietary';

interface RestaurantGridProps {
  restaurants: Restaurant[];
  total: number;
  cities: string[];
  cuisines: string[];
  loading: boolean;
  error: string;
  searchQuery: string;
  selectedCity: string;
  selectedCuisine: string;
  openOnly: boolean;
  maxPriceBand: number;
  minRating: number;
  maxDeliveryMinutes: number;
  dietaryFilter: DietaryFilter;
  selectedAllergens: AllergenKey[];
  onSearchChange: (q: string) => void;
  onCityChange: (city: string) => void;
  onCuisineChange: (cuisine: string) => void;
  onToggleOpenOnly: () => void;
  onMaxPriceBandChange: (band: number) => void;
  onMinRatingChange: (rating: number) => void;
  onMaxDeliveryMinutesChange: (minutes: number) => void;
  onDietaryChange: (dietary: DietaryFilter) => void;
  onResetFilters: () => void;
  onOpenAllergens: () => void;
  onOpenChat: (initialPrompt?: string) => void;
  onSelectRestaurant: (restaurant: Restaurant) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_culinary_spread_1798193106032.jpg';
const PAGE_SIZE = 18;

function RestaurantCardImage({ restaurant }: { restaurant: Restaurant }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-forest-soft text-forest p-6 text-center">
        <UtensilsCrossed className="w-8 h-8 mb-2" aria-hidden="true" />
        <span className="font-serif text-lg font-semibold">{restaurant.name}</span>
      </div>
    );
  }

  return (
    <img
      src={restaurant.imageUrl}
      alt={`${restaurant.name} — ${restaurant.cuisine}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full object-cover ${restaurant.imageFocus} transition-transform duration-300 ${
        !restaurant.isOpen
          ? 'grayscale opacity-70'
          : restaurant.imageFocus.includes('scale-')
            ? ''
            : 'group-hover:scale-[1.03]'
      }`}
    />
  );
}

export function RestaurantGrid({
  restaurants,
  total,
  cities,
  cuisines,
  loading,
  error,
  searchQuery,
  selectedCity,
  selectedCuisine,
  openOnly,
  maxPriceBand,
  minRating,
  maxDeliveryMinutes,
  dietaryFilter,
  selectedAllergens,
  onSearchChange,
  onCityChange,
  onCuisineChange,
  onToggleOpenOnly,
  onMaxPriceBandChange,
  onMinRatingChange,
  onMaxDeliveryMinutesChange,
  onDietaryChange,
  onResetFilters,
  onOpenAllergens,
  onOpenChat,
  onSelectRestaurant,
}: RestaurantGridProps) {
  const [heroFailed, setHeroFailed] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [
    searchQuery,
    selectedCity,
    selectedCuisine,
    openOnly,
    maxPriceBand,
    minRating,
    maxDeliveryMinutes,
    dietaryFilter,
  ]);

  const visibleRestaurants = restaurants.slice(0, visibleCount);
  const remaining = Math.max(0, restaurants.length - visibleCount);

  return (
    <div className="space-y-12 sm:space-y-16">
      {/* Editorial Split Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch pt-2 sm:pt-4">
        <div className="lg:col-span-6 flex flex-col justify-center">
          <p className="text-xs font-medium tracking-wide text-forest mb-3">
            120 partner kitchens · 3,000 dishes across 6 Indian cities
          </p>
          <h1 className="font-serif text-[clamp(2.25rem,4vw,3.6rem)] leading-[1.08] font-semibold text-ink [text-wrap:balance]">
            Thoughtful food ordering, guided by what you can eat.
          </h1>
          <p className="text-base sm:text-lg text-ink-muted leading-relaxed mt-5 max-w-xl">
            Explore South Indian, North Indian, Biryani, Healthy, Seafood, and Street Food kitchens across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune with strict Veg, Egg, Jain, and allergen protection.
          </p>

          <div className="flex flex-wrap items-center gap-3 mt-8">
            <button
              type="button"
              onClick={() => onOpenChat()}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover transition-colors cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
              Order with Genie AI
            </button>
            <a
              href="#kitchens"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-line bg-surface text-ink text-sm font-medium hover:bg-canvas transition-colors whitespace-nowrap"
            >
              Browse restaurants
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="lg:col-span-6 relative rounded-xl overflow-hidden bg-forest-soft min-h-[260px] sm:min-h-[340px] lg:min-h-[400px]">
          {!heroFailed ? (
            <img
              src={HERO_IMAGE}
              alt="Overhead table spread of vegetarian bowls, saffron rice, flatbread, and green herb curries"
              referrerPolicy="no-referrer"
              onError={() => setHeroFailed(true)}
              className="w-full h-full object-cover lg:h-full"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-forest text-center">
              <UtensilsCrossed className="w-10 h-10 mb-3" aria-hidden="true" />
              <p className="font-serif text-xl font-semibold">Fresh daily kitchens</p>
            </div>
          )}
        </div>
      </section>

      {/* Search, City, Cuisine, Dietary & Allergen Filter Toolbar */}
      <section id="kitchens" className="space-y-6 scroll-mt-20">
        <div className="border-y border-line py-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="restaurant-search" className="sr-only">
                Search restaurants, cuisines, cities, IDs, or dishes
              </label>
              <input
                id="restaurant-search"
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search biryani, dosa, R001, or restaurant name..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-line bg-surface text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:border-forest"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Interactive Dietary Filter Segmented Control */}
              <div
                role="group"
                aria-label="Dietary filter"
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
                    className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedAllergens.length > 0
                    ? 'bg-amber-soft border-amber-warn text-amber-warn'
                    : 'bg-surface border-line text-ink hover:bg-canvas'
                }`}
              >
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>
                  Allergens
                  {selectedAllergens.length > 0 ? ` (${selectedAllergens.length})` : ''}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
              <span>City</span>
              <select
                value={selectedCity}
                onChange={(e) => onCityChange(e.target.value)}
                aria-label="Filter by city"
                className="px-3 py-1.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest cursor-pointer"
              >
                <option value="All">All Cities</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
              <span>Cuisine</span>
              <select
                value={selectedCuisine}
                onChange={(e) => onCuisineChange(e.target.value)}
                aria-label="Filter by cuisine"
                className="px-3 py-1.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest cursor-pointer"
              >
                <option value="All">All Cuisines</option>
                {cuisines.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
              <span>Price</span>
              <select
                value={maxPriceBand}
                onChange={(e) => onMaxPriceBandChange(Number(e.target.value))}
                aria-label="Filter by maximum price band"
                className="px-3 py-1.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest cursor-pointer"
              >
                <option value={0}>Any</option>
                <option value={1}>₹ Budget</option>
                <option value={2}>≤ ₹₹</option>
                <option value={3}>≤ ₹₹₹</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
              <span>Rating</span>
              <select
                value={minRating}
                onChange={(e) => onMinRatingChange(Number(e.target.value))}
                aria-label="Filter by minimum rating"
                className="px-3 py-1.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest cursor-pointer"
              >
                <option value={0}>Any</option>
                <option value={3.5}>3.5+</option>
                <option value={4}>4.0+</option>
                <option value={4.5}>4.5+</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
              <span>ETA</span>
              <select
                value={maxDeliveryMinutes}
                onChange={(e) => onMaxDeliveryMinutesChange(Number(e.target.value))}
                aria-label="Filter by maximum delivery ETA"
                className="px-3 py-1.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest cursor-pointer"
              >
                <option value={0}>Any</option>
                <option value={35}>≤ 35 min</option>
                <option value={45}>≤ 45 min</option>
                <option value={55}>≤ 55 min</option>
              </select>
            </label>

            <button
              type="button"
              aria-pressed={openOnly}
              onClick={onToggleOpenOnly}
              className={`px-3 py-1.5 rounded-lg border text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                openOnly
                  ? 'bg-forest-soft border-forest text-forest'
                  : 'bg-surface border-line text-ink-muted hover:text-ink'
              }`}
            >
              Open now only
            </button>

            {(searchQuery ||
              selectedCity !== 'All' ||
              selectedCuisine !== 'All' ||
              openOnly ||
              maxPriceBand > 0 ||
              minRating > 0 ||
              maxDeliveryMinutes > 0 ||
              dietaryFilter !== 'all') && (
              <button
                type="button"
                onClick={onResetFilters}
                className="text-xs text-ink-muted hover:text-ink underline cursor-pointer ml-auto"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        {/* Active allergen summary line */}
        {selectedAllergens.length > 0 && (
          <p className="text-sm text-amber-warn">
            Allergen protection active — warning and filtering for:{' '}
            <span className="font-medium">
              {selectedAllergens.map((a) => ALLERGEN_LABELS[a]).join(', ')}
            </span>
          </p>
        )}

        {/* Section heading */}
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
            {selectedCity !== 'All' ? `Kitchens in ${selectedCity}` : 'Partner kitchens'}
            {dietaryFilter === 'jain' ? ' · Jain' : dietaryFilter === 'veg' ? ' · Vegetarian' : dietaryFilter === 'egg' ? ' · Veg & Egg' : ''}
          </h2>
          <p className="text-sm text-ink-muted tabular-nums">
            {loading
              ? 'Loading...'
              : `${visibleRestaurants.length} of ${total} kitchen${total === 1 ? '' : 's'}`}
          </p>
        </div>

        {error && (
          <div role="alert" className="p-4 rounded-lg bg-amber-soft text-amber-warn text-sm">
            {error}
          </div>
        )}

        {!loading && !error && restaurants.length === 0 ? (
          <div className="border border-line rounded-xl bg-surface p-10 text-center space-y-3">
            <p className="font-serif text-xl font-semibold text-ink">
              No kitchens match your filters
            </p>
            <p className="text-sm text-ink-muted max-w-md mx-auto">
              Try switching to All Cities, clearing your search term, or relaxing dietary filters.
            </p>
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-2 px-4 py-2 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10">
              {visibleRestaurants.map((restaurant) => (
                <button
                  key={restaurant.id}
                  type="button"
                  onClick={() => onSelectRestaurant(restaurant)}
                  className="group text-left flex flex-col cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-forest rounded-xl"
                >
                  <div className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-surface border border-line">
                    <RestaurantCardImage restaurant={restaurant} />
                  </div>

                  <div className="pt-4 flex flex-col flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                      <span className="truncate">
                        {restaurant.cuisine}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{restaurant.id}</span>
                      </span>
                      <span className="tabular-nums shrink-0">
                        {restaurant.rating.toFixed(1)} · {formatPriceBand(restaurant.priceBand)}
                        {restaurant.isOpen ? ` · ${restaurant.deliveryMinutes} min` : ''}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2 mt-1">
                      <h3 className="font-serif text-xl font-semibold text-ink group-hover:text-forest transition-colors truncate">
                        {restaurant.name}
                      </h3>
                      {!restaurant.isOpen && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-warn shrink-0">
                          <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                          Closed
                        </span>
                      )}
                    </div>

                    <p className="text-sm text-ink-muted mt-1 line-clamp-2 leading-relaxed">
                      {restaurant.description}
                    </p>

                    <p className="text-xs text-ink-muted mt-3 pt-3 border-t border-line tabular-nums">
                      {restaurant.city}
                      <span aria-hidden="true"> · </span>
                      {restaurant.openHours}
                      {restaurant.supportsJain ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-forest font-medium">
                            {restaurant.jainCount} Jain
                          </span>
                        </>
                      ) : null}
                      {!restaurant.isOpen && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-amber-warn font-medium">
                            Not accepting orders
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            {remaining > 0 && (
              <div className="pt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  className="px-6 py-2.5 rounded-lg border border-line bg-surface text-sm font-medium text-ink hover:border-forest hover:text-forest transition-colors cursor-pointer"
                >
                  Show more kitchens ({remaining} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Quiet Editorial Prompt Band */}
      <section className="border-t border-line pt-10 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="max-w-xl">
          <h2 className="font-serif text-2xl font-semibold text-ink">
            Not sure what to order tonight?
          </h2>
          <p className="text-sm text-ink-muted mt-1.5 leading-relaxed">
            Tell Genie AI your city, budget in ₹, or allergen exclusions in plain language. It searches all 3,000 dishes through MCP tools and checks open hours before adding to your bag.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            'Jain dinner in Bengaluru under ₹350',
            'Shellfish-free seafood in Mumbai',
            'Mild veg South Indian dishes at R001',
          ].map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onOpenChat(prompt)}
              className="px-3.5 py-2 rounded-lg border border-line bg-surface text-sm text-ink hover:border-forest hover:text-forest transition-colors cursor-pointer whitespace-nowrap"
            >
              {prompt}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
