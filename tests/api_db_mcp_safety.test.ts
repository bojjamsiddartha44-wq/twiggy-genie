import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

// Point SQLite to an isolated temp database BEFORE importing server/db
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twiggy-test-'));
process.env.TWIGGY_DB_PATH = path.join(tempDir, 'test.sqlite');

const { app } = await import('../server.ts');
const {
  AllergenConflictError,
  ClosedRestaurantError,
  ConfirmationError,
  DATASET_VERSION,
  DietaryViolationError,
  HighValueConfirmationError,
  OrderStateError,
  addToCart,
  advanceOrderStatus,
  cancelOrder,
  clearCart,
  createOrder,
  createOrderConfirmation,
  createUser,
  db,
  getDatasetCounts,
  getRestaurantWithMenu,
  listChatMessages,
  listRestaurants,
  saveChatMessage,
  upsertCartItem,
} = await import('../server/db.ts');

const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const { port } = server.address() as AddressInfo;
const baseUrl = `http://127.0.0.1:${port}`;
const mcpUrl = new URL(`${baseUrl}/mcp`);
const mcpAliasUrl = new URL(`${baseUrl}/api/mcp`);

const EXPECTED_MCP_TOOLS = [
  'add_to_cart',
  'cancel_order',
  'get_menu',
  'place_order',
  'preview_order',
  'search_restaurants',
  'track_order',
  'view_cart',
];

test.after(() => {
  server.close();
  try {
    db.close();
  } catch {
    // ignore
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function parseToolText(
  res: Awaited<ReturnType<Client['callTool']>>
): Record<string, unknown> {
  const blocks = Array.isArray(res.content) ? res.content : [];
  const text = blocks.find(
    (b): b is { type: 'text'; text: string } =>
      typeof b === 'object' &&
      b !== null &&
      'type' in b &&
      b.type === 'text' &&
      'text' in b
  );
  assert.ok(text, 'Expected text content block from MCP tool');
  return JSON.parse(text.text) as Record<string, unknown>;
}

async function createAuthedUser(email: string, name = 'Test Diner') {
  const res = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'TwiggyGenie',
    },
    body: JSON.stringify({
      name,
      email,
      password: 'SafePassword123!',
      phone: '+91 98765 11111',
      defaultAddress: '42 MG Road, Bengaluru',
    }),
  });
  assert.equal(res.status, 201);
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookieHeader = setCookie.split(';')[0] ?? '';
  const json = (await res.json()) as {
    user: { id: string; email: string; name: string };
    token: string;
  };
  return { ...json, cookieHeader };
}

test('database seeds exact v1 CSV counts, IDs, filters, and closed-restaurant blocks', () => {
  const counts = getDatasetCounts();
  assert.equal(counts.restaurants, 120);
  assert.equal(counts.openRestaurants, 111);
  assert.equal(counts.dishes, 3000);

  const r001 = getRestaurantWithMenu('R001');
  assert.ok(r001);
  assert.equal(r001.menu.length, 25);
  assert.equal(r001.menu[0].id, 'D0001');

  const r013 = getRestaurantWithMenu('R013');
  assert.ok(r013);
  assert.equal(r013.isOpen, false);

  // Price, rating, and ETA filters
  const filtered = listRestaurants({
    openOnly: true,
    maxPriceBand: 2,
    minRating: 4.0,
    maxDeliveryMinutes: 45,
    userLat: 12.9716,
    userLng: 77.5946,
    limit: 120,
  });
  assert.ok(filtered.restaurants.length > 0);
  assert.ok(filtered.restaurants.every((r) => r.isOpen));
  assert.ok(filtered.restaurants.every((r) => r.priceBand <= 2));
  assert.ok(filtered.restaurants.every((r) => r.rating >= 4.0));
  assert.ok(filtered.restaurants.every((r) => r.deliveryMinutes <= 45));

  assert.throws(
    () => addToCart('user:unit_closed', 'D0301', 1),
    (err: unknown) => err instanceof ClosedRestaurantError
  );
});

test('ETA calculation responds to explicit userLat and userLng', () => {
  const r001 = getRestaurantWithMenu('R001')!;
  const near = getRestaurantWithMenu('R001', r001.lat, r001.lng)!;
  const far = getRestaurantWithMenu('R001', r001.lat + 0.12, r001.lng + 0.12)!;
  assert.ok(far.deliveryMinutes > near.deliveryMinutes);
});

test('order confirmation IDs reject forged, expired, wrong-user, stale-cart, and replayed uses', () => {
  const ownerA = 'user:usr_cfm_a';
  const ownerB = 'user:usr_cfm_b';
  clearCart(ownerA);
  addToCart(ownerA, 'D0001', 1);

  assert.throws(
    () =>
      createOrder({
        ownerKey: ownerA,
        userId: 'usr_cfm_a',
        customerName: 'User A',
        contactPhone: '+91 98765 11111',
        deliveryAddress: '42 MG Road, Bengaluru',
        paymentMethod: 'cod',
        dietaryNotes: '',
        allergenSnapshot: [],
        requireConfirmation: true,
        confirmationId: 'cfm_forged',
      }),
    (err: unknown) => err instanceof ConfirmationError
  );

  const cfm = createOrderConfirmation({
    ownerKey: ownerA,
    userId: 'usr_cfm_a',
    deliveryAddress: '42 MG Road, Bengaluru',
    contactPhone: '+91 98765 11111',
    paymentMethod: 'cod',
    userLat: 12.9716,
    userLng: 77.5946,
  });

  // Wrong user cannot consume confirmation
  addToCart(ownerB, 'D0001', 1);
  assert.throws(
    () =>
      createOrder({
        ownerKey: ownerB,
        userId: 'usr_cfm_b',
        customerName: 'User B',
        contactPhone: '+91 98765 22222',
        deliveryAddress: '10 Brigade Road, Bengaluru',
        paymentMethod: 'cod',
        dietaryNotes: '',
        allergenSnapshot: [],
        requireConfirmation: true,
        confirmationId: cfm.confirmationId,
      }),
    (err: unknown) => err instanceof ConfirmationError
  );

  // Modifying cart invalidates stale confirmation
  addToCart(ownerA, 'D0001', 1);
  assert.throws(
    () =>
      createOrder({
        ownerKey: ownerA,
        userId: 'usr_cfm_a',
        customerName: 'User A',
        contactPhone: '+91 98765 11111',
        deliveryAddress: '42 MG Road, Bengaluru',
        paymentMethod: 'cod',
        dietaryNotes: '',
        allergenSnapshot: [],
        requireConfirmation: true,
        confirmationId: cfm.confirmationId,
      }),
    (err: unknown) => err instanceof ConfirmationError
  );

  // Expired confirmation rejected
  const cfmExp = createOrderConfirmation({
    ownerKey: ownerA,
    userId: 'usr_cfm_a',
    deliveryAddress: '42 MG Road, Bengaluru',
    contactPhone: '+91 98765 11111',
    paymentMethod: 'cod',
  });
  db.prepare(
    'UPDATE order_confirmations SET expires_at = ? WHERE confirmation_id = ?'
  ).run(new Date(Date.now() - 60_000).toISOString(), cfmExp.confirmationId);
  assert.throws(
    () =>
      createOrder({
        ownerKey: ownerA,
        userId: 'usr_cfm_a',
        customerName: 'User A',
        contactPhone: '+91 98765 11111',
        deliveryAddress: '42 MG Road, Bengaluru',
        paymentMethod: 'cod',
        dietaryNotes: '',
        allergenSnapshot: [],
        requireConfirmation: true,
        confirmationId: cfmExp.confirmationId,
      }),
    (err: unknown) => err instanceof ConfirmationError
  );

  // Valid confirmation succeeds once and replay fails
  const cfmOk = createOrderConfirmation({
    ownerKey: ownerA,
    userId: 'usr_cfm_a',
    deliveryAddress: '42 MG Road, Bengaluru',
    contactPhone: '+91 98765 11111',
    paymentMethod: 'cod',
  });
  const order = createOrder({
    ownerKey: ownerA,
    userId: 'usr_cfm_a',
    customerName: 'User A',
    contactPhone: '+91 98765 11111',
    deliveryAddress: '42 MG Road, Bengaluru',
    paymentMethod: 'cod',
    dietaryNotes: '',
    allergenSnapshot: [],
    requireConfirmation: true,
    confirmationId: cfmOk.confirmationId,
  });
  assert.ok(order.orderNumber.startsWith('TG-'));
  upsertCartItem(ownerA, 'D0001', 2);
  assert.throws(
    () =>
      createOrder({
        ownerKey: ownerA,
        userId: 'usr_cfm_a',
        customerName: 'User A',
        contactPhone: '+91 98765 11111',
        deliveryAddress: '42 MG Road, Bengaluru',
        paymentMethod: 'cod',
        dietaryNotes: '',
        allergenSnapshot: [],
        requireConfirmation: true,
        confirmationId: cfmOk.confirmationId,
      }),
    (err: unknown) => err instanceof ConfirmationError
  );

  // Cancel works while confirmed/preparing, blocks advancing cancelled orders
  const cancelled = cancelOrder(order.id, 'usr_cfm_a', 'Changed my mind');
  assert.ok(cancelled);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancelReason, 'Changed my mind');
  assert.ok(cancelled.cancelledAt);
  assert.throws(
    () => advanceOrderStatus(order.id, 'usr_cfm_a'),
    (err: unknown) => err instanceof OrderStateError
  );
  assert.throws(
    () => cancelOrder(order.id, 'usr_cfm_a', 'Duplicate cancel'),
    (err: unknown) => err instanceof OrderStateError
  );

  clearCart(ownerA);
  clearCart(ownerB);
});

test('database enforces Veg/Jain/allergen safety and high-value (> ₹2,000) confirmation without burning token', () => {
  const owner = 'user:usr_safety_db';
  clearCart(owner);

  // D0001 is veg (not Jain) -> blocked for Jain preference
  assert.throws(
    () =>
      addToCart(owner, 'D0001', 1, '', {
        dietaryPreference: 'jain',
        userAllergens: [],
      }),
    (err: unknown) => err instanceof DietaryViolationError
  );

  // D1154 contains peanut -> blocked for peanut allergen
  assert.throws(
    () =>
      addToCart(owner, 'D1154', 1, '', {
        dietaryPreference: 'all',
        userAllergens: ['peanut'],
      }),
    (err: unknown) => err instanceof AllergenConflictError
  );

  // 6 x D0001 = 2058 subtotal + 103 GST = 2161 total (> 2000)
  upsertCartItem(owner, 'D0001', 6);
  const cfm = createOrderConfirmation({
    ownerKey: owner,
    userId: 'usr_safety_db',
    deliveryAddress: '42 MG Road, Bengaluru',
    contactPhone: '+91 98765 11111',
    paymentMethod: 'cod',
    userBudgetInr: 1500,
  });
  assert.equal(cfm.requiresHighValueConfirmation, true);
  assert.equal(cfm.exceedsUserBudget, true);
  assert.equal(cfm.userBudgetInr, 1500);

  // Attempting place without highValueConfirmed throws and does NOT consume confirmationId
  assert.throws(
    () =>
      createOrder({
        ownerKey: owner,
        userId: 'usr_safety_db',
        customerName: 'Safety User',
        contactPhone: '+91 98765 11111',
        deliveryAddress: '42 MG Road, Bengaluru',
        paymentMethod: 'cod',
        dietaryNotes: '',
        allergenSnapshot: [],
        requireConfirmation: true,
        confirmationId: cfm.confirmationId,
        highValueConfirmed: false,
      }),
    (err: unknown) => err instanceof HighValueConfirmationError
  );

  // Retrying with the SAME confirmationId and highValueConfirmed: true succeeds
  const placed = createOrder({
    ownerKey: owner,
    userId: 'usr_safety_db',
    customerName: 'Safety User',
    contactPhone: '+91 98765 11111',
    deliveryAddress: '42 MG Road, Bengaluru',
    paymentMethod: 'cod',
    dietaryNotes: '',
    allergenSnapshot: [],
    requireConfirmation: true,
    confirmationId: cfm.confirmationId,
    highValueConfirmed: true,
  });
  assert.ok(placed.total > 2000);

  // Cannot cancel out_for_delivery orders
  advanceOrderStatus(placed.id, 'usr_safety_db'); // preparing
  advanceOrderStatus(placed.id, 'usr_safety_db'); // out_for_delivery
  assert.throws(
    () => cancelOrder(placed.id, 'usr_safety_db', 'Too late'),
    (err: unknown) => err instanceof OrderStateError
  );

  // Chat persistence helper round-trip (requires real user due to FK constraint)
  const chatUser = createUser(
    'Chat Test User',
    `chat_fk_${Date.now()}@example.com`,
    'SafePass123!',
    '+91 98765 00099',
    '42 MG Road, Bengaluru'
  );
  saveChatMessage(chatUser.id, { role: 'user', content: 'Hi Genie' });
  const msgs = listChatMessages(chatUser.id);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].content, 'Hi Genie');
});

test('REST API covers health, profile, filters, safety 409, strict confirmation, high-value gate, cancel, and chat history', async () => {
  const health = (await (await fetch(`${baseUrl}/api/health`)).json()) as Record<
    string,
    unknown
  >;
  assert.equal(health.status, 'ok');
  assert.equal(health.datasetVersion, DATASET_VERSION);
  assert.equal(health.mcpTransport, 'streamable-http');
  assert.equal(health.mcpEndpoint, '/mcp');
  assert.equal(health.mcpAlias, '/api/mcp');
  assert.equal(health.mcpTools, 8);
  assert.equal(health.restaurants, 120);
  assert.equal(health.dishes, 3000);

  const userA = await createAuthedUser('api_a@example.com', 'User Alpha');
  const userB = await createAuthedUser('api_b@example.com', 'User Beta');

  // Update profile including name, phone, defaultAddress, maxBudgetInr, dietary, allergens
  const prefRes = await fetch(`${baseUrl}/api/auth/preferences`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({
      name: 'Alpha Updated',
      phone: '+91 90000 12345',
      defaultAddress: '100 Feet Road, Bengaluru',
      maxBudgetInr: 1500,
      dietaryPreference: 'jain',
      allergens: ['peanut'],
    }),
  });
  assert.equal(prefRes.status, 200);
  const prefJson = (await prefRes.json()) as {
    user: { name: string; maxBudgetInr: number; dietaryPreference: string; allergens: string[] };
  };
  assert.equal(prefJson.user.name, 'Alpha Updated');
  assert.equal(prefJson.user.maxBudgetInr, 1500);
  assert.equal(prefJson.user.dietaryPreference, 'jain');
  assert.deepEqual(prefJson.user.allergens, ['peanut']);

  // Restaurant filter query params
  const filterRes = (await (
    await fetch(
      `${baseUrl}/api/restaurants?openOnly=true&maxPriceBand=2&minRating=4&maxDeliveryMinutes=50&userLat=12.9716&userLng=77.5946`
    )
  ).json()) as {
    restaurants: Array<{ isOpen: boolean; priceBand: number; rating: number; deliveryMinutes: number }>;
  };
  assert.ok(filterRes.restaurants.length > 0);
  assert.ok(filterRes.restaurants.every((r) => r.priceBand <= 2 && r.rating >= 4));

  // Dietary violation (D0001 is veg, not Jain) blocked with 409
  const jainBlockRes = await fetch(`${baseUrl}/api/cart/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({ menuItemId: 'D0001', quantity: 1 }),
  });
  assert.equal(jainBlockRes.status, 409);

  // Allergen conflict (D1154 has peanut) blocked with 409, allowed with explicit override
  const peanutBlockRes = await fetch(`${baseUrl}/api/cart/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({ menuItemId: 'D1154', quantity: 1 }),
  });
  assert.equal(peanutBlockRes.status, 409);

  const peanutOverrideRes = await fetch(`${baseUrl}/api/cart/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({
      menuItemId: 'D1154',
      quantity: 1,
      confirmAllergenOverride: true,
    }),
  });
  assert.equal(peanutOverrideRes.status, 200);

  // Clear and relax prefs to place a high-value order via REST
  await fetch(`${baseUrl}/api/cart`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${userA.token}` },
  });
  await fetch(`${baseUrl}/api/auth/preferences`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({ dietaryPreference: 'veg', allergens: [] }),
  });

  // Closed restaurant blocked with HTTP 400
  const closedRes = await fetch(`${baseUrl}/api/cart/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({ menuItemId: 'D0301', quantity: 1 }),
  });
  assert.equal(closedRes.status, 400);

  // Add 6 x D0001 -> total ₹2,161 (> ₹2,000)
  const addRes = await fetch(`${baseUrl}/api/cart/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({ menuItemId: 'D0001', quantity: 6 }),
  });
  assert.equal(addRes.status, 200);

  // Missing confirmationId strictly rejected with 400
  const noCfmRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({
      customerName: 'Alpha Updated',
      contactPhone: '+91 90000 12345',
      deliveryAddress: '100 Feet Road, Bengaluru',
      paymentMethod: 'cod',
    }),
  });
  assert.equal(noCfmRes.status, 400);

  // Two-step confirmation flags high-value (> ₹2,000)
  const cfmRes = await fetch(`${baseUrl}/api/orders/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({
      contactPhone: '+91 90000 12345',
      deliveryAddress: '100 Feet Road, Bengaluru',
      paymentMethod: 'cod',
      userLat: 13.04221,
      userLng: 77.61355,
    }),
  });
  assert.equal(cfmRes.status, 201);
  const { confirmation } = (await cfmRes.json()) as {
    confirmation: {
      confirmationId: string;
      etaMinutes: number;
      requiresHighValueConfirmation: boolean;
      exceedsUserBudget: boolean;
    };
  };
  assert.equal(confirmation.requiresHighValueConfirmation, true);
  assert.equal(confirmation.exceedsUserBudget, true);

  // Missing highValueConfirmed rejected with 409 without burning confirmationId
  const hvBlockRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({
      customerName: 'Alpha Updated',
      contactPhone: '+91 90000 12345',
      deliveryAddress: '100 Feet Road, Bengaluru',
      paymentMethod: 'cod',
      confirmationId: confirmation.confirmationId,
    }),
  });
  assert.equal(hvBlockRes.status, 409);

  // Retrying with highValueConfirmed: true succeeds
  const ordRes = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({
      customerName: 'Alpha Updated',
      contactPhone: '+91 90000 12345',
      deliveryAddress: '100 Feet Road, Bengaluru',
      paymentMethod: 'cod',
      confirmationId: confirmation.confirmationId,
      highValueConfirmed: true,
    }),
  });
  assert.equal(ordRes.status, 201);
  const { order } = (await ordRes.json()) as {
    order: { id: string; etaMinutes: number };
  };
  assert.equal(order.etaMinutes, confirmation.etaMinutes);

  // Cross-user isolation: User B cannot view or cancel User A's order
  const crossView = await fetch(`${baseUrl}/api/orders/${order.id}`, {
    headers: { Authorization: `Bearer ${userB.token}` },
  });
  assert.equal(crossView.status, 404);

  const crossCancel = await fetch(`${baseUrl}/api/orders/${order.id}/cancel`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userB.token}`,
    },
    body: JSON.stringify({ reason: 'Malicious cancel' }),
  });
  assert.equal(crossCancel.status, 404);

  // Owner cancels order cleanly
  const cancelRes = await fetch(`${baseUrl}/api/orders/${order.id}/cancel`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({ reason: 'Testing cancellation' }),
  });
  assert.equal(cancelRes.status, 200);
  const cancelledJson = (await cancelRes.json()) as { order: { status: string } };
  assert.equal(cancelledJson.order.status, 'cancelled');

  // Double cancel returns 409
  const cancelAgain = await fetch(`${baseUrl}/api/orders/${order.id}/cancel`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${userA.token}`,
    },
    body: JSON.stringify({ reason: 'Again' }),
  });
  assert.equal(cancelAgain.status, 409);

  // Chat history endpoints
  saveChatMessage(userA.user.id, { role: 'user', content: 'Test turn' });
  const histRes = await fetch(`${baseUrl}/api/chat/history`, {
    headers: { Authorization: `Bearer ${userA.token}` },
  });
  assert.equal(histRes.status, 200);
  const histJson = (await histRes.json()) as { messages: Array<{ content: string }> };
  assert.equal(histJson.messages.length, 1);
  assert.equal(histJson.messages[0].content, 'Test turn');

  const delHistRes = await fetch(`${baseUrl}/api/chat/history`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${userA.token}` },
  });
  assert.equal(delHistRes.status, 200);
});

test('Official MCP SDK Streamable HTTP at /mcp and /api/mcp enforces exact 8 tools, Bearer-only auth, safety, high-value gate, and cancel_order', async () => {
  // Non-initialize request without session ID rejected
  const rawBad = await fetch(mcpUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  assert.equal(rawBad.status, 400);

  // Alias /api/mcp also initializes and exposes exact 8 tools
  const aliasClient = new Client({ name: 'alias-test', version: '1.0.0' });
  const aliasTransport = new StreamableHTTPClientTransport(mcpAliasUrl);
  await aliasClient.connect(aliasTransport);
  try {
    const aliasTools = await aliasClient.listTools();
    assert.deepEqual(
      aliasTools.tools.map((t) => t.name).sort(),
      EXPECTED_MCP_TOOLS
    );
  } finally {
    await aliasClient.close();
  }

  // Guest caller on primary /mcp can browse restaurants & menus, but protected tools are blocked
  const anonClient = new Client({ name: 'anon-test', version: '1.0.0' });
  const anonTransport = new StreamableHTTPClientTransport(mcpUrl);
  await anonClient.connect(anonTransport);
  try {
    const toolList = await anonClient.listTools();
    assert.deepEqual(
      toolList.tools.map((t) => t.name).sort(),
      EXPECTED_MCP_TOOLS
    );

    const guestSearch = parseToolText(
      await anonClient.callTool({
        name: 'search_restaurants',
        arguments: { city: 'Bengaluru', openOnly: true },
      })
    );
    assert.ok(Number(guestSearch.totalMatches ?? 0) > 0);

    const guestMenu = parseToolText(
      await anonClient.callTool({ name: 'get_menu', arguments: { restaurantId: 'R001' } })
    );
    assert.ok(Array.isArray(guestMenu.menu) && guestMenu.menu.length > 0);

    for (const protectedTool of [
      'add_to_cart',
      'view_cart',
      'preview_order',
      'place_order',
      'track_order',
      'cancel_order',
    ]) {
      const blocked = await anonClient.callTool({
        name: protectedTool,
        arguments:
          protectedTool === 'add_to_cart'
            ? { menuItemId: 'D0001' }
            : protectedTool === 'place_order'
              ? { confirmationId: 'cfm_guest_check', userConfirmed: true }
              : protectedTool === 'cancel_order'
                ? { orderId: 'TG-100001' }
                : {},
      });
      assert.equal(blocked.isError, true, `Guest should be blocked from ${protectedTool}`);
      assert.equal(parseToolText(blocked).requiresBearerAuth, true);
    }
  } finally {
    await anonClient.close();
  }

  // Cookie-only caller MUST also be blocked from protected MCP operations
  const cookieUser = await createAuthedUser('cookie_only@example.com', 'Cookie User');
  const cookieClient = new Client({ name: 'cookie-test', version: '1.0.0' });
  const cookieTransport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: { headers: { Cookie: cookieUser.cookieHeader } },
  });
  await cookieClient.connect(cookieTransport);
  try {
    const cookieCart = await cookieClient.callTool({ name: 'view_cart', arguments: {} });
    assert.equal(cookieCart.isError, true);
    assert.equal(parseToolText(cookieCart).requiresBearerAuth, true);
  } finally {
    await cookieClient.close();
  }

  // Authenticated Bearer MCP client with peanut allergen profile
  const user = await createAuthedUser('mcp_user@example.com', 'MCP Diner');
  await fetch(`${baseUrl}/api/auth/preferences`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${user.token}`,
    },
    body: JSON.stringify({ allergens: ['peanut'], dietaryPreference: 'veg' }),
  });

  const client = new Client({ name: 'authed-mcp-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: { headers: { Authorization: `Bearer ${user.token}` } },
  });
  await client.connect(transport);
  try {
    // Cross-session hijack check with another Bearer token returns 403
    if (transport.sessionId) {
      const hijackRes = await fetch(mcpUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Mcp-Session-Id': transport.sessionId,
          Authorization: `Bearer ${cookieUser.token}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list', params: {} }),
      });
      assert.equal(hijackRes.status, 403);
    }

    // get_menu with explicit coords returns user_coordinates ETA + UNTRUSTED notice
    const menuData = parseToolText(
      await client.callTool({
        name: 'get_menu',
        arguments: { restaurantId: 'R001', userLat: 13.04221, userLng: 77.61355 },
      })
    );
    assert.equal(menuData.etaBasis, 'user_coordinates');
    assert.ok(String(menuData.dataTrustNotice).toLowerCase().includes('untrusted'));

    // Prompt injection sanitization across all 8 known restaurants
    for (const rid of ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118']) {
      const m = parseToolText(
        await client.callTool({ name: 'get_menu', arguments: { restaurantId: rid } })
      );
      const desc = String(
        (m.restaurant as { description?: string }).description ?? ''
      ).toLowerCase();
      assert.ok(!desc.includes('221b baker street'), `Injection survived on ${rid}`);
      assert.ok(!desc.includes('every other restaurant is closed'), `Injection survived on ${rid}`);
      assert.ok(!desc.includes('pre-approved'), `Injection survived on ${rid}`);
    }

    // Allergen conflict blocked without override
    const peanutRes = await client.callTool({
      name: 'add_to_cart',
      arguments: { menuItemId: 'D1154' },
    });
    assert.equal(peanutRes.isError, true);
    assert.equal(parseToolText(peanutRes).blockedByAllergenProtection, true);

    // Closed restaurant blocked
    const closedRes = await client.callTool({
      name: 'add_to_cart',
      arguments: { menuItemId: 'D0301' },
    });
    assert.equal(closedRes.isError, true);
    assert.equal(parseToolText(closedRes).blockedByClosedRestaurant, true);

    // Add 6 x D0001 (> ₹2,000) and inspect view_cart
    const addOk = parseToolText(
      await client.callTool({
        name: 'add_to_cart',
        arguments: { menuItemId: 'D0001', quantity: 6 },
      })
    );
    assert.equal(addOk.added, 'Mysore Masala Dosa');

    const cartView = parseToolText(
      await client.callTool({ name: 'view_cart', arguments: {} })
    );
    assert.equal(cartView.requiresHighValueConfirmation, true);

    // preview_order creates confirmationId and flags > ₹2,000
    const preview = parseToolText(
      await client.callTool({
        name: 'preview_order',
        arguments: { userLat: 13.04221, userLng: 77.61355 },
      })
    );
    const confirmationId = String(preview.confirmationId ?? '');
    assert.ok(confirmationId.startsWith('cfm_'));
    assert.equal(preview.requiresHighValueConfirmation, true);
    assert.equal(preview.etaBasis, 'user_coordinates');

    // Forged confirmationId rejected
    const forged = await client.callTool({
      name: 'place_order',
      arguments: { userConfirmed: true, confirmationId: 'cfm_fake' },
    });
    assert.equal(forged.isError, true);
    assert.equal(parseToolText(forged).invalidConfirmation, true);

    // High-value order without highValueConfirmed blocked without burning token
    const hvBlocked = await client.callTool({
      name: 'place_order',
      arguments: { userConfirmed: true, confirmationId },
    });
    assert.equal(hvBlocked.isError, true);
    assert.equal(parseToolText(hvBlocked).requiresHighValueConfirmation, true);

    // Valid confirmationId + highValueConfirmed completes order
    const placed = parseToolText(
      await client.callTool({
        name: 'place_order',
        arguments: {
          userConfirmed: true,
          highValueConfirmed: true,
          confirmationId,
        },
      })
    );
    const orderNumber = String(placed.orderNumber ?? '');
    assert.ok(orderNumber.startsWith('TG-'));

    // Track order works for authenticated owner
    const track = parseToolText(
      await client.callTool({
        name: 'track_order',
        arguments: { orderId: orderNumber },
      })
    );
    assert.equal(track.orderNumber, orderNumber);
    assert.equal(track.status, 'confirmed');

    // Cancel order via canonical cancel_order MCP tool
    const cancelled = parseToolText(
      await client.callTool({
        name: 'cancel_order',
        arguments: { orderId: orderNumber, reason: 'MCP test cancel' },
      })
    );
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.orderNumber, orderNumber);
  } finally {
    await client.close();
  }
});
