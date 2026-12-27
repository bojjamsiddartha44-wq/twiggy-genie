import type {
  AllergenKey,
  CartItem,
  DietaryFilter,
  McpToolTrace,
  MenuItem,
  OrderConfirmation,
  OrderRecord,
  RestaurantListResponse,
  RestaurantWithMenu,
  UserProfile,
} from './types';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'TwiggyGenie',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export const api = {
  getMe: () => apiRequest<{ user: UserProfile | null }>('/api/auth/me'),

  signup: async (payload: {
    name: string;
    email: string;
    password: string;
    phone: string;
    defaultAddress: string;
  }) => {
    const res = await apiRequest<{ user: UserProfile; token: string }>(
      '/api/auth/signup',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setAuthToken(res.token);
    return res.user;
  },

  login: async (payload: { email: string; password: string }) => {
    const res = await apiRequest<{ user: UserProfile; token: string }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setAuthToken(res.token);
    return res.user;
  },

  logout: async () => {
    await apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    setAuthToken(null);
  },

  updatePreferences: (payload: {
    allergens?: AllergenKey[];
    dietaryPreference?: DietaryFilter;
    defaultAddress?: string;
    phone?: string;
    name?: string;
    maxBudgetInr?: number | null;
  }) =>
    apiRequest<{ user: UserProfile }>('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listRestaurants: (filters: {
    q?: string;
    dietary?: DietaryFilter;
    city?: string;
    cuisine?: string;
    openOnly?: boolean;
    maxPriceBand?: number;
    minRating?: number;
    maxDeliveryMinutes?: number;
    limit?: number;
    offset?: number;
    userLat?: number;
    userLng?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters.q?.trim()) params.set('q', filters.q.trim());
    if (filters.dietary && filters.dietary !== 'all') {
      params.set('dietary', filters.dietary);
    }
    if (filters.city && filters.city !== 'All') params.set('city', filters.city);
    if (filters.cuisine && filters.cuisine !== 'All') {
      params.set('cuisine', filters.cuisine);
    }
    if (filters.openOnly) params.set('openOnly', 'true');
    if (filters.maxPriceBand && filters.maxPriceBand > 0) {
      params.set('maxPriceBand', String(filters.maxPriceBand));
    }
    if (filters.minRating && filters.minRating > 0) {
      params.set('minRating', String(filters.minRating));
    }
    if (filters.maxDeliveryMinutes && filters.maxDeliveryMinutes > 0) {
      params.set('maxDeliveryMinutes', String(filters.maxDeliveryMinutes));
    }
    if (filters.limit) params.set('limit', String(filters.limit));
    if (filters.offset) params.set('offset', String(filters.offset));
    if (filters.userLat !== undefined && filters.userLng !== undefined) {
      params.set('userLat', String(filters.userLat));
      params.set('userLng', String(filters.userLng));
    }
    return apiRequest<RestaurantListResponse>(
      `/api/restaurants?${params.toString()}`
    );
  },

  getRestaurant: (id: string, userLat?: number, userLng?: number) => {
    const params = new URLSearchParams();
    if (userLat !== undefined && userLng !== undefined) {
      params.set('userLat', String(userLat));
      params.set('userLng', String(userLng));
    }
    const qs = params.toString();
    return apiRequest<{ restaurant: RestaurantWithMenu }>(
      `/api/restaurants/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`
    );
  },

  getCart: () => apiRequest<{ items: CartItem[] }>('/api/cart'),

  addToCart: (
    menuItemId: string,
    quantity = 1,
    specialInstructions = '',
    confirmAllergenOverride = false,
    allowDietaryOverride = false
  ) =>
    apiRequest<{ items: CartItem[] }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({
        menuItemId,
        quantity,
        specialInstructions,
        confirmAllergenOverride,
        allowDietaryOverride,
      }),
    }),

  updateCartItem: (
    menuItemId: string,
    quantity: number,
    specialInstructions = '',
    confirmAllergenOverride = false,
    allowDietaryOverride = false
  ) =>
    apiRequest<{ items: CartItem[] }>(
      `/api/cart/items/${encodeURIComponent(menuItemId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          quantity,
          specialInstructions,
          confirmAllergenOverride,
          allowDietaryOverride,
        }),
      }
    ),

  clearCart: () =>
    apiRequest<{ items: CartItem[] }>('/api/cart', { method: 'DELETE' }),

  listOrders: () => apiRequest<{ orders: OrderRecord[] }>('/api/orders'),

  confirmOrder: (payload: {
    contactPhone: string;
    deliveryAddress: string;
    paymentMethod: 'cod' | 'card_demo';
    dietaryNotes: string;
    userLat?: number;
    userLng?: number;
    confirmAllergenOverride?: boolean;
  }) =>
    apiRequest<{ confirmation: OrderConfirmation }>('/api/orders/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  placeOrder: (payload: {
    customerName: string;
    contactPhone: string;
    deliveryAddress: string;
    paymentMethod: 'cod' | 'card_demo';
    dietaryNotes: string;
    allergens: AllergenKey[];
    userLat?: number;
    userLng?: number;
    confirmationId: string;
    confirmAllergenOverride?: boolean;
    highValueConfirmed?: boolean;
  }) =>
    apiRequest<{ order: OrderRecord }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  advanceOrder: (orderId: string) =>
    apiRequest<{ order: OrderRecord }>(
      `/api/orders/${encodeURIComponent(orderId)}/advance`,
      { method: 'POST' }
    ),

  cancelOrder: (orderId: string, reason = 'Cancelled by customer') =>
    apiRequest<{ order: OrderRecord }>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  getChatHistory: () =>
    apiRequest<{
      messages: Array<{
        id: string;
        role: 'user' | 'assistant';
        content: string;
        suggestedItems?: MenuItem[];
        toolTraces?: McpToolTrace[];
        createdAt: string;
      }>;
    }>('/api/chat/history'),

  clearChatHistory: () =>
    apiRequest<{ ok: boolean }>('/api/chat/history', { method: 'DELETE' }),

  sendChat: (payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    activeAllergens: AllergenKey[];
    activeDietary: DietaryFilter;
    userLat?: number;
    userLng?: number;
  }) =>
    apiRequest<{
      reply: string;
      suggestedItems: MenuItem[];
      toolTraces: McpToolTrace[];
      cartUpdated: boolean;
      placedOrder: OrderRecord | null;
    }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listMcpTools: () =>
    apiRequest<{
      protocolVersion: string;
      transport?: string;
      sdk?: string;
      tools: Array<{ name: string; description: string }>;
    }>('/mcp/tools'),
};
