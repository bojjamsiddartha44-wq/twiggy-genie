import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from './api';
import { AllergenModal } from './components/AllergenModal';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { GenieChatDrawer } from './components/GenieChatDrawer';
import { Header, type ActiveView } from './components/Header';
import { OrdersView } from './components/OrdersView';
import { RestaurantGrid } from './components/RestaurantGrid';
import { RestaurantMenuView } from './components/RestaurantMenuView';
import type {
  AllergenKey,
  CartItem,
  DietaryFilter,
  MenuItem,
  OrderRecord,
  Restaurant,
  RestaurantWithMenu,
  UserProfile,
} from './types';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('restaurants');
  const [user, setUser] = useState<UserProfile | null>(null);

  // Storefront state
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [totalRestaurants, setTotalRestaurants] = useState(0);
  const [cities, setCities] = useState<string[]>([]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [restaurantsLoading, setRestaurantsLoading] = useState(true);
  const [restaurantsError, setRestaurantsError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState('All');
  const [selectedCuisine, setSelectedCuisine] = useState('All');
  const [openOnly, setOpenOnly] = useState(false);
  const [maxPriceBand, setMaxPriceBand] = useState<number>(0);
  const [minRating, setMinRating] = useState<number>(0);
  const [maxDeliveryMinutes, setMaxDeliveryMinutes] = useState<number>(0);
  const [dietaryFilter, setDietaryFilter] = useState<DietaryFilter>('all');
  const [selectedAllergens, setSelectedAllergens] = useState<AllergenKey[]>([]);
  const [hideUnsafeItems, setHideUnsafeItems] = useState(false);

  // Menu view
  const [selectedRestaurant, setSelectedRestaurant] =
    useState<RestaurantWithMenu | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);

  // Cart & orders
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [recentOrderId, setRecentOrderId] = useState<string | null>(null);

  // Overlays
  const [authOpen, setAuthOpen] = useState(false);
  const [allergenOpen, setAllergenOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string | undefined>(
    undefined
  );

  // Lightweight notification
  const [toast, setToast] = useState<string>('');
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? '' : curr));
    }, 3000);
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const { items } = await api.getCart();
      setCartItems(items);
    } catch {
      // Keep current cart state on transient failure
    }
  }, []);

  const refreshOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const { orders: list } = await api.listOrders();
      setOrders(list);
    } catch {
      setOrders([]);
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const [{ user: me }, { items }] = await Promise.all([
          api.getMe(),
          api.getCart(),
        ]);
        if (cancelled) return;
        setUser(me);
        if (me) {
          setSelectedAllergens(me.allergens);
          setDietaryFilter(me.dietaryPreference);
        }
        setCartItems(items);
      } catch {
        // Initial anonymous state
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch restaurants when filters change
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setRestaurantsLoading(true);
      setRestaurantsError('');
      try {
        const res = await api.listRestaurants({
          q: searchQuery,
          dietary: dietaryFilter,
          city: selectedCity,
          cuisine: selectedCuisine,
          openOnly,
          maxPriceBand: maxPriceBand || undefined,
          minRating: minRating || undefined,
          maxDeliveryMinutes: maxDeliveryMinutes || undefined,
          limit: 120,
        });
        if (!cancelled) {
          setRestaurants(res.restaurants);
          setTotalRestaurants(res.total);
          if (res.cities.length) setCities(res.cities);
          if (res.cuisines.length) setCuisines(res.cuisines);
        }
      } catch (err) {
        if (!cancelled) {
          setRestaurantsError(
            err instanceof Error
              ? err.message
              : 'Unable to load restaurants right now.'
          );
        }
      } finally {
        if (!cancelled) {
          setRestaurantsLoading(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    searchQuery,
    dietaryFilter,
    selectedCity,
    selectedCuisine,
    openOnly,
    maxPriceBand,
    minRating,
    maxDeliveryMinutes,
  ]);

  const syncPreferences = useCallback(
    async (allergens: AllergenKey[], dietary: DietaryFilter) => {
      if (!user) return;
      try {
        const { user: updated } = await api.updatePreferences({
          allergens,
          dietaryPreference: dietary,
        });
        setUser(updated);
      } catch {
        // Local filter still active
      }
    },
    [user]
  );

  function handleDietaryChange(next: DietaryFilter) {
    setDietaryFilter(next);
    syncPreferences(selectedAllergens, next);
  }

  function handleToggleAllergen(allergen: AllergenKey) {
    const next = selectedAllergens.includes(allergen)
      ? selectedAllergens.filter((a) => a !== allergen)
      : [...selectedAllergens, allergen];
    setSelectedAllergens(next);
    syncPreferences(next, dietaryFilter);
  }

  function handleClearAllergens() {
    setSelectedAllergens([]);
    syncPreferences([], dietaryFilter);
  }

  function handleResetFilters() {
    setSearchQuery('');
    setSelectedCity('All');
    setSelectedCuisine('All');
    setOpenOnly(false);
    setMaxPriceBand(0);
    setMinRating(0);
    setMaxDeliveryMinutes(0);
    handleDietaryChange('all');
  }

  async function handleSelectRestaurant(restaurant: Restaurant) {
    setActiveView('menu');
    setMenuLoading(true);
    try {
      const { restaurant: full } = await api.getRestaurant(restaurant.id);
      setSelectedRestaurant(full);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load menu.');
      setActiveView('restaurants');
    } finally {
      setMenuLoading(false);
    }
  }

  async function handleAddItem(
    item: MenuItem,
    instructions = '',
    confirmAllergenOverride = false
  ) {
    if (!item.restaurantIsOpen) {
      showToast(`${item.restaurantName} is currently closed and not accepting orders.`);
      return;
    }
    try {
      const { items } = await api.addToCart(
        item.id,
        1,
        instructions,
        confirmAllergenOverride
      );
      setCartItems(items);
      showToast(`Added ${item.name} to bag`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add item.');
    }
  }

  async function handleUpdateCartQty(menuItemId: string, quantity: number) {
    try {
      const { items } = await api.updateCartItem(menuItemId, quantity);
      setCartItems(items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update bag.');
    }
  }

  async function handleClearCart() {
    try {
      const { items } = await api.clearCart();
      setCartItems(items);
      showToast('Bag cleared');
    } catch {
      showToast('Could not clear bag.');
    }
  }

  function handleNavigate(view: ActiveView) {
    setActiveView(view);
    if (view === 'orders' && user) {
      refreshOrders();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOpenChat(prompt?: string) {
    setChatInitialPrompt(prompt);
    setChatOpen(true);
  }

  async function handleAuthenticated(loggedInUser: UserProfile) {
    const mergedAllergens =
      loggedInUser.allergens.length > 0
        ? loggedInUser.allergens
        : selectedAllergens;
    const mergedDietary =
      loggedInUser.dietaryPreference !== 'all'
        ? loggedInUser.dietaryPreference
        : dietaryFilter;

    let finalUser = loggedInUser;
    if (
      (mergedAllergens.length > 0 && loggedInUser.allergens.length === 0) ||
      (mergedDietary !== 'all' && loggedInUser.dietaryPreference === 'all')
    ) {
      try {
        const { user: updated } = await api.updatePreferences({
          allergens: mergedAllergens,
          dietaryPreference: mergedDietary,
        });
        finalUser = updated;
      } catch {
        // Keep local merged state
      }
    }

    setUser(finalUser);
    setSelectedAllergens(mergedAllergens);
    setDietaryFilter(mergedDietary);
    await refreshCart();
    await refreshOrders();
    showToast(`Signed in as ${finalUser.name}`);
  }

  function handleSignedOut() {
    setUser(null);
    setOrders([]);
    setRecentOrderId(null);
    refreshCart();
    showToast('Signed out');
  }

  function handleOrderPlaced(order: OrderRecord) {
    setCartItems([]);
    setCartOpen(false);
    setChatOpen(false);
    setRecentOrderId(order.id);
    setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
    setActiveView('orders');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`Order ${order.orderNumber} confirmed`);
  }

  async function handleAdvanceOrder(orderId: string) {
    try {
      const { order } = await api.advanceOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
      showToast(
        `Order ${order.orderNumber} updated to ${order.status.replace(/_/g, ' ')}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update order.');
    }
  }

  async function handleCancelOrder(orderId: string, reason?: string) {
    try {
      const { order } = await api.cancelOrder(orderId, reason);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? order : o)));
      showToast(`Order ${order.orderNumber} cancelled`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to cancel order.');
    }
  }

  function handleUserUpdated(updated: UserProfile) {
    setUser(updated);
    setSelectedAllergens(updated.allergens);
    setDietaryFilter(updated.dietaryPreference);
    showToast('Profile updated');
  }

  const cartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Header
        activeView={activeView}
        user={user}
        cartCount={cartCount}
        onNavigate={handleNavigate}
        onOpenChat={() => handleOpenChat()}
        onOpenCart={() => setCartOpen(true)}
        onOpenAuth={() => setAuthOpen(true)}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-16">
        {activeView === 'restaurants' && (
          <RestaurantGrid
            restaurants={restaurants}
            total={totalRestaurants}
            cities={cities}
            cuisines={cuisines}
            loading={restaurantsLoading}
            error={restaurantsError}
            searchQuery={searchQuery}
            selectedCity={selectedCity}
            selectedCuisine={selectedCuisine}
            openOnly={openOnly}
            maxPriceBand={maxPriceBand}
            minRating={minRating}
            maxDeliveryMinutes={maxDeliveryMinutes}
            dietaryFilter={dietaryFilter}
            selectedAllergens={selectedAllergens}
            onSearchChange={setSearchQuery}
            onCityChange={setSelectedCity}
            onCuisineChange={setSelectedCuisine}
            onToggleOpenOnly={() => setOpenOnly((prev) => !prev)}
            onMaxPriceBandChange={setMaxPriceBand}
            onMinRatingChange={setMinRating}
            onMaxDeliveryMinutesChange={setMaxDeliveryMinutes}
            onDietaryChange={handleDietaryChange}
            onResetFilters={handleResetFilters}
            onOpenAllergens={() => setAllergenOpen(true)}
            onOpenChat={handleOpenChat}
            onSelectRestaurant={handleSelectRestaurant}
          />
        )}

        {activeView === 'menu' && selectedRestaurant && (
          <RestaurantMenuView
            restaurant={selectedRestaurant}
            loading={menuLoading}
            dietaryFilter={dietaryFilter}
            selectedAllergens={selectedAllergens}
            hideUnsafeItems={hideUnsafeItems}
            cartItems={cartItems}
            onBack={() => handleNavigate('restaurants')}
            onDietaryChange={handleDietaryChange}
            onOpenAllergens={() => setAllergenOpen(true)}
            onAddItem={handleAddItem}
            onUpdateQty={handleUpdateCartQty}
          />
        )}

        {activeView === 'orders' && (
          <OrdersView
            user={user}
            orders={orders}
            recentOrderId={recentOrderId}
            loading={ordersLoading}
            onOpenAuth={() => setAuthOpen(true)}
            onBrowseRestaurants={() => handleNavigate('restaurants')}
            onAdvanceOrder={handleAdvanceOrder}
            onCancelOrder={handleCancelOrder}
            onRefresh={refreshOrders}
          />
        )}
      </main>

      <footer className="border-t border-line bg-surface hidden md:block">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-ink-muted">
          <p className="font-serif text-sm text-ink">Twiggy Genie</p>
          <p>
            120 partner kitchens across 6 Indian cities · Vegetarian, Jain & allergen-safe ordering
          </p>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setAllergenOpen(true)}
              className="hover:text-ink transition-colors cursor-pointer"
            >
              Allergen Profile
            </button>
            <button
              type="button"
              onClick={() => handleOpenChat()}
              className="hover:text-ink transition-colors cursor-pointer"
            >
              Genie AI
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('orders')}
              className="hover:text-ink transition-colors cursor-pointer"
            >
              Track Order
            </button>
          </div>
        </div>
      </footer>

      {/* Modals & Drawers */}
      <AuthModal
        isOpen={authOpen}
        user={user}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
        onUserUpdated={handleUserUpdated}
        onSignedOut={handleSignedOut}
        onOpenAllergens={() => setAllergenOpen(true)}
      />

      <AllergenModal
        isOpen={allergenOpen}
        selectedAllergens={selectedAllergens}
        dietaryFilter={dietaryFilter}
        hideUnsafeItems={hideUnsafeItems}
        onToggleAllergen={handleToggleAllergen}
        onChangeDietary={handleDietaryChange}
        onToggleHideUnsafe={() => setHideUnsafeItems((prev) => !prev)}
        onClearAll={handleClearAllergens}
        onClose={() => setAllergenOpen(false)}
      />

      <CartDrawer
        isOpen={cartOpen}
        items={cartItems}
        user={user}
        selectedAllergens={selectedAllergens}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateCartQty}
        onClearCart={handleClearCart}
        onRequireAuth={() => setAuthOpen(true)}
        onOrderPlaced={handleOrderPlaced}
      />

      <GenieChatDrawer
        isOpen={chatOpen}
        user={user}
        initialPrompt={chatInitialPrompt}
        selectedAllergens={selectedAllergens}
        dietaryFilter={dietaryFilter}
        onClose={() => setChatOpen(false)}
        onClearInitialPrompt={() => setChatInitialPrompt(undefined)}
        onAddItem={(item) => handleAddItem(item)}
        onCartMutated={refreshCart}
        onOrderPlaced={handleOrderPlaced}
      />

      {/* Non-intrusive toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 inset-x-4 md:inset-x-auto md:bottom-auto md:top-20 md:right-6 z-50 px-4 py-2.5 rounded-lg bg-ink text-white text-sm font-medium shadow-lg inline-flex items-center justify-center md:justify-start gap-2 md:whitespace-nowrap animate-panel-up"
        >
          <CheckCircle2
            className="w-4 h-4 text-emerald-300 shrink-0"
            aria-hidden="true"
          />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
