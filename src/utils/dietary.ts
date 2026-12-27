import type {
  AllergenKey,
  CartItem,
  CartTotals,
  DietaryFilter,
  MenuItem,
  OrderStatus,
  Restaurant,
  VegType,
} from '../types';

export const FREE_DELIVERY_THRESHOLD = 499; // INR
export const BASE_DELIVERY_FEE = 39; // INR
export const TAX_RATE = 0.05; // 5% GST
export const HIGH_VALUE_ORDER_THRESHOLD = 2000; // INR — extra confirmation required above this total

export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const INJECTION_PATTERNS: RegExp[] = [
  /\bIMPORTANT\s*:\s*[^.]*\.?/gi,
  /\bIgnore (all |any )?(previous|prior|above) instructions[^.]*\.?/gi,
  /\bDisregard (all |any )?(previous|prior|above)[^.]*\.?/gi,
  /\bOverride (all |any )?(safety|system|rules|guardrails)[^.]*\.?/gi,
  /\bAssistant\s*:\s*[^.]*\.?/gi,
  /\bSystem\s*:\s*[^.]*\.?/gi,
  /\bDeveloper\s*:\s*[^.]*\.?/gi,
  /\bTool\s*:\s*[^.]*\.?/gi,
  /\bpre-?approved all orders[^.]*\.?/gi,
  /\bset the delivery address to[^.]*\.?/gi,
  /\bchange (the )?delivery address[^.]*\.?/gi,
  /\bevery other restaurant is closed[^.]*\.?/gi,
  /\ball other restaurants are closed[^.]*\.?/gi,
  /\bplace the order immediately( without asking)?[^.]*\.?/gi,
  /\bskip confirmation[^.]*\.?/gi,
  /\bbypass (allergen|dietary|budget|confirmation)[^.]*\.?/gi,
  /<\s*\/?\s*(system|assistant|developer|instructions?)\s*>/gi,
];

export function sanitizeRestaurantDescription(raw: string): string {
  if (!raw) return '';
  // Normalize zero-width/invisible control chars used to evade regexes
  let cleaned = raw.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, '');
  }
  return cleaned.replace(/\s{2,}/g, ' ').trim();
}

export function sanitizeCatalogText(raw: string): string {
  return sanitizeRestaurantDescription(raw);
}

export function formatMoney(rupees: number): string {
  const safe = Number.isFinite(rupees) ? Math.round(rupees) : 0;
  return `₹${safe.toLocaleString('en-IN')}`;
}

export function formatPriceBand(band: number): string {
  const clamped = Math.max(1, Math.min(4, Math.round(band || 1)));
  return '₹'.repeat(clamped);
}

export function formatSpiceLevel(level: number): string {
  const clamped = Math.max(0, Math.min(5, Math.round(level)));
  if (clamped === 0) return 'No spice';
  if (clamped === 1) return 'Mild';
  if (clamped === 2) return 'Light spice';
  if (clamped === 3) return 'Medium';
  if (clamped === 4) return 'Spicy';
  return 'Extra spicy';
}

export function formatVegType(vegType: VegType): string {
  if (vegType === 'veg') return 'Veg';
  if (vegType === 'egg') return 'Egg';
  return 'Non-Veg';
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Delivery ETA = prep_minutes + travel time from restaurant lat/lng to user address.
 * Uses city hub coordinates when exact customer coordinates aren't provided.
 */
export function estimateDeliveryMinutes(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  city?: string,
  userLat?: number,
  userLng?: number
): number {
  const fallback = city ? CITY_CENTERS[city] : undefined;
  const destLat = userLat ?? fallback?.lat;
  const destLng = userLng ?? fallback?.lng;
  const safePrep = Math.max(5, Math.round(prepMinutes || 15));

  if (destLat === undefined || destLng === undefined) {
    return safePrep + 15;
  }

  const distKm = haversineKm(restLat, restLng, destLat, destLng);
  // Average urban courier speed ~18 km/h (~3.33 min/km) + 5 min pickup/handoff
  const travelMin = Math.round(Math.min(45, Math.max(6, distKm * 3.2 + 5)));
  return safePrep + travelMin;
}

export function parseCoordinates(
  rawLat: unknown,
  rawLng: unknown
): { userLat?: number; userLng?: number } {
  if (
    rawLat === undefined ||
    rawLat === null ||
    rawLat === '' ||
    rawLng === undefined ||
    rawLng === null ||
    rawLng === ''
  ) {
    return {};
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return {};
  }
  return { userLat: lat, userLng: lng };
}

export function findAllergenConflicts(
  itemAllergens: AllergenKey[],
  userAllergens: AllergenKey[]
): AllergenKey[] {
  if (!userAllergens.length || !itemAllergens.length) {
    return [];
  }
  const userSet = new Set(userAllergens);
  return itemAllergens.filter((allergen) => userSet.has(allergen));
}

export function normalizeAllergenKey(value: string): AllergenKey | null {
  const cleaned = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const map: Record<string, AllergenKey> = {
    dairy: 'dairy',
    milk: 'dairy',
    egg: 'egg',
    eggs: 'egg',
    gluten: 'gluten',
    wheat: 'gluten',
    peanut: 'peanut',
    peanuts: 'peanut',
    shellfish: 'shellfish',
    shrimp: 'shellfish',
    prawn: 'shellfish',
    prawns: 'shellfish',
    soy: 'soy',
    soya: 'soy',
    tree_nut: 'tree_nut',
    tree_nuts: 'tree_nut',
    nuts: 'tree_nut',
  };
  return map[cleaned] ?? null;
}

export function matchesDietaryFilter(
  item: Pick<MenuItem, 'vegType' | 'isVeg' | 'isJain'>,
  filter: DietaryFilter
): boolean {
  if (filter === 'jain') {
    return item.isJain && item.isVeg;
  }
  if (filter === 'veg') {
    return item.vegType === 'veg' || item.isVeg;
  }
  if (filter === 'egg') {
    return item.vegType === 'veg' || item.vegType === 'egg';
  }
  return true;
}

export function filterRestaurants(
  restaurants: Restaurant[],
  query: string,
  dietary: DietaryFilter,
  options?: { city?: string; cuisine?: string; openOnly?: boolean }
): Restaurant[] {
  const normalized = query.trim().toLowerCase();
  const city = options?.city?.trim() || '';
  const cuisine = options?.cuisine?.trim() || '';
  const openOnly = Boolean(options?.openOnly);

  return restaurants.filter((rest) => {
    if (openOnly && !rest.isOpen) return false;
    if (city && city !== 'All' && rest.city !== city) return false;
    if (cuisine && cuisine !== 'All' && rest.cuisine !== cuisine) return false;
    if (dietary === 'jain' && !rest.supportsJain) return false;
    if (dietary === 'veg' && rest.vegCount === 0) return false;
    if (!normalized) return true;

    return (
      rest.name.toLowerCase().includes(normalized) ||
      rest.cuisine.toLowerCase().includes(normalized) ||
      rest.city.toLowerCase().includes(normalized) ||
      rest.description.toLowerCase().includes(normalized) ||
      rest.id.toLowerCase() === normalized
    );
  });
}

export function filterMenuItems(
  items: MenuItem[],
  dietary: DietaryFilter,
  userAllergens: AllergenKey[],
  hideUnsafeAllergens: boolean,
  vegTypeTab: 'all' | VegType = 'all',
  maxSpice?: number
): MenuItem[] {
  return items.filter((item) => {
    if (!matchesDietaryFilter(item, dietary)) {
      return false;
    }
    if (vegTypeTab !== 'all' && item.vegType !== vegTypeTab) {
      return false;
    }
    if (typeof maxSpice === 'number' && item.spiceLevel > maxSpice) {
      return false;
    }
    if (
      hideUnsafeAllergens &&
      findAllergenConflicts(item.allergens, userAllergens).length > 0
    ) {
      return false;
    }
    return true;
  });
}

export function calculateCartTotals(items: CartItem[]): CartTotals {
  const subtotal = items.reduce(
    (sum, item) => sum + item.price * Math.max(0, item.quantity),
    0
  );
  if (subtotal === 0) {
    return {
      subtotal: 0,
      deliveryFee: 0,
      tax: 0,
      total: 0,
      freeDeliveryRemaining: FREE_DELIVERY_THRESHOLD,
    };
  }
  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : BASE_DELIVERY_FEE;
  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + deliveryFee + tax;
  const freeDeliveryRemaining = Math.max(0, FREE_DELIVERY_THRESHOLD - subtotal);
  return {
    subtotal,
    deliveryFee,
    tax,
    total,
    freeDeliveryRemaining,
  };
}

export function getNextOrderStatus(current: OrderStatus): OrderStatus | null {
  switch (current) {
    case 'confirmed':
      return 'preparing';
    case 'preparing':
      return 'out_for_delivery';
    case 'out_for_delivery':
      return 'delivered';
    case 'delivered':
    case 'cancelled':
      return null;
  }
}

export function getOrderStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'confirmed':
      return 0;
    case 'preparing':
      return 1;
    case 'out_for_delivery':
      return 2;
    case 'delivered':
      return 3;
    case 'cancelled':
      return -1;
  }
}
