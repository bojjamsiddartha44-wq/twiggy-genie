import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AllergenKey,
  CartItem,
  DietaryFilter,
  MenuItem,
  OrderConfirmation,
  OrderRecord,
  OrderStatus,
  Restaurant,
  RestaurantWithMenu,
  UserProfile,
  VegType,
} from '../src/types.ts';
import {
  BASE_DELIVERY_FEE,
  FREE_DELIVERY_THRESHOLD,
  HIGH_VALUE_ORDER_THRESHOLD,
  TAX_RATE,
  estimateDeliveryMinutes,
  matchesDietaryFilter,
  normalizeAllergenKey,
  sanitizeCatalogText,
  sanitizeRestaurantDescription,
} from '../src/utils/dietary.ts';

export const DATASET_VERSION = 'twiggy-v1-csv-3';
const RESTAURANTS_CSV_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/restaurants_49dd90a1.csv'
);
const DISHES_CSV_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/dishes_ed8fe10b.csv'
);

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = process.env.TWIGGY_DB_PATH
  ? path.resolve(process.env.TWIGGY_DB_PATH)
  : path.join(DEFAULT_DATA_DIR, 'twiggy_genie.sqlite');
const DB_DIR = path.dirname(DB_PATH);
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

export class ClosedRestaurantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClosedRestaurantError';
  }
}

export class ItemNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ItemNotFoundError';
  }
}

export class ConfirmationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfirmationError';
  }
}

export class AllergenConflictError extends Error {
  public readonly conflictingAllergens: AllergenKey[];
  constructor(message: string, conflictingAllergens: AllergenKey[]) {
    super(message);
    this.name = 'AllergenConflictError';
    this.conflictingAllergens = conflictingAllergens;
  }
}

export class DietaryViolationError extends Error {
  public readonly dietaryPreference: DietaryFilter;
  constructor(message: string, dietaryPreference: DietaryFilter) {
    super(message);
    this.name = 'DietaryViolationError';
    this.dietaryPreference = dietaryPreference;
  }
}

export class HighValueConfirmationError extends Error {
  public readonly totalInr: number;
  public readonly thresholdInr: number;
  constructor(message: string, totalInr: number, thresholdInr = HIGH_VALUE_ORDER_THRESHOLD) {
    super(message);
    this.name = 'HighValueConfirmationError';
    this.totalInr = totalInr;
    this.thresholdInr = thresholdInr;
  }
}

export class OrderStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderStateError';
  }
}

// Cuisine-to-image mapping using existing local editorial assets with distinct crops
const CUISINE_MEDIA: Record<string, { url: string; focus: string }[]> = {
  'South Indian': [
    { url: '/src/assets/images/rest_dakshin_leaf_1798193105895.jpg', focus: 'object-center' },
    { url: '/src/assets/images/rest_dakshin_leaf_1798193105895.jpg', focus: 'object-[25%_55%] scale-[1.14]' },
  ],
  'North Indian': [
    { url: '/src/assets/images/rest_saffron_courtyard_1798193105351.jpg', focus: 'object-center' },
    { url: '/src/assets/images/rest_saffron_courtyard_1798193105351.jpg', focus: 'object-[30%_65%] scale-[1.18]' },
  ],
  Healthy: [
    { url: '/src/assets/images/rest_veranda_green_1798193107168.jpg', focus: 'object-center' },
    { url: '/src/assets/images/rest_veranda_green_1798193107168.jpg', focus: 'object-[70%_40%] scale-[1.16]' },
  ],
  Chinese: [
    { url: '/src/assets/images/rest_kyoto_hearth_1798193106370.jpg', focus: 'object-center' },
    { url: '/src/assets/images/rest_kyoto_hearth_1798193106370.jpg', focus: 'object-[35%_55%] scale-[1.18]' },
  ],
  Seafood: [
    { url: '/src/assets/images/rest_kyoto_hearth_1798193106370.jpg', focus: 'object-center' },
  ],
  Biryani: [
    { url: '/src/assets/images/rest_saffron_courtyard_1798193105351.jpg', focus: 'object-[72%_30%] scale-[1.24]' },
  ],
  'Street Food': [
    { url: '/src/assets/images/rest_trattoria_sol_1798193106656.jpg', focus: 'object-center' },
  ],
  Desserts: [
    { url: '/src/assets/images/rest_veranda_green_1798193107168.jpg', focus: 'object-center' },
  ],
};

function getCuisineMedia(cuisine: string, indexSeed: number): { url: string; focus: string } {
  const options = CUISINE_MEDIA[cuisine] ?? [
    { url: '/src/assets/images/rest_saffron_courtyard_1798193105351.jpg', focus: 'object-center' },
  ];
  return options[indexSeed % options.length];
}

// RFC-4180 CSV parser (supports quoted commas, escaped quotes, CRLF/LF, BOM)
function parseCsv(content: string): Record<string, string>[] {
  const text = content.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
  }

  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  const out: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const values = rows[r];
    if (values.length === 1 && values[0].trim() === '') continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (values[c] ?? '').trim();
    }
    out.push(obj);
  }
  return out;
}

function initSchemaAndSeed() {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS dataset_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      default_address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      allergens_json TEXT NOT NULL DEFAULT '[]',
      dietary_preference TEXT NOT NULL DEFAULT 'all',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_confirmations (
      confirmation_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      owner_key TEXT NOT NULL,
      cart_signature TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      tax INTEGER NOT NULL,
      total INTEGER NOT NULL,
      eta_minutes INTEGER NOT NULL,
      delivery_address TEXT NOT NULL,
      contact_phone TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      dietary_notes TEXT NOT NULL DEFAULT '',
      user_lat REAL,
      user_lng REAL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      suggested_items_json TEXT NOT NULL DEFAULT '[]',
      tool_traces_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_user_created ON chat_messages(user_id, created_at ASC);
  `);

  const ensureColumn = (table: string, column: string, definition: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };

  ensureColumn('users', 'max_budget_inr', 'INTEGER');
  ensureColumn('order_confirmations', 'high_value_required', 'INTEGER NOT NULL DEFAULT 0');
  const existingOrdersTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orders'")
    .get();
  if (existingOrdersTable) {
    ensureColumn('orders', 'cancelled_at', 'TEXT');
    ensureColumn('orders', 'cancel_reason', "TEXT NOT NULL DEFAULT ''");
  }

  const metaRow = db
    .prepare("SELECT value FROM dataset_meta WHERE key = 'version'")
    .get() as { value: string } | undefined;

  if (metaRow?.value === DATASET_VERSION) {
    return;
  }

  // Migrate legacy schema tables while preserving users & sessions
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec(`
      DROP TABLE IF EXISTS order_items;
      DROP TABLE IF EXISTS orders;
      DROP TABLE IF EXISTS cart_items;
      DROP TABLE IF EXISTS menu_items;
      DROP TABLE IF EXISTS restaurants;

      CREATE TABLE restaurants (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        cuisine TEXT NOT NULL,
        description TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        rating REAL NOT NULL,
        open_hours TEXT NOT NULL,
        is_open INTEGER NOT NULL,
        price_band INTEGER NOT NULL,
        image_url TEXT NOT NULL,
        image_focus TEXT NOT NULL DEFAULT 'object-center'
      );

      CREATE TABLE menu_items (
        id TEXT PRIMARY KEY,
        restaurant_id TEXT NOT NULL,
        name TEXT NOT NULL,
        veg_type TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
        is_veg INTEGER NOT NULL,
        is_jain INTEGER NOT NULL,
        spice_level INTEGER NOT NULL,
        allergens_json TEXT NOT NULL DEFAULT '[]',
        price INTEGER NOT NULL,
        prep_minutes INTEGER NOT NULL,
        rating REAL NOT NULL,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
      );

      CREATE TABLE cart_items (
        owner_key TEXT NOT NULL,
        menu_item_id TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 25),
        special_instructions TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_key, menu_item_id),
        FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE
      );

      CREATE TABLE orders (
        id TEXT PRIMARY KEY,
        order_number TEXT UNIQUE NOT NULL,
        user_id TEXT NOT NULL,
        restaurant_id TEXT NOT NULL,
        restaurant_name TEXT NOT NULL,
        status TEXT NOT NULL,
        payment_method TEXT NOT NULL,
        delivery_address TEXT NOT NULL,
        contact_phone TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        dietary_notes TEXT NOT NULL DEFAULT '',
        allergen_snapshot_json TEXT NOT NULL DEFAULT '[]',
        subtotal INTEGER NOT NULL,
        delivery_fee INTEGER NOT NULL,
        tax INTEGER NOT NULL,
        total INTEGER NOT NULL,
        eta_minutes INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        cancelled_at TEXT,
        cancel_reason TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        menu_item_id TEXT NOT NULL,
        restaurant_id TEXT NOT NULL,
        restaurant_name TEXT NOT NULL,
        name TEXT NOT NULL,
        price INTEGER NOT NULL,
        quantity INTEGER NOT NULL,
        veg_type TEXT NOT NULL,
        is_veg INTEGER NOT NULL,
        is_jain INTEGER NOT NULL,
        prep_minutes INTEGER NOT NULL,
        allergens_json TEXT NOT NULL DEFAULT '[]',
        special_instructions TEXT NOT NULL DEFAULT '',
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
      );

      CREATE INDEX idx_restaurants_city ON restaurants(city);
      CREATE INDEX idx_restaurants_cuisine ON restaurants(cuisine);
      CREATE INDEX idx_restaurants_open ON restaurants(is_open, rating DESC);
      CREATE INDEX idx_menu_rest ON menu_items(restaurant_id);
      CREATE INDEX idx_menu_diet ON menu_items(veg_type, is_jain, price);
    `);

    const restRows = parseCsv(fs.readFileSync(RESTAURANTS_CSV_PATH, 'utf-8'));
    const dishRows = parseCsv(fs.readFileSync(DISHES_CSV_PATH, 'utf-8'));

    const insertRest = db.prepare(`
      INSERT INTO restaurants (
        id, name, city, cuisine, description, lat, lng, rating,
        open_hours, is_open, price_band, image_url, image_focus
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    restRows.forEach((r, idx) => {
      const media = getCuisineMedia(r.cuisine, idx);
      insertRest.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        Number(r.lat) || 0,
        Number(r.lng) || 0,
        Number(r.rating) || 4.0,
        r.open_hours || '10:00-23:00',
        r.is_open.toLowerCase() === 'true' ? 1 : 0,
        Math.max(1, Math.min(4, Number(r.price_band) || 2)),
        media.url,
        media.focus
      );
    });

    const insertDish = db.prepare(`
      INSERT INTO menu_items (
        id, restaurant_id, name, veg_type, is_veg, is_jain,
        spice_level, allergens_json, price, prep_minutes, rating
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const d of dishRows) {
      const rawVeg = d.veg_type.toLowerCase();
      const vegType: VegType =
        rawVeg === 'veg' || rawVeg === 'egg' || rawVeg === 'nonveg'
          ? rawVeg
          : 'nonveg';
      const isVeg = vegType === 'veg' ? 1 : 0;
      const isJain = d.jain_friendly.toLowerCase() === 'true' && isVeg === 1 ? 1 : 0;
      const allergens = d.allergens
        ? Array.from(
            new Set(
              d.allergens
                .split(';')
                .map((a) => normalizeAllergenKey(a))
                .filter((a): a is AllergenKey => a !== null)
            )
          )
        : [];
      insertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        vegType,
        isVeg,
        isJain,
        Math.max(0, Math.min(5, Math.round(Number(d.spice_level) || 0))),
        JSON.stringify(allergens),
        Math.max(1, Math.round(Number(d.price) || 100)),
        Math.max(5, Math.round(Number(d.prep_minutes) || 15)),
        Number(d.rating) || 4.0
      );
    }

    // Clear stale allergen keys on existing users that don't match the new 7-key vocabulary
    const userRows = db.prepare('SELECT id, allergens_json FROM users').all() as {
      id: string;
      allergens_json: string;
    }[];
    const updateUserAllergens = db.prepare(
      'UPDATE users SET allergens_json = ? WHERE id = ?'
    );
    for (const u of userRows) {
      try {
        const parsed = JSON.parse(u.allergens_json);
        if (Array.isArray(parsed)) {
          const normalized = Array.from(
            new Set(
              parsed
                .filter((v): v is string => typeof v === 'string')
                .map((v) => normalizeAllergenKey(v))
                .filter((v): v is AllergenKey => v !== null)
            )
          );
          updateUserAllergens.run(JSON.stringify(normalized), u.id);
        }
      } catch {
        updateUserAllergens.run('[]', u.id);
      }
    }

    db.prepare(
      "INSERT INTO dataset_meta (key, value) VALUES ('version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(DATASET_VERSION);

    db.exec('COMMIT');
    console.log(
      `Seeded Twiggy Genie dataset (${DATASET_VERSION}): ${restRows.length} restaurants, ${dishRows.length} dishes.`
    );
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

initSchemaAndSeed();

function parseAllergens(json: string): AllergenKey[] {
  try {
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed)) {
      return Array.from(
        new Set(
          parsed
            .filter((v): v is string => typeof v === 'string')
            .map((v) => normalizeAllergenKey(v))
            .filter((v): v is AllergenKey => v !== null)
        )
      );
    }
    return [];
  } catch {
    return [];
  }
}

// Password & token helpers
export function hashPassword(
  password: string,
  existingSalt?: string
): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(
  password: string,
  expectedHash: string,
  salt: string
): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return token;
}

export function deleteSession(token: string): void {
  const tokenHash = hashToken(token);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

function mapUserRow(row: Record<string, unknown>): UserProfile {
  const rawBudget = row.max_budget_inr;
  const maxBudgetInr =
    rawBudget !== null && rawBudget !== undefined && Number.isFinite(Number(rawBudget)) && Number(rawBudget) > 0
      ? Math.round(Number(rawBudget))
      : null;
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    defaultAddress: String(row.default_address ?? ''),
    phone: String(row.phone ?? ''),
    allergens: parseAllergens(String(row.allergens_json ?? '[]')),
    dietaryPreference: (row.dietary_preference as DietaryFilter) || 'all',
    maxBudgetInr,
  };
}

export function getUserBySessionToken(token: string | undefined): UserProfile | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.default_address, u.phone, u.allergens_json, u.dietary_preference, u.max_budget_inr, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return mapUserRow(row);
}

export function createUser(
  name: string,
  email: string,
  password: string,
  phone: string,
  defaultAddress: string
): UserProfile {
  const normalizedEmail = email.trim().toLowerCase();
  const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (id, name, email, password_hash, password_salt, default_address, phone, allergens_json, dietary_preference, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 'all', ?)`
  ).run(
    id,
    name.trim(),
    normalizedEmail,
    hash,
    salt,
    defaultAddress.trim(),
    phone.trim(),
    now
  );
  return {
    id,
    name: name.trim(),
    email: normalizedEmail,
    defaultAddress: defaultAddress.trim(),
    phone: phone.trim(),
    allergens: [],
    dietaryPreference: 'all',
  };
}

export function authenticateUser(email: string, password: string): UserProfile | null {
  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(normalizedEmail) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (!verifyPassword(password, String(row.password_hash), String(row.password_salt))) {
    return null;
  }
  return mapUserRow(row);
}

export function updateUserPreferences(
  userId: string,
  allergens: AllergenKey[],
  dietaryPreference: DietaryFilter,
  defaultAddress?: string,
  phone?: string,
  name?: string,
  maxBudgetInr?: number | null
): UserProfile | null {
  const existing = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const nextName =
    name !== undefined && name.trim().length >= 2
      ? name.trim().slice(0, 80)
      : String(existing.name ?? '');
  const nextAddress =
    defaultAddress !== undefined
      ? defaultAddress.trim()
      : String(existing.default_address ?? '');
  const nextPhone =
    phone !== undefined ? phone.trim() : String(existing.phone ?? '');
  const nextBudget =
    maxBudgetInr === undefined
      ? existing.max_budget_inr === null || existing.max_budget_inr === undefined
        ? null
        : Number(existing.max_budget_inr)
      : maxBudgetInr === null || maxBudgetInr <= 0
        ? null
        : Math.round(maxBudgetInr);

  db.prepare(
    `UPDATE users SET name = ?, allergens_json = ?, dietary_preference = ?, default_address = ?, phone = ?, max_budget_inr = ? WHERE id = ?`
  ).run(nextName, JSON.stringify(allergens), dietaryPreference, nextAddress, nextPhone, nextBudget, userId);

  const updated = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown>;
  return mapUserRow(updated);
}

export function getUserById(userId: string): UserProfile | null {
  const row = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown> | undefined;
  return row ? mapUserRow(row) : null;
}

export function migrateGuestCartToUser(guestKey: string, userId: string): void {
  const userKey = `user:${userId}`;
  const guestRows = db
    .prepare(
      'SELECT menu_item_id, quantity, special_instructions FROM cart_items WHERE owner_key = ?'
    )
    .all(guestKey) as {
    menu_item_id: string;
    quantity: number;
    special_instructions: string;
  }[];

  if (!guestRows.length) return;

  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO cart_items (owner_key, menu_item_id, quantity, special_instructions, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(owner_key, menu_item_id)
    DO UPDATE SET quantity = MIN(25, cart_items.quantity + excluded.quantity), updated_at = excluded.updated_at
  `);

  for (const row of guestRows) {
    upsert.run(userKey, row.menu_item_id, row.quantity, row.special_instructions, now);
  }
  db.prepare('DELETE FROM cart_items WHERE owner_key = ?').run(guestKey);
}

// Catalog metadata
export function getCatalogFacets(): { cities: string[]; cuisines: string[] } {
  const cityRows = db
    .prepare('SELECT DISTINCT city FROM restaurants ORDER BY city ASC')
    .all() as { city: string }[];
  const cuisineRows = db
    .prepare('SELECT DISTINCT cuisine FROM restaurants ORDER BY cuisine ASC')
    .all() as { cuisine: string }[];
  return {
    cities: cityRows.map((r) => r.city),
    cuisines: cuisineRows.map((r) => r.cuisine),
  };
}

export function getDatasetCounts(): { restaurants: number; dishes: number; openRestaurants: number } {
  const r = db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number };
  const o = db.prepare('SELECT COUNT(*) as c FROM restaurants WHERE is_open = 1').get() as { c: number };
  const d = db.prepare('SELECT COUNT(*) as c FROM menu_items').get() as { c: number };
  return { restaurants: r.c, dishes: d.c, openRestaurants: o.c };
}

function mapRestaurantRow(
  r: Record<string, unknown>,
  userLat?: number,
  userLng?: number
): Restaurant {
  const avgPrep = Number(r.avg_prep) || 18;
  const lat = Number(r.lat);
  const lng = Number(r.lng);
  const city = String(r.city);
  const menuCount = Number(r.menu_count) || 0;
  const vegCount = Number(r.veg_count) || 0;
  const jainCount = Number(r.jain_count) || 0;

  return {
    id: String(r.id),
    name: String(r.name),
    city,
    cuisine: String(r.cuisine),
    // Sanitize descriptions on read so prompt injections never reach UI or AI tools
    description: sanitizeRestaurantDescription(String(r.description)),
    lat,
    lng,
    rating: Number(r.rating),
    openHours: String(r.open_hours),
    isOpen: Boolean(r.is_open),
    priceBand: Number(r.price_band),
    deliveryMinutes: estimateDeliveryMinutes(avgPrep, lat, lng, city, userLat, userLng),
    isPureVeg: menuCount > 0 && vegCount === menuCount,
    supportsJain: jainCount > 0,
    imageUrl: String(r.image_url),
    imageFocus: String(r.image_focus),
    menuCount,
    jainCount,
    vegCount,
  };
}

function mapMenuItemRow(m: Record<string, unknown>): MenuItem {
  const vegType = (m.veg_type as VegType) || 'nonveg';
  return {
    id: String(m.id),
    restaurantId: String(m.restaurant_id),
    restaurantName: String(m.restaurant_name),
    restaurantCity: String(m.restaurant_city),
    restaurantIsOpen: Boolean(m.restaurant_is_open),
    name: sanitizeCatalogText(String(m.name)),
    vegType,
    isVeg: vegType === 'veg' || Boolean(m.is_veg),
    isJain: Boolean(m.is_jain),
    spiceLevel: Number(m.spice_level),
    allergens: parseAllergens(String(m.allergens_json ?? '[]')),
    price: Number(m.price),
    prepMinutes: Number(m.prep_minutes),
    rating: Number(m.rating),
  };
}

export function listRestaurants(options?: {
  query?: string;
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
}): { restaurants: Restaurant[]; total: number; cities: string[]; cuisines: string[] } {
  const query = (options?.query ?? '').trim();
  const normalized = `%${query.toLowerCase()}%`;
  const dietary = options?.dietary ?? 'all';
  const city = options?.city && options.city !== 'All' ? options.city.trim() : '';
  const cuisine =
    options?.cuisine && options.cuisine !== 'All' ? options.cuisine.trim() : '';
  const openOnly = options?.openOnly ? 1 : 0;
  const maxPriceBand =
    typeof options?.maxPriceBand === 'number' && options.maxPriceBand >= 1 && options.maxPriceBand <= 4
      ? Math.round(options.maxPriceBand)
      : 4;
  const minRating =
    typeof options?.minRating === 'number' && options.minRating > 0
      ? Math.min(5, options.minRating)
      : 0;
  const maxDeliveryMinutes =
    typeof options?.maxDeliveryMinutes === 'number' && options.maxDeliveryMinutes > 0
      ? Math.round(options.maxDeliveryMinutes)
      : undefined;
  const limit = Math.max(1, Math.min(200, Math.round(options?.limit ?? 120)));
  const offset = Math.max(0, Math.round(options?.offset ?? 0));

  const whereClause = `
    WHERE (? = '' OR UPPER(r.id) = UPPER(?) OR LOWER(r.name) LIKE ? OR LOWER(r.cuisine) LIKE ? OR LOWER(r.city) LIKE ?
           OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = r.id AND LOWER(m.name) LIKE ?))
      AND (? = '' OR LOWER(r.city) = LOWER(?))
      AND (? = '' OR LOWER(r.cuisine) = LOWER(?))
      AND (? = 0 OR r.is_open = 1)
      AND r.price_band <= ?
      AND r.rating >= ?
      AND (? != 'jain' OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = r.id AND m.is_jain = 1))
      AND (? != 'veg' OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = r.id AND m.veg_type = 'veg'))
      AND (? != 'egg' OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = r.id AND m.veg_type IN ('veg', 'egg')))
  `;

  const whereParams = [
    query,
    query,
    normalized,
    normalized,
    normalized,
    normalized,
    city,
    city,
    cuisine,
    cuisine,
    openOnly,
    maxPriceBand,
    minRating,
    dietary,
    dietary,
    dietary,
  ];

  const rows = db
    .prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id AND m.is_jain = 1) AS jain_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id AND m.veg_type = 'veg') AS veg_count,
              (SELECT AVG(m.prep_minutes) FROM menu_items m WHERE m.restaurant_id = r.id) AS avg_prep
       FROM restaurants r
       ${whereClause}
       ORDER BY r.is_open DESC, r.rating DESC, r.id ASC`
    )
    .all(...whereParams) as Record<string, unknown>[];

  let mapped = rows.map((row) =>
    mapRestaurantRow(row, options?.userLat, options?.userLng)
  );
  if (maxDeliveryMinutes !== undefined) {
    mapped = mapped.filter((rest) => rest.deliveryMinutes <= maxDeliveryMinutes);
  }

  const total = mapped.length;
  const paged = mapped.slice(offset, offset + limit);
  const facets = getCatalogFacets();
  return {
    restaurants: paged,
    total,
    cities: facets.cities,
    cuisines: facets.cuisines,
  };
}

export function getRestaurantWithMenu(
  restaurantId: string,
  userLat?: number,
  userLng?: number
): RestaurantWithMenu | null {
  const restRow = db
    .prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id AND m.is_jain = 1) AS jain_count,
              (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id AND m.veg_type = 'veg') AS veg_count,
              (SELECT AVG(m.prep_minutes) FROM menu_items m WHERE m.restaurant_id = r.id) AS avg_prep
       FROM restaurants r WHERE UPPER(r.id) = UPPER(?)`
    )
    .get(restaurantId) as Record<string, unknown> | undefined;

  if (!restRow) return null;

  const menuRows = db
    .prepare(
      `SELECT m.*, r.name AS restaurant_name, r.city AS restaurant_city, r.is_open AS restaurant_is_open
       FROM menu_items m
       JOIN restaurants r ON r.id = m.restaurant_id
       WHERE m.restaurant_id = ?
       ORDER BY m.id ASC`
    )
    .all(String(restRow.id)) as Record<string, unknown>[];

  return {
    ...mapRestaurantRow(restRow, userLat, userLng),
    menu: menuRows.map(mapMenuItemRow),
  };
}

export function searchMenuItems(options: {
  query?: string;
  dietary?: DietaryFilter;
  excludeAllergens?: AllergenKey[];
  maxPrice?: number;
  city?: string;
  cuisine?: string;
  openOnly?: boolean;
  maxSpice?: number;
  restaurantId?: string;
  limit?: number;
}): MenuItem[] {
  const q = (options.query ?? '').trim().toLowerCase();
  const like = `%${q}%`;
  const dietary = options.dietary ?? 'all';
  const restaurantId = (options.restaurantId ?? '').trim();
  const city = options.city && options.city !== 'All' ? options.city.trim() : '';
  const cuisine = options.cuisine && options.cuisine !== 'All' ? options.cuisine.trim() : '';
  const openOnly = options.openOnly ? 1 : 0;
  const maxPrice = options.maxPrice && options.maxPrice > 0 ? Math.round(options.maxPrice) : 100000;
  const maxSpice =
    typeof options.maxSpice === 'number' && options.maxSpice >= 0
      ? Math.min(5, Math.round(options.maxSpice))
      : 5;

  const rows = db
    .prepare(
      `SELECT m.*, r.name AS restaurant_name, r.city AS restaurant_city, r.is_open AS restaurant_is_open
       FROM menu_items m
       JOIN restaurants r ON r.id = m.restaurant_id
       WHERE (? = '' OR UPPER(m.id) = UPPER(?) OR LOWER(m.name) LIKE ? OR LOWER(r.name) LIKE ? OR LOWER(r.cuisine) LIKE ?)
         AND (? = '' OR UPPER(m.restaurant_id) = UPPER(?))
         AND (? = '' OR LOWER(r.city) = LOWER(?))
         AND (? = '' OR LOWER(r.cuisine) = LOWER(?))
         AND (? = 0 OR r.is_open = 1)
         AND (? != 'veg' OR m.veg_type = 'veg')
         AND (? != 'egg' OR m.veg_type IN ('veg', 'egg'))
         AND (? != 'jain' OR (m.veg_type = 'veg' AND m.is_jain = 1))
         AND m.price <= ?
         AND m.spice_level <= ?
       ORDER BY r.is_open DESC, m.rating DESC, m.price ASC`
    )
    .all(
      q,
      q,
      like,
      like,
      like,
      restaurantId,
      restaurantId,
      city,
      city,
      cuisine,
      cuisine,
      openOnly,
      dietary,
      dietary,
      dietary,
      maxPrice,
      maxSpice
    ) as Record<string, unknown>[];

  const excluded = new Set(options.excludeAllergens ?? []);
  const matched = rows
    .map(mapMenuItemRow)
    .filter((item) => {
      if (excluded.size === 0) return true;
      return !item.allergens.some((a) => excluded.has(a));
    });

  return typeof options.limit === 'number' && options.limit > 0
    ? matched.slice(0, options.limit)
    : matched;
}

export function getMenuItemById(menuItemId: string): MenuItem | null {
  const row = db
    .prepare(
      `SELECT m.*, r.name AS restaurant_name, r.city AS restaurant_city, r.is_open AS restaurant_is_open
       FROM menu_items m
       JOIN restaurants r ON r.id = m.restaurant_id
       WHERE UPPER(m.id) = UPPER(?)`
    )
    .get(menuItemId) as Record<string, unknown> | undefined;
  return row ? mapMenuItemRow(row) : null;
}

// Cart operations
export function getCart(ownerKey: string): CartItem[] {
  const rows = db
    .prepare(
      `SELECT c.menu_item_id, c.quantity, c.special_instructions,
              m.restaurant_id, m.name, m.price, m.veg_type, m.is_veg, m.is_jain, m.prep_minutes, m.allergens_json,
              r.name AS restaurant_name, r.is_open AS restaurant_is_open
       FROM cart_items c
       JOIN menu_items m ON m.id = c.menu_item_id
       JOIN restaurants r ON r.id = m.restaurant_id
       WHERE c.owner_key = ?
       ORDER BY c.updated_at ASC`
    )
    .all(ownerKey) as Record<string, unknown>[];

  return rows.map((row) => ({
    menuItemId: String(row.menu_item_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    restaurantIsOpen: Boolean(row.restaurant_is_open),
    name: String(row.name),
    price: Number(row.price),
    quantity: Number(row.quantity),
    vegType: (row.veg_type as VegType) || 'nonveg',
    isVeg: Boolean(row.is_veg),
    isJain: Boolean(row.is_jain),
    prepMinutes: Number(row.prep_minutes),
    allergens: parseAllergens(String(row.allergens_json ?? '[]')),
    specialInstructions: String(row.special_instructions ?? ''),
  }));
}

export interface SafetyEnforcementOptions {
  userAllergens?: AllergenKey[];
  dietaryPreference?: DietaryFilter;
  confirmAllergenOverride?: boolean;
  allowDietaryOverride?: boolean;
}

export function assertItemSafety(
  item: Pick<MenuItem, 'name' | 'vegType' | 'isVeg' | 'isJain' | 'allergens'>,
  safety?: SafetyEnforcementOptions
): void {
  if (!safety) return;
  const dietary = safety.dietaryPreference ?? 'all';
  if (dietary !== 'all' && !matchesDietaryFilter(item, dietary) && !safety.allowDietaryOverride) {
    throw new DietaryViolationError(
      `${item.name} does not match your ${dietary.toUpperCase()} dietary restriction.`,
      dietary
    );
  }
  const userAllergens = safety.userAllergens ?? [];
  if (userAllergens.length > 0 && !safety.confirmAllergenOverride) {
    const conflicts = item.allergens.filter((a) => userAllergens.includes(a));
    if (conflicts.length > 0) {
      throw new AllergenConflictError(
        `${item.name} contains ${conflicts.join(', ')}, which conflicts with your allergen protection profile.`,
        conflicts
      );
    }
  }
}

export function upsertCartItem(
  ownerKey: string,
  menuItemId: string,
  quantity: number,
  specialInstructions = '',
  safety?: SafetyEnforcementOptions
): CartItem[] {
  const item = getMenuItemById(menuItemId);
  if (!item) {
    throw new ItemNotFoundError(`Menu item '${menuItemId}' not found`);
  }
  const safeQty = Math.floor(quantity);
  if (safeQty <= 0) {
    db.prepare('DELETE FROM cart_items WHERE owner_key = ? AND menu_item_id = ?').run(
      ownerKey,
      item.id
    );
    return getCart(ownerKey);
  }
  if (!item.restaurantIsOpen) {
    throw new ClosedRestaurantError(
      `${item.restaurantName} is currently closed and not accepting orders.`
    );
  }
  assertItemSafety(item, safety);
  const cappedQty = Math.min(25, safeQty);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO cart_items (owner_key, menu_item_id, quantity, special_instructions, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(owner_key, menu_item_id)
    DO UPDATE SET quantity = excluded.quantity, special_instructions = excluded.special_instructions, updated_at = excluded.updated_at
  `).run(ownerKey, item.id, cappedQty, specialInstructions.trim().slice(0, 200), now);
  return getCart(ownerKey);
}

export function addToCart(
  ownerKey: string,
  menuItemId: string,
  deltaQty = 1,
  specialInstructions = '',
  safety?: SafetyEnforcementOptions
): CartItem[] {
  const item = getMenuItemById(menuItemId);
  if (!item) {
    throw new ItemNotFoundError(`Menu item '${menuItemId}' not found`);
  }
  if (!item.restaurantIsOpen) {
    throw new ClosedRestaurantError(
      `${item.restaurantName} is currently closed and not accepting orders.`
    );
  }
  assertItemSafety(item, safety);
  const existing = db
    .prepare(
      'SELECT quantity, special_instructions FROM cart_items WHERE owner_key = ? AND menu_item_id = ?'
    )
    .get(ownerKey, item.id) as { quantity: number; special_instructions: string } | undefined;
  const nextQty = (existing?.quantity ?? 0) + Math.max(1, Math.floor(deltaQty));
  const nextNotes = specialInstructions.trim() || existing?.special_instructions || '';
  return upsertCartItem(ownerKey, item.id, nextQty, nextNotes, safety);
}

export function clearCart(ownerKey: string): void {
  db.prepare('DELETE FROM cart_items WHERE owner_key = ?').run(ownerKey);
}

// Orders & Confirmation IDs
const CONFIRMATION_TTL_MS = 15 * 60 * 1000;

export function computeCartSignature(items: CartItem[]): string {
  const canonical = items
    .map((i) => `${i.menuItemId}:${i.restaurantId}:${i.quantity}:${i.price}`)
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function calculateOrderSummary(
  items: CartItem[],
  userLat?: number,
  userLng?: number
) {
  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : BASE_DELIVERY_FEE;
  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + deliveryFee + tax;

  const uniqueRestaurants = Array.from(new Set(items.map((i) => i.restaurantName)));
  const restaurantId = items[0].restaurantId;
  const restaurantName =
    uniqueRestaurants.length === 1
      ? uniqueRestaurants[0]
      : `${uniqueRestaurants[0]} + ${uniqueRestaurants.length - 1} more`;

  const restRow = db
    .prepare('SELECT lat, lng, city FROM restaurants WHERE id = ?')
    .get(restaurantId) as { lat: number; lng: number; city: string } | undefined;
  const maxPrep = items.reduce((m, i) => Math.max(m, i.prepMinutes || 15), 15);
  const etaMinutes =
    estimateDeliveryMinutes(
      maxPrep,
      restRow?.lat ?? 12.9716,
      restRow?.lng ?? 77.5946,
      restRow?.city,
      userLat,
      userLng
    ) + (uniqueRestaurants.length > 1 ? 10 : 0);

  return { subtotal, deliveryFee, tax, total, restaurantId, restaurantName, etaMinutes };
}

export function createOrderConfirmation(params: {
  ownerKey: string;
  userId: string;
  deliveryAddress: string;
  contactPhone: string;
  paymentMethod: 'cod' | 'card_demo';
  dietaryNotes?: string;
  userLat?: number;
  userLng?: number;
  userAllergens?: AllergenKey[];
  dietaryPreference?: DietaryFilter;
  userBudgetInr?: number | null;
  confirmAllergenOverride?: boolean;
}): OrderConfirmation {
  const items = getCart(params.ownerKey);
  if (items.length === 0) {
    throw new Error('Your cart is empty');
  }
  const closedItem = items.find((i) => !i.restaurantIsOpen);
  if (closedItem) {
    throw new ClosedRestaurantError(
      `${closedItem.restaurantName} is currently closed. Please remove its items before confirming an order.`
    );
  }
  if (params.userAllergens || (params.dietaryPreference && params.dietaryPreference !== 'all')) {
    for (const item of items) {
      assertItemSafety(item, {
        userAllergens: params.userAllergens,
        dietaryPreference: params.dietaryPreference,
        confirmAllergenOverride: params.confirmAllergenOverride,
      });
    }
  }
  if (!params.deliveryAddress.trim() || !params.contactPhone.trim()) {
    throw new Error('Delivery address and contact phone are required to prepare confirmation.');
  }

  const summary = calculateOrderSummary(items, params.userLat, params.userLng);
  const requiresHighValueConfirmation = summary.total > HIGH_VALUE_ORDER_THRESHOLD;
  const userBudgetInr =
    params.userBudgetInr !== undefined && params.userBudgetInr !== null && params.userBudgetInr > 0
      ? Math.round(params.userBudgetInr)
      : null;
  const exceedsUserBudget = userBudgetInr !== null ? summary.total > userBudgetInr : false;

  const confirmationId = `cfm_${crypto.randomBytes(12).toString('hex')}`;
  const cartSignature = computeCartSignature(items);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS).toISOString();

  db.prepare(`
    INSERT INTO order_confirmations (
      confirmation_id, user_id, owner_key, cart_signature,
      subtotal, delivery_fee, tax, total, eta_minutes,
      delivery_address, contact_phone, payment_method, dietary_notes,
      user_lat, user_lng, high_value_required, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    confirmationId,
    params.userId,
    params.ownerKey,
    cartSignature,
    summary.subtotal,
    summary.deliveryFee,
    summary.tax,
    summary.total,
    summary.etaMinutes,
    params.deliveryAddress.trim().slice(0, 240),
    params.contactPhone.trim().slice(0, 40),
    params.paymentMethod,
    (params.dietaryNotes ?? '').trim().slice(0, 240),
    params.userLat ?? null,
    params.userLng ?? null,
    requiresHighValueConfirmation ? 1 : 0,
    expiresAt,
    now.toISOString()
  );

  return {
    confirmationId,
    subtotal: summary.subtotal,
    deliveryFee: summary.deliveryFee,
    tax: summary.tax,
    total: summary.total,
    etaMinutes: summary.etaMinutes,
    deliveryAddress: params.deliveryAddress.trim().slice(0, 240),
    contactPhone: params.contactPhone.trim().slice(0, 40),
    paymentMethod: params.paymentMethod,
    dietaryNotes: (params.dietaryNotes ?? '').trim().slice(0, 240),
    userLat: params.userLat,
    userLng: params.userLng,
    requiresHighValueConfirmation,
    highValueThresholdInr: HIGH_VALUE_ORDER_THRESHOLD,
    exceedsUserBudget,
    userBudgetInr,
    expiresAt,
    items,
  };
}

export function createOrder(params: {
  ownerKey: string;
  userId: string;
  customerName: string;
  contactPhone: string;
  deliveryAddress: string;
  paymentMethod: 'cod' | 'card_demo';
  dietaryNotes: string;
  allergenSnapshot: AllergenKey[];
  dietaryPreference?: DietaryFilter;
  confirmAllergenOverride?: boolean;
  userLat?: number;
  userLng?: number;
  confirmationId?: string;
  requireConfirmation?: boolean;
  highValueConfirmed?: boolean;
}): OrderRecord {
  const items = getCart(params.ownerKey);
  if (items.length === 0) {
    throw new Error('Your cart is empty');
  }

  // Enforce closed-restaurant protection at checkout as well
  const closedItem = items.find((i) => !i.restaurantIsOpen);
  if (closedItem) {
    throw new ClosedRestaurantError(
      `${closedItem.restaurantName} is currently closed. Please remove its items before placing an order.`
    );
  }

  // Enforce dietary & allergen safety at checkout in backend code
  if (params.allergenSnapshot.length > 0 || (params.dietaryPreference && params.dietaryPreference !== 'all')) {
    for (const item of items) {
      assertItemSafety(item, {
        userAllergens: params.allergenSnapshot,
        dietaryPreference: params.dietaryPreference,
        confirmAllergenOverride: params.confirmAllergenOverride,
      });
    }
  }

  const cartSignature = computeCartSignature(items);
  const id = `ord_${crypto.randomBytes(6).toString('hex')}`;
  const orderNumber = `TG-${String(Math.floor(1000 + Math.random() * 9000))}`;
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    let effectiveLat = params.userLat;
    let effectiveLng = params.userLng;
    let effectiveAddress = params.deliveryAddress.trim().slice(0, 240);
    let effectivePhone = params.contactPhone.trim().slice(0, 40);
    let effectivePayment = params.paymentMethod;
    let effectiveNotes = params.dietaryNotes.trim().slice(0, 240);

    // Compute totals before consuming confirmationId so high-value rejection doesn't burn the token
    let precheckLat = effectiveLat;
    let precheckLng = effectiveLng;
    let cfmRow: Record<string, unknown> | undefined;

    if (params.requireConfirmation || params.confirmationId) {
      const cfmId = (params.confirmationId ?? '').trim();
      if (!cfmId) {
        throw new ConfirmationError('A valid confirmationId is required to place this order.');
      }
      cfmRow = db
        .prepare('SELECT * FROM order_confirmations WHERE confirmation_id = ?')
        .get(cfmId) as Record<string, unknown> | undefined;
      if (!cfmRow) {
        throw new ConfirmationError(`Invalid confirmationId '${cfmId}'.`);
      }
      if (String(cfmRow.user_id) !== params.userId || String(cfmRow.owner_key) !== params.ownerKey) {
        throw new ConfirmationError('This confirmationId does not belong to your account.');
      }
      if (cfmRow.consumed_at) {
        throw new ConfirmationError('This confirmationId has already been used.');
      }
      if (new Date(String(cfmRow.expires_at)).getTime() < Date.now()) {
        throw new ConfirmationError('This confirmationId has expired. Please request a new confirmation.');
      }
      if (String(cfmRow.cart_signature) !== cartSignature) {
        throw new ConfirmationError('Your cart changed since confirmation. Please request a new confirmationId.');
      }

      if (precheckLat === undefined && cfmRow.user_lat !== null && cfmRow.user_lat !== undefined) {
        precheckLat = Number(cfmRow.user_lat);
      }
      if (precheckLng === undefined && cfmRow.user_lng !== null && cfmRow.user_lng !== undefined) {
        precheckLng = Number(cfmRow.user_lng);
      }
    }

    const summary = calculateOrderSummary(items, precheckLat, precheckLng);

    // Enforce additional confirmation above ₹2,000 BEFORE consuming confirmationId
    if (summary.total > HIGH_VALUE_ORDER_THRESHOLD && params.highValueConfirmed !== true) {
      throw new HighValueConfirmationError(
        `Orders above ₹${HIGH_VALUE_ORDER_THRESHOLD.toLocaleString('en-IN')} require additional confirmation. Current total is ₹${summary.total.toLocaleString('en-IN')}. Pass highValueConfirmed=true to proceed.`,
        summary.total,
        HIGH_VALUE_ORDER_THRESHOLD
      );
    }

    if (cfmRow) {
      const cfmId = String(cfmRow.confirmation_id);
      const consumeRes = db
        .prepare(
          'UPDATE order_confirmations SET consumed_at = ? WHERE confirmation_id = ? AND consumed_at IS NULL'
        )
        .run(now, cfmId);
      if (Number(consumeRes.changes) !== 1) {
        throw new ConfirmationError('This confirmationId has already been consumed.');
      }
      effectiveLat = precheckLat;
      effectiveLng = precheckLng;
      if (!effectiveAddress) effectiveAddress = String(cfmRow.delivery_address);
      if (!effectivePhone) effectivePhone = String(cfmRow.contact_phone);
      effectivePayment = cfmRow.payment_method === 'card_demo' ? 'card_demo' : 'cod';
      if (!effectiveNotes) effectiveNotes = String(cfmRow.dietary_notes ?? '');
    }

    db.prepare(`
      INSERT INTO orders (
        id, order_number, user_id, restaurant_id, restaurant_name, status,
        payment_method, delivery_address, contact_phone, customer_name,
        dietary_notes, allergen_snapshot_json, subtotal, delivery_fee,
        tax, total, eta_minutes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      orderNumber,
      params.userId,
      summary.restaurantId,
      summary.restaurantName,
      effectivePayment,
      effectiveAddress,
      effectivePhone,
      params.customerName.trim().slice(0, 80),
      effectiveNotes,
      JSON.stringify(params.allergenSnapshot),
      summary.subtotal,
      summary.deliveryFee,
      summary.tax,
      summary.total,
      summary.etaMinutes,
      now,
      now
    );

    const insertOrderItem = db.prepare(`
      INSERT INTO order_items (
        id, order_id, menu_item_id, restaurant_id, restaurant_name, name, price,
        quantity, veg_type, is_veg, is_jain, prep_minutes, allergens_json, special_instructions
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of items) {
      insertOrderItem.run(
        `oi_${crypto.randomBytes(6).toString('hex')}`,
        id,
        item.menuItemId,
        item.restaurantId,
        item.restaurantName,
        item.name,
        item.price,
        item.quantity,
        item.vegType,
        item.isVeg ? 1 : 0,
        item.isJain ? 1 : 0,
        item.prepMinutes,
        JSON.stringify(item.allergens),
        item.specialInstructions
      );
    }

    db.prepare('DELETE FROM cart_items WHERE owner_key = ?').run(params.ownerKey);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getOrderById(id, params.userId)!;
}

function hydrateOrder(row: Record<string, unknown>): OrderRecord {
  const itemRows = db
    .prepare('SELECT * FROM order_items WHERE order_id = ?')
    .all(String(row.id)) as Record<string, unknown>[];

  const items: CartItem[] = itemRows.map((it) => ({
    menuItemId: String(it.menu_item_id),
    restaurantId: String(it.restaurant_id),
    restaurantName: String(it.restaurant_name),
    restaurantIsOpen: true,
    name: String(it.name),
    price: Number(it.price),
    quantity: Number(it.quantity),
    vegType: (it.veg_type as VegType) || 'nonveg',
    isVeg: Boolean(it.is_veg),
    isJain: Boolean(it.is_jain),
    prepMinutes: Number(it.prep_minutes),
    allergens: parseAllergens(String(it.allergens_json ?? '[]')),
    specialInstructions: String(it.special_instructions ?? ''),
  }));

  return {
    id: String(row.id),
    orderNumber: String(row.order_number),
    userId: String(row.user_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    status: row.status as OrderStatus,
    paymentMethod: row.payment_method as 'cod' | 'card_demo',
    deliveryAddress: String(row.delivery_address),
    contactPhone: String(row.contact_phone),
    customerName: String(row.customer_name),
    dietaryNotes: String(row.dietary_notes ?? ''),
    allergenSnapshot: parseAllergens(String(row.allergen_snapshot_json ?? '[]')),
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    etaMinutes: Number(row.eta_minutes),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    cancelReason: String(row.cancel_reason ?? ''),
    items,
  };
}

export function listOrdersForUser(userId: string): OrderRecord[] {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(userId) as Record<string, unknown>[];
  return rows.map(hydrateOrder);
}

export function getOrderById(orderId: string, userId: string): OrderRecord | null {
  const row = db
    .prepare(
      'SELECT * FROM orders WHERE (id = ? OR UPPER(order_number) = UPPER(?)) AND user_id = ?'
    )
    .get(orderId, orderId, userId) as Record<string, unknown> | undefined;
  return row ? hydrateOrder(row) : null;
}

export function advanceOrderStatus(orderId: string, userId: string): OrderRecord | null {
  const existing = getOrderById(orderId, userId);
  if (!existing) return null;
  if (existing.status === 'cancelled') {
    throw new OrderStateError(`Order ${existing.orderNumber} has been cancelled and cannot advance.`);
  }
  const orderFlow: OrderStatus[] = [
    'confirmed',
    'preparing',
    'out_for_delivery',
    'delivered',
  ];
  const idx = orderFlow.indexOf(existing.status);
  if (idx < 0 || idx === orderFlow.length - 1) return existing;
  const nextStatus = orderFlow[idx + 1];
  const nextEta =
    nextStatus === 'preparing'
      ? Math.max(10, existing.etaMinutes - 6)
      : nextStatus === 'out_for_delivery'
        ? Math.max(6, Math.round(existing.etaMinutes / 3))
        : 0;
  db.prepare(
    'UPDATE orders SET status = ?, eta_minutes = ?, updated_at = ? WHERE id = ? AND user_id = ?'
  ).run(nextStatus, nextEta, new Date().toISOString(), existing.id, userId);
  return getOrderById(existing.id, userId);
}

export function cancelOrder(
  orderId: string,
  userId: string,
  reason = ''
): OrderRecord | null {
  const existing = getOrderById(orderId, userId);
  if (!existing) return null;
  if (existing.status === 'cancelled') {
    throw new OrderStateError(`Order ${existing.orderNumber} is already cancelled.`);
  }
  if (existing.status === 'out_for_delivery' || existing.status === 'delivered') {
    throw new OrderStateError(
      `Order ${existing.orderNumber} is already ${existing.status.replace(/_/g, ' ')} and cannot be cancelled.`
    );
  }
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE orders SET status = 'cancelled', eta_minutes = 0, cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ? AND user_id = ?"
  ).run(now, reason.trim().slice(0, 200), now, existing.id, userId);
  return getOrderById(existing.id, userId);
}

// Persistent multi-turn chat history (authenticated users)
export interface PersistedChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  suggestedItems: MenuItem[];
  toolTraces: Array<{ tool: string; args: Record<string, unknown>; summary: string }>;
}

export function saveChatMessage(
  userId: string,
  msg: {
    role: 'user' | 'assistant';
    content: string;
    suggestedItems?: MenuItem[];
    toolTraces?: Array<{ tool: string; args: Record<string, unknown>; summary: string }>;
  }
): PersistedChatMessage {
  const id = `msg_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_messages (id, user_id, role, content, suggested_items_json, tool_traces_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    msg.role,
    msg.content.slice(0, 4000),
    JSON.stringify((msg.suggestedItems ?? []).slice(0, 6)),
    JSON.stringify((msg.toolTraces ?? []).slice(0, 12)),
    now
  );
  return {
    id,
    role: msg.role,
    content: msg.content.slice(0, 4000),
    timestamp: now,
    suggestedItems: (msg.suggestedItems ?? []).slice(0, 6),
    toolTraces: (msg.toolTraces ?? []).slice(0, 12),
  };
}

export function listChatMessages(userId: string, limit = 40): PersistedChatMessage[] {
  const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
  const rows = db
    .prepare(
      `SELECT id, role, content, suggested_items_json, tool_traces_json, created_at
       FROM chat_messages
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(userId, safeLimit) as Record<string, unknown>[];

  return rows.reverse().map((r) => {
    let suggestedItems: MenuItem[] = [];
    let toolTraces: Array<{ tool: string; args: Record<string, unknown>; summary: string }> = [];
    try {
      const parsed = JSON.parse(String(r.suggested_items_json ?? '[]'));
      if (Array.isArray(parsed)) suggestedItems = parsed;
    } catch {
      suggestedItems = [];
    }
    try {
      const parsed = JSON.parse(String(r.tool_traces_json ?? '[]'));
      if (Array.isArray(parsed)) toolTraces = parsed;
    } catch {
      toolTraces = [];
    }
    return {
      id: String(r.id),
      role: (r.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: String(r.content),
      timestamp: String(r.created_at),
      suggestedItems,
      toolTraces,
    };
  });
}

export function clearChatMessages(userId: string): void {
  db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(userId);
}
