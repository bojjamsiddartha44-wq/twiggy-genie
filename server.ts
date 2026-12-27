import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { createServer as createViteServer } from 'vite';
import {
  AllergenConflictError,
  ClosedRestaurantError,
  ConfirmationError,
  DATASET_VERSION,
  DietaryViolationError,
  HighValueConfirmationError,
  ItemNotFoundError,
  OrderStateError,
  addToCart,
  advanceOrderStatus,
  authenticateUser,
  cancelOrder,
  clearCart,
  clearChatMessages,
  createOrder,
  createOrderConfirmation,
  createSession,
  createUser,
  deleteSession,
  getCart,
  getDatasetCounts,
  getOrderById,
  getRestaurantWithMenu,
  getUserBySessionToken,
  listChatMessages,
  listOrdersForUser,
  listRestaurants,
  migrateGuestCartToUser,
  saveChatMessage,
  searchMenuItems,
  updateUserPreferences,
  upsertCartItem,
} from './server/db.ts';
import { runGenieChat } from './server/gemini.ts';
import { MCP_TOOLS, createMcpServer, type McpContext } from './server/mcp.ts';
import type { AllergenKey, DietaryFilter, UserProfile } from './src/types.ts';
import { normalizeAllergenKey, parseCoordinates } from './src/utils/dietary.ts';

dotenv.config();

export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function getSessionToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.twiggy_session;
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `twiggy_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${7 * 24 * 60 * 60}`
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    'twiggy_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
  );
}

function getGuestKey(req: Request, res: Response): string {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.twiggy_guest && /^[a-zA-Z0-9_-]{8,64}$/.test(cookies.twiggy_guest)) {
    return `guest:${cookies.twiggy_guest}`;
  }
  const headerGuest = req.headers['x-guest-id'];
  if (typeof headerGuest === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(headerGuest)) {
    return `guest:${headerGuest}`;
  }
  const generated = crypto.randomBytes(12).toString('hex');
  res.setHeader(
    'Set-Cookie',
    `twiggy_guest=${generated}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${14 * 24 * 60 * 60}`
  );
  return `guest:${generated}`;
}

function sanitizeAllergens(value: unknown): AllergenKey[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .filter((v): v is string => typeof v === 'string')
        .map((v) => normalizeAllergenKey(v))
        .filter((v): v is AllergenKey => v !== null)
    )
  );
}

function sanitizeDietary(value: unknown): DietaryFilter {
  if (value === 'veg' || value === 'egg' || value === 'jain') return value;
  return 'all';
}

interface AuthedRequest extends Request {
  user: UserProfile | null;
  ownerKey: string;
  hasExplicitIdentity: boolean;
  hasBearerAuth: boolean;
}

function attachIdentity(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const hasBearerHeader = Boolean(authHeader && authHeader.startsWith('Bearer '));
  const token = getSessionToken(req);
  const user = getUserBySessionToken(token);
  const cookies = parseCookies(req.headers.cookie);
  const headerGuest = req.headers['x-guest-id'];
  const hasGuestHeader =
    typeof headerGuest === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(headerGuest);
  const hasGuestCookie =
    Boolean(cookies.twiggy_guest) && /^[a-zA-Z0-9_-]{8,64}$/.test(cookies.twiggy_guest);
  const isMcpPath = req.path === '/mcp' || req.path.startsWith('/mcp');
  const authedReq = req as AuthedRequest;
  authedReq.user = user;
  authedReq.hasBearerAuth = Boolean(user && hasBearerHeader);
  authedReq.hasExplicitIdentity = Boolean(user) || hasGuestCookie || hasGuestHeader;
  // Do not mint anonymous guest cookies for unauthenticated MCP API calls
  authedReq.ownerKey = user
    ? `user:${user.id}`
    : isMcpPath && !hasGuestCookie && !hasGuestHeader
      ? 'anonymous:mcp'
      : getGuestKey(req, res);
  next();
}

function csrfCheck(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  if (req.headers['x-requested-with']) return next();
  const origin = req.headers.origin;
  const host =
    (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      // fall through
    }
    res.status(403).json({ error: 'Cross-origin mutation blocked.' });
    return;
  }
  next();
}

app.use('/api', csrfCheck, attachIdentity);
app.use('/mcp', csrfCheck, attachIdentity);

// Health check
app.get('/api/health', (_req, res) => {
  const counts = getDatasetCounts();
  res.json({
    status: 'ok',
    service: 'twiggy-genie-api',
    datasetVersion: DATASET_VERSION,
    mcpEndpoint: '/mcp',
    mcpAlias: '/api/mcp',
    mcpTransport: 'streamable-http',
    mcpSdk: '@modelcontextprotocol/sdk',
    mcpTools: MCP_TOOLS.length,
    ...counts,
  });
});

// Auth routes
app.get('/api/auth/me', (req, res) => {
  const { user } = req as AuthedRequest;
  res.json({ user });
});

app.post('/api/auth/signup', (req, res) => {
  const { name, email, password, phone = '', defaultAddress = '' } = req.body ?? {};
  if (typeof name !== 'string' || name.trim().length < 2) {
    res
      .status(400)
      .json({ error: 'Please enter your full name (at least 2 characters).' });
    return;
  }
  if (
    typeof email !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  try {
    const user = createUser(
      name.slice(0, 80),
      email.slice(0, 120),
      password,
      typeof phone === 'string' ? phone.slice(0, 40) : '',
      typeof defaultAddress === 'string' ? defaultAddress.slice(0, 240) : ''
    );
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.twiggy_guest) {
      migrateGuestCartToUser(`guest:${cookies.twiggy_guest}`, user.id);
    }
    const token = createSession(user.id);
    setSessionCookie(res, token);
    res.status(201).json({ user, token });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE constraint')) {
      res
        .status(409)
        .json({ error: 'An account with this email already exists.' });
      return;
    }
    res.status(500).json({ error: 'Could not create account right now.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  if (
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    !email.trim() ||
    !password
  ) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  const user = authenticateUser(email, password);
  if (!user) {
    res.status(401).json({ error: 'Incorrect email or password.' });
    return;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.twiggy_guest) {
    migrateGuestCartToUser(`guest:${cookies.twiggy_guest}`, user.id);
  }
  const token = createSession(user.id);
  setSessionCookie(res, token);
  res.json({ user, token });
});

app.post('/api/auth/logout', (req, res) => {
  const token = getSessionToken(req);
  if (token) {
    deleteSession(token);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.patch('/api/auth/preferences', (req, res) => {
  const { user } = req as AuthedRequest;
  if (!user) {
    res.status(401).json({ error: 'Sign in required to save preferences.' });
    return;
  }
  const allergens =
    req.body?.allergens !== undefined
      ? sanitizeAllergens(req.body.allergens)
      : user.allergens;
  const dietary =
    req.body?.dietaryPreference !== undefined
      ? sanitizeDietary(req.body.dietaryPreference)
      : user.dietaryPreference;
  const defaultAddress =
    typeof req.body?.defaultAddress === 'string'
      ? req.body.defaultAddress.slice(0, 240)
      : undefined;
  const phone =
    typeof req.body?.phone === 'string' ? req.body.phone.slice(0, 40) : undefined;
  const name =
    typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
      ? req.body.name.trim().slice(0, 80)
      : undefined;
  let maxBudgetInr: number | null | undefined = undefined;
  if (req.body?.maxBudgetInr === null || req.body?.maxBudgetInr === '') {
    maxBudgetInr = null;
  } else if (req.body?.maxBudgetInr !== undefined) {
    const parsed = Number(req.body.maxBudgetInr);
    maxBudgetInr = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }
  const updated = updateUserPreferences(
    user.id,
    allergens,
    dietary,
    defaultAddress,
    phone,
    name,
    maxBudgetInr
  );
  res.json({ user: updated });
});

// Restaurants & Menu
app.get('/api/restaurants', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
  const city = typeof req.query.city === 'string' ? req.query.city.slice(0, 40) : '';
  const cuisine =
    typeof req.query.cuisine === 'string' ? req.query.cuisine.slice(0, 40) : '';
  const openOnly = req.query.openOnly === 'true' || req.query.openOnly === '1';
  const dietary = sanitizeDietary(req.query.dietary);
  const maxPriceBandRaw = Number(req.query.maxPriceBand ?? req.query.priceBand);
  const maxPriceBand =
    Number.isFinite(maxPriceBandRaw) && maxPriceBandRaw >= 1 && maxPriceBandRaw <= 4
      ? Math.round(maxPriceBandRaw)
      : undefined;
  const minRatingRaw = Number(req.query.minRating);
  const minRating =
    Number.isFinite(minRatingRaw) && minRatingRaw > 0
      ? Math.min(5, minRatingRaw)
      : undefined;
  const maxEtaRaw = Number(req.query.maxDeliveryMinutes ?? req.query.maxEta);
  const maxDeliveryMinutes =
    Number.isFinite(maxEtaRaw) && maxEtaRaw > 0 ? Math.round(maxEtaRaw) : undefined;
  const limitRaw = Number(req.query.limit);
  const offsetRaw = Number(req.query.offset);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 120;
  const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;
  const { userLat, userLng } = parseCoordinates(req.query.userLat, req.query.userLng);

  res.json(
    listRestaurants({
      query: q,
      city,
      cuisine,
      openOnly,
      dietary,
      maxPriceBand,
      minRating,
      maxDeliveryMinutes,
      limit,
      offset,
      userLat,
      userLng,
    })
  );
});

app.get('/api/restaurants/:id', (req, res) => {
  const id = req.params.id.slice(0, 80);
  const { userLat, userLng } = parseCoordinates(req.query.userLat, req.query.userLng);
  const restaurant = getRestaurantWithMenu(id, userLat, userLng);
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  res.json({ restaurant });
});

app.get('/api/menu/search', (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
  const city = typeof req.query.city === 'string' ? req.query.city.slice(0, 40) : '';
  const cuisine =
    typeof req.query.cuisine === 'string' ? req.query.cuisine.slice(0, 40) : '';
  const openOnly = req.query.openOnly === 'true' || req.query.openOnly === '1';
  const dietary = sanitizeDietary(req.query.dietary);
  const excludeRaw =
    typeof req.query.excludeAllergens === 'string'
      ? req.query.excludeAllergens.split(',').filter(Boolean)
      : [];
  const excludeAllergens = sanitizeAllergens(excludeRaw);
  const maxPriceRaw = Number(req.query.maxPrice ?? req.query.maxPriceInr);
  const maxPrice =
    Number.isFinite(maxPriceRaw) && maxPriceRaw > 0 ? Math.round(maxPriceRaw) : 100000;
  const maxSpiceRaw =
    req.query.maxSpice !== undefined ? Number(req.query.maxSpice) : undefined;
  const maxSpice =
    maxSpiceRaw !== undefined && Number.isFinite(maxSpiceRaw) ? maxSpiceRaw : undefined;

  res.json({
    items: searchMenuItems({
      query,
      city,
      cuisine,
      openOnly,
      dietary,
      excludeAllergens,
      maxPrice,
      maxSpice,
      limit: 100,
    }),
  });
});

// Cart routes
app.get('/api/cart', (req, res) => {
  const { ownerKey } = req as AuthedRequest;
  res.json({ items: getCart(ownerKey) });
});

app.post('/api/cart/items', (req, res) => {
  const { user, ownerKey } = req as AuthedRequest;
  const {
    menuItemId,
    quantity = 1,
    specialInstructions = '',
    confirmAllergenOverride = false,
    allowDietaryOverride = false,
  } = req.body ?? {};
  if (typeof menuItemId !== 'string' || !menuItemId.trim()) {
    res.status(400).json({ error: 'menuItemId is required.' });
    return;
  }
  const safety = user
    ? {
        userAllergens: user.allergens,
        dietaryPreference: user.dietaryPreference,
        confirmAllergenOverride: confirmAllergenOverride === true,
        allowDietaryOverride: allowDietaryOverride === true,
      }
    : undefined;
  try {
    const items = addToCart(
      ownerKey,
      menuItemId.trim(),
      Number.isFinite(Number(quantity)) ? Number(quantity) : 1,
      typeof specialInstructions === 'string' ? specialInstructions : '',
      safety
    );
    res.json({ items });
  } catch (err) {
    if (err instanceof ClosedRestaurantError) {
      res.status(400).json({ error: err.message, blockedByClosedRestaurant: true });
      return;
    }
    if (err instanceof AllergenConflictError) {
      res.status(409).json({
        error: err.message,
        blockedByAllergenProtection: true,
        conflictingAllergens: err.conflictingAllergens,
      });
      return;
    }
    if (err instanceof DietaryViolationError) {
      res.status(409).json({
        error: err.message,
        blockedByDietaryRestriction: true,
        dietaryPreference: err.dietaryPreference,
      });
      return;
    }
    if (err instanceof ItemNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to add item.' });
  }
});

app.put('/api/cart/items/:menuItemId', (req, res) => {
  const { user, ownerKey } = req as unknown as AuthedRequest;
  const menuItemId = req.params.menuItemId;
  const {
    quantity,
    specialInstructions = '',
    confirmAllergenOverride = false,
    allowDietaryOverride = false,
  } = req.body ?? {};
  if (!Number.isFinite(Number(quantity))) {
    res.status(400).json({ error: 'Valid numeric quantity is required.' });
    return;
  }
  const safety = user
    ? {
        userAllergens: user.allergens,
        dietaryPreference: user.dietaryPreference,
        confirmAllergenOverride: confirmAllergenOverride === true,
        allowDietaryOverride: allowDietaryOverride === true,
      }
    : undefined;
  try {
    const items = upsertCartItem(
      ownerKey,
      menuItemId,
      Number(quantity),
      typeof specialInstructions === 'string' ? specialInstructions : '',
      safety
    );
    res.json({ items });
  } catch (err) {
    if (err instanceof ClosedRestaurantError) {
      res.status(400).json({ error: err.message, blockedByClosedRestaurant: true });
      return;
    }
    if (err instanceof AllergenConflictError) {
      res.status(409).json({
        error: err.message,
        blockedByAllergenProtection: true,
        conflictingAllergens: err.conflictingAllergens,
      });
      return;
    }
    if (err instanceof DietaryViolationError) {
      res.status(409).json({
        error: err.message,
        blockedByDietaryRestriction: true,
        dietaryPreference: err.dietaryPreference,
      });
      return;
    }
    if (err instanceof ItemNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update item.' });
  }
});

app.delete('/api/cart', (req, res) => {
  const { ownerKey } = req as AuthedRequest;
  clearCart(ownerKey);
  res.json({ items: [] });
});

// Orders routes (authenticated users only)
app.get('/api/orders', (req, res) => {
  const { user } = req as AuthedRequest;
  if (!user) {
    res.status(401).json({ error: 'Sign in required to view orders.' });
    return;
  }
  res.json({ orders: listOrdersForUser(user.id) });
});

app.get('/api/orders/:orderId', (req, res) => {
  const { user } = req as unknown as AuthedRequest;
  if (!user) {
    res.status(401).json({ error: 'Sign in required to track orders.' });
    return;
  }
  const order = getOrderById(req.params.orderId, user.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  res.json({ order });
});

app.post('/api/orders/confirm', (req, res) => {
  const { user, ownerKey } = req as AuthedRequest;
  if (!user) {
    res
      .status(401)
      .json({ error: 'Please sign in to generate an order confirmation.' });
    return;
  }
  const {
    contactPhone = user.phone,
    deliveryAddress = user.defaultAddress,
    paymentMethod = 'cod',
    dietaryNotes = '',
    userLat: rawLat,
    userLng: rawLng,
    confirmAllergenOverride = false,
  } = req.body ?? {};
  const { userLat, userLng } = parseCoordinates(rawLat, rawLng);

  try {
    const confirmation = createOrderConfirmation({
      ownerKey,
      userId: user.id,
      contactPhone: typeof contactPhone === 'string' ? contactPhone : '',
      deliveryAddress: typeof deliveryAddress === 'string' ? deliveryAddress : '',
      paymentMethod: paymentMethod === 'card_demo' ? 'card_demo' : 'cod',
      dietaryNotes: typeof dietaryNotes === 'string' ? dietaryNotes : '',
      userLat,
      userLng,
      userAllergens: user.allergens,
      dietaryPreference: user.dietaryPreference,
      userBudgetInr: user.maxBudgetInr,
      confirmAllergenOverride: confirmAllergenOverride === true,
    });
    res.status(201).json({ confirmation });
  } catch (err) {
    if (err instanceof AllergenConflictError) {
      res.status(409).json({
        error: err.message,
        blockedByAllergenProtection: true,
        conflictingAllergens: err.conflictingAllergens,
      });
      return;
    }
    if (err instanceof DietaryViolationError) {
      res.status(409).json({
        error: err.message,
        blockedByDietaryRestriction: true,
        dietaryPreference: err.dietaryPreference,
      });
      return;
    }
    res
      .status(400)
      .json({ error: err instanceof Error ? err.message : 'Unable to prepare confirmation.' });
  }
});

app.post('/api/orders', (req, res) => {
  const { user, ownerKey } = req as AuthedRequest;
  if (!user) {
    res
      .status(401)
      .json({ error: 'Please sign in or create an account to confirm your order.' });
    return;
  }
  const {
    customerName = user.name,
    contactPhone = user.phone,
    deliveryAddress = user.defaultAddress,
    paymentMethod = 'cod',
    dietaryNotes = '',
    allergens = user.allergens,
    userLat: rawLat,
    userLng: rawLng,
    confirmationId,
    highValueConfirmed = false,
    confirmAllergenOverride = false,
  } = req.body ?? {};
  const { userLat, userLng } = parseCoordinates(rawLat, rawLng);

  if (typeof customerName !== 'string' || customerName.trim().length < 2) {
    res.status(400).json({ error: 'Please enter the recipient name.' });
    return;
  }
  if (typeof contactPhone !== 'string' || contactPhone.trim().length < 7) {
    res.status(400).json({ error: 'Please enter a valid contact phone number.' });
    return;
  }
  if (typeof deliveryAddress !== 'string' || deliveryAddress.trim().length < 6) {
    res.status(400).json({ error: 'Please enter a complete delivery address.' });
    return;
  }

  try {
    const order = createOrder({
      ownerKey,
      userId: user.id,
      customerName,
      contactPhone,
      deliveryAddress,
      paymentMethod: paymentMethod === 'card_demo' ? 'card_demo' : 'cod',
      dietaryNotes: typeof dietaryNotes === 'string' ? dietaryNotes : '',
      allergenSnapshot: Array.from(new Set([...user.allergens, ...sanitizeAllergens(allergens)])),
      dietaryPreference: user.dietaryPreference,
      confirmAllergenOverride: confirmAllergenOverride === true,
      userLat,
      userLng,
      confirmationId: typeof confirmationId === 'string' ? confirmationId : undefined,
      // Strictly require a server-issued confirmationId for every order
      requireConfirmation: true,
      highValueConfirmed: highValueConfirmed === true,
    });
    res.status(201).json({ order });
  } catch (err) {
    if (err instanceof HighValueConfirmationError) {
      res.status(409).json({
        error: err.message,
        requiresHighValueConfirmation: true,
        totalInr: err.totalInr,
        thresholdInr: err.thresholdInr,
      });
      return;
    }
    if (err instanceof AllergenConflictError) {
      res.status(409).json({
        error: err.message,
        blockedByAllergenProtection: true,
        conflictingAllergens: err.conflictingAllergens,
      });
      return;
    }
    if (err instanceof DietaryViolationError) {
      res.status(409).json({
        error: err.message,
        blockedByDietaryRestriction: true,
        dietaryPreference: err.dietaryPreference,
      });
      return;
    }
    const status = err instanceof ConfirmationError ? 400 : 400;
    res
      .status(status)
      .json({ error: err instanceof Error ? err.message : 'Unable to place order.' });
  }
});

app.post('/api/orders/:orderId/advance', (req, res) => {
  const { user } = req as unknown as AuthedRequest;
  if (!user) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }
  try {
    const updated = advanceOrderStatus(req.params.orderId, user.id);
    if (!updated) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order: updated });
  } catch (err) {
    if (err instanceof OrderStateError) {
      res.status(409).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: 'Unable to advance order.' });
  }
});

app.post('/api/orders/:orderId/cancel', (req, res) => {
  const { user } = req as unknown as AuthedRequest;
  if (!user) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
  try {
    const cancelled = cancelOrder(req.params.orderId, user.id, reason);
    if (!cancelled) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order: cancelled });
  } catch (err) {
    if (err instanceof OrderStateError) {
      res.status(409).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: 'Unable to cancel order.' });
  }
});

// Official @modelcontextprotocol/sdk Streamable HTTP transport
// Primary endpoint: /mcp | Backwards-compatible alias: /api/mcp
interface McpSessionEntry {
  transport: StreamableHTTPServerTransport;
  ownerKey: string;
  context: McpContext;
}

const mcpSessions = new Map<string, McpSessionEntry>();

function buildMcpContext(req: AuthedRequest, requireBearerForAuth = false): McpContext {
  const { user, ownerKey, hasExplicitIdentity, hasBearerAuth } = req;
  const isAuthed = requireBearerForAuth ? hasBearerAuth : Boolean(user);
  const resolvedOwnerKey =
    isAuthed && user
      ? `user:${user.id}`
      : requireBearerForAuth
        ? 'guest:mcp'
        : ownerKey;
  return {
    ownerKey: resolvedOwnerKey,
    userId: isAuthed && user ? user.id : 'anonymous:mcp',
    userAllergens: isAuthed && user ? user.allergens : [],
    dietaryPreference: isAuthed && user ? user.dietaryPreference : 'all',
    userBudgetInr: isAuthed && user ? user.maxBudgetInr : null,
    userName: isAuthed && user ? user.name : undefined,
    userAddress: isAuthed && user ? user.defaultAddress : undefined,
    userPhone: isAuthed && user ? user.phone : undefined,
    isAuthenticated: isAuthed,
    hasBearerAuth,
    hasCartIdentity: isAuthed || hasExplicitIdentity,
  };
}

const handleMcpToolsList = (_req: Request, res: Response) => {
  res.json({
    protocolVersion: '2025-03-26',
    endpoint: '/mcp',
    aliasEndpoint: '/api/mcp',
    transport: 'streamable-http',
    sdk: '@modelcontextprotocol/sdk',
    auth: 'Bearer token required for add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order',
    tools: MCP_TOOLS,
  });
};

app.get('/mcp/tools', handleMcpToolsList);
app.get('/api/mcp/tools', handleMcpToolsList);

const handleMcpPost = async (req: Request, res: Response) => {
  const authedReq = req as AuthedRequest;
  const sessionId =
    typeof req.headers['mcp-session-id'] === 'string'
      ? req.headers['mcp-session-id']
      : undefined;
  // Require verified Bearer token for protected MCP operations on both /mcp and /api/mcp
  const currentCtx = buildMcpContext(authedReq, true);

  try {
    if (sessionId) {
      const existing = mcpSessions.get(sessionId);
      if (!existing) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32001, message: 'MCP session not found. Please initialize a new session.' },
          id: null,
        });
        return;
      }
      // Prevent cross-user MCP session hijacking
      if (existing.ownerKey !== currentCtx.ownerKey) {
        res.status(403).json({
          jsonrpc: '2.0',
          error: { code: -32003, message: 'MCP session belongs to a different identity.' },
          id: null,
        });
        return;
      }
      existing.context = currentCtx;
      await existing.transport.handleRequest(req, res, req.body);
      return;
    }

    if (!isInitializeRequest(req.body)) {
      res.status(400).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Bad Request: Missing mcp-session-id header for non-initialize request.',
        },
        id: null,
      });
      return;
    }

    let entry!: McpSessionEntry;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (initializedId) => {
        mcpSessions.set(initializedId, entry);
      },
    });

    entry = {
      transport,
      ownerKey: currentCtx.ownerKey,
      context: currentCtx,
    };

    transport.onclose = () => {
      if (transport.sessionId) {
        mcpSessions.delete(transport.sessionId);
      }
    };

    const mcpServer = createMcpServer(() => entry.context);
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP Streamable HTTP error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error.' },
        id: null,
      });
    }
  }
};

const handleMcpGet = async (req: Request, res: Response) => {
  const authedReq = req as AuthedRequest;
  const sessionId =
    typeof req.headers['mcp-session-id'] === 'string'
      ? req.headers['mcp-session-id']
      : undefined;
  if (!sessionId || !mcpSessions.has(sessionId)) {
    res.status(400).send('Invalid or missing mcp-session-id header.');
    return;
  }
  const existing = mcpSessions.get(sessionId)!;
  const currentCtx = buildMcpContext(authedReq, true);
  if (existing.ownerKey !== currentCtx.ownerKey) {
    res.status(403).send('MCP session belongs to a different identity.');
    return;
  }
  await existing.transport.handleRequest(req, res);
};

const handleMcpDelete = async (req: Request, res: Response) => {
  const authedReq = req as AuthedRequest;
  const sessionId =
    typeof req.headers['mcp-session-id'] === 'string'
      ? req.headers['mcp-session-id']
      : undefined;
  if (!sessionId || !mcpSessions.has(sessionId)) {
    res.status(404).send('MCP session not found.');
    return;
  }
  const existing = mcpSessions.get(sessionId)!;
  const currentCtx = buildMcpContext(authedReq, true);
  if (existing.ownerKey !== currentCtx.ownerKey) {
    res.status(403).send('MCP session belongs to a different identity.');
    return;
  }
  await existing.transport.handleRequest(req, res);
  mcpSessions.delete(sessionId);
};

app.post('/mcp', handleMcpPost);
app.get('/mcp', handleMcpGet);
app.delete('/mcp', handleMcpDelete);
app.post('/api/mcp', handleMcpPost);
app.get('/api/mcp', handleMcpGet);
app.delete('/api/mcp', handleMcpDelete);

// Persistent multi-turn chat history (authenticated users)
app.get('/api/chat/history', (req, res) => {
  const { user } = req as AuthedRequest;
  if (!user) {
    res.json({ messages: [] });
    return;
  }
  res.json({ messages: listChatMessages(user.id) });
});

app.delete('/api/chat/history', (req, res) => {
  const { user } = req as AuthedRequest;
  if (!user) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }
  clearChatMessages(user.id);
  res.json({ ok: true });
});

// Gemini AI Chat Assistant route
app.post('/api/chat', async (req, res) => {
  const { user, ownerKey, hasBearerAuth } = req as AuthedRequest;
  const {
    message,
    history = [],
    activeAllergens = [],
    activeDietary = 'all',
    userLat: rawLat,
    userLng: rawLng,
  } = req.body ?? {};
  const { userLat, userLng } = parseCoordinates(rawLat, rawLng);

  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Please type a food request or question.' });
    return;
  }

  const trimmedMsg = message.trim().slice(0, 600);
  const clientHistory = Array.isArray(history)
    ? history
        .filter(
          (m): m is { role: 'user' | 'assistant'; content: string } =>
            Boolean(m) &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string'
        )
        .slice(-8)
    : [];
  const safeHistory = user
    ? listChatMessages(user.id, 8).map((m) => ({ role: m.role, content: m.content }))
    : clientHistory;

  const ctx: McpContext = {
    ownerKey,
    userId: user?.id ?? ownerKey,
    userAllergens: user ? user.allergens : sanitizeAllergens(activeAllergens),
    dietaryPreference: user ? user.dietaryPreference : sanitizeDietary(activeDietary),
    userBudgetInr: user?.maxBudgetInr ?? null,
    userName: user?.name,
    userAddress: user?.defaultAddress,
    userPhone: user?.phone,
    userLat,
    userLng,
    isAuthenticated: Boolean(user),
    hasBearerAuth,
    hasCartIdentity: true,
  };

  try {
    if (user) {
      saveChatMessage(user.id, { role: 'user', content: trimmedMsg });
    }
    const result = await runGenieChat({
      message: trimmedMsg,
      history: safeHistory,
      context: ctx,
    });
    if (user) {
      saveChatMessage(user.id, {
        role: 'assistant',
        content: result.reply,
        suggestedItems: result.suggestedItems,
        toolTraces: result.toolTraces,
      });
    }
    res.json(result);
  } catch (err) {
    const errorMsg =
      err instanceof Error ? err.message : 'Unable to reach Gemini AI right now.';
    const status = errorMsg.includes('GEMINI_API_KEY') ? 503 : 502;
    res.status(status).json({ error: errorMsg });
  }
});

// Serve Vite in dev or static dist in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Twiggy Genie server running on http://localhost:${port}`);
  });
}

const isMainModule =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
