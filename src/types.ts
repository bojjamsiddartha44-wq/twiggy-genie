export type DietaryFilter = 'all' | 'veg' | 'egg' | 'jain';

export type VegType = 'veg' | 'egg' | 'nonveg';

export type AllergenKey =
  | 'dairy'
  | 'egg'
  | 'gluten'
  | 'peanut'
  | 'shellfish'
  | 'soy'
  | 'tree_nut';

export const ALLERGEN_LABELS: Record<AllergenKey, string> = {
  dairy: 'Dairy',
  egg: 'Egg',
  gluten: 'Gluten',
  peanut: 'Peanut',
  shellfish: 'Shellfish',
  soy: 'Soy',
  tree_nut: 'Tree Nut',
};

export const ALL_ALLERGENS: AllergenKey[] = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
];

export type OrderStatus =
  | 'confirmed'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export const ORDER_STEPS: { key: OrderStatus; label: string; description: string }[] = [
  {
    key: 'confirmed',
    label: 'Order Confirmed',
    description: 'Received by the kitchen and verified against your dietary notes.',
  },
  {
    key: 'preparing',
    label: 'Preparing',
    description: 'Chefs are preparing your dishes fresh with allergen-safe prep.',
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    description: 'Your courier is on the way to your address.',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    description: 'Handed off at your door. Enjoy your meal.',
  },
];

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  defaultAddress: string;
  phone: string;
  allergens: AllergenKey[];
  dietaryPreference: DietaryFilter;
  maxBudgetInr?: number | null;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  restaurantIsOpen: boolean;
  name: string;
  vegType: VegType;
  isVeg: boolean;
  isJain: boolean;
  spiceLevel: number; // 0 to 5
  allergens: AllergenKey[];
  price: number; // whole INR rupees
  prepMinutes: number;
  rating: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number; // 1 to 4
  deliveryMinutes: number;
  isPureVeg: boolean;
  supportsJain: boolean;
  imageUrl: string;
  imageFocus: string;
  menuCount: number;
  jainCount: number;
  vegCount: number;
}

export interface RestaurantWithMenu extends Restaurant {
  menu: MenuItem[];
}

export interface RestaurantListResponse {
  restaurants: Restaurant[];
  total: number;
  cities: string[];
  cuisines: string[];
}

export interface CartItem {
  menuItemId: string;
  restaurantId: string;
  restaurantName: string;
  restaurantIsOpen: boolean;
  name: string;
  price: number; // whole INR rupees
  quantity: number;
  vegType: VegType;
  isVeg: boolean;
  isJain: boolean;
  prepMinutes: number;
  allergens: AllergenKey[];
  specialInstructions: string;
}

export interface CartTotals {
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  freeDeliveryRemaining: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  paymentMethod: 'cod' | 'card_demo';
  deliveryAddress: string;
  contactPhone: string;
  customerName: string;
  dietaryNotes: string;
  allergenSnapshot: AllergenKey[];
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  etaMinutes: number;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string | null;
  cancelReason?: string;
  items: CartItem[];
}

export interface OrderConfirmation {
  confirmationId: string;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  contactPhone: string;
  paymentMethod: 'cod' | 'card_demo';
  dietaryNotes: string;
  userLat?: number;
  userLng?: number;
  requiresHighValueConfirmation?: boolean;
  highValueThresholdInr?: number;
  exceedsUserBudget?: boolean;
  userBudgetInr?: number | null;
  expiresAt: string;
  items: CartItem[];
}

export interface McpToolTrace {
  tool: string;
  args: Record<string, unknown>;
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  suggestedItems?: MenuItem[];
  toolTraces?: McpToolTrace[];
  cartUpdated?: boolean;
  placedOrder?: OrderRecord | null;
  isError?: boolean;
}
