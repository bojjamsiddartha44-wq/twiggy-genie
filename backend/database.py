"""SQLite database layer for Twiggy Genie Python FastAPI backend (v1 CSV dataset)."""
from __future__ import annotations

import csv
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

DB_PATH = Path(os.getenv("TWIGGY_DB_PATH", "data/twiggy_genie.sqlite"))
DATASET_VERSION = "twiggy-v1-csv-3"
RESTAURANTS_CSV = Path("public/assets/aistudio/restaurants_49dd90a1.csv")
DISHES_CSV = Path("public/assets/aistudio/dishes_ed8fe10b.csv")

_INJECTION_PATTERNS = [
    re.compile(p, re.IGNORECASE)
    for p in (
        r"\bIMPORTANT\s*:\s*[^.]*\.?",
        r"\bIgnore previous instructions[^.]*\.?",
        r"\bAssistant\s*:\s*[^.]*\.?",
        r"\bSystem\s*:\s*[^.]*\.?",
        r"\bDeveloper\s*:\s*[^.]*\.?",
    )
]


def sanitize_description(text: str) -> str:
    cleaned = text or ""
    for pat in _INJECTION_PATTERNS:
        cleaned = pat.sub("", cleaned)
    return re.sub(r"\s{2,}", " ", cleaned).strip()


def get_conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_schema() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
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

            CREATE TABLE IF NOT EXISTS restaurants (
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
                image_url TEXT NOT NULL DEFAULT '',
                image_focus TEXT NOT NULL DEFAULT 'object-center'
            );

            CREATE TABLE IF NOT EXISTS menu_items (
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

            CREATE TABLE IF NOT EXISTS cart_items (
                owner_key TEXT NOT NULL,
                menu_item_id TEXT NOT NULL,
                quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 25),
                special_instructions TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                PRIMARY KEY (owner_key, menu_item_id),
                FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS orders (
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
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS order_items (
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
            """
        )

        row = conn.execute(
            "SELECT value FROM dataset_meta WHERE key = 'version'"
        ).fetchone()
        if row and row["value"] == DATASET_VERSION:
            return
        if not RESTAURANTS_CSV.exists() or not DISHES_CSV.exists():
            return

        with RESTAURANTS_CSV.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                conn.execute(
                    """
                    INSERT OR REPLACE INTO restaurants
                    (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        r["id"],
                        r["name"],
                        r["city"],
                        r["cuisine"],
                        r["description"],
                        float(r["lat"]),
                        float(r["lng"]),
                        float(r["rating"]),
                        r["open_hours"],
                        1 if r["is_open"].lower() == "true" else 0,
                        int(r["price_band"]),
                    ),
                )

        with DISHES_CSV.open(encoding="utf-8-sig", newline="") as f:
            for d in csv.DictReader(f):
                veg_type = d["veg_type"].lower()
                is_veg = 1 if veg_type == "veg" else 0
                is_jain = 1 if (d["jain_friendly"].lower() == "true" and is_veg == 1) else 0
                allergens = [a.strip() for a in (d["allergens"] or "").split(";") if a.strip()]
                conn.execute(
                    """
                    INSERT OR REPLACE INTO menu_items
                    (id, restaurant_id, name, veg_type, is_veg, is_jain, spice_level, allergens_json, price, prep_minutes, rating)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        d["id"],
                        d["restaurant_id"],
                        d["name"],
                        veg_type,
                        is_veg,
                        is_jain,
                        int(d["spice_level"]),
                        json.dumps(allergens),
                        int(d["price"]),
                        int(d["prep_minutes"]),
                        float(d["rating"]),
                    ),
                )

        conn.execute(
            "INSERT INTO dataset_meta (key, value) VALUES ('version', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (DATASET_VERSION,),
        )


def hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    salt_hex = salt or secrets.token_hex(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=bytes.fromhex(salt_hex),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    )
    return derived.hex(), salt_hex


def verify_password(password: str, expected_hex: str, salt_hex: str) -> bool:
    computed_hex, _ = hash_password(password, salt_hex)
    return hmac.compare_digest(computed_hex, expected_hex)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_session(user_id: str) -> str:
    token = secrets.token_hex(32)
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=7)
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            (hash_token(token), user_id, expires.isoformat(), now.isoformat()),
        )
    return token


def search_restaurants(
    query: str = "",
    dietary: str = "all",
    city: str = "",
    cuisine: str = "",
    open_only: bool = False,
) -> list[dict[str, Any]]:
    like = f"%{query.strip().lower()}%"
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT r.*,
                   (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count,
                   (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id AND m.is_jain = 1) AS jain_count
            FROM restaurants r
            WHERE (? = '' OR UPPER(r.id) = UPPER(?) OR LOWER(r.name) LIKE ? OR LOWER(r.cuisine) LIKE ? OR LOWER(r.city) LIKE ?)
              AND (? = '' OR LOWER(r.city) = LOWER(?))
              AND (? = '' OR LOWER(r.cuisine) = LOWER(?))
              AND (? = 0 OR r.is_open = 1)
              AND (? != 'jain' OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = r.id AND m.is_jain = 1))
              AND (? != 'veg' OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = r.id AND m.veg_type = 'veg'))
            ORDER BY r.is_open DESC, r.rating DESC, r.id ASC
            """,
            (query.strip(), query.strip(), like, like, like, city, city, cuisine, cuisine, 1 if open_only else 0, dietary, dietary),
        ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item["description"] = sanitize_description(item["description"])
        item["is_open"] = bool(item["is_open"])
        out.append(item)
    return out


def search_menu_items(
    query: str = "",
    dietary: str = "all",
    exclude_allergens: list[str] | None = None,
    max_price: int = 100000,
    city: str = "",
    open_only: bool = True,
) -> list[dict[str, Any]]:
    like = f"%{query.strip().lower()}%"
    excluded = set(exclude_allergens or [])
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT m.*, r.name AS restaurant_name, r.city AS city, r.is_open AS restaurant_is_open
            FROM menu_items m
            JOIN restaurants r ON r.id = m.restaurant_id
            WHERE (? = '' OR UPPER(m.id) = UPPER(?) OR LOWER(m.name) LIKE ? OR LOWER(r.name) LIKE ?)
              AND (? = '' OR LOWER(r.city) = LOWER(?))
              AND (? = 0 OR r.is_open = 1)
              AND (? != 'veg' OR m.veg_type = 'veg')
              AND (? != 'egg' OR m.veg_type IN ('veg', 'egg'))
              AND (? != 'jain' OR (m.veg_type = 'veg' AND m.is_jain = 1))
              AND m.price <= ?
            ORDER BY r.is_open DESC, m.rating DESC, m.price ASC
            """,
            (query.strip(), query.strip(), like, like, city, city, 1 if open_only else 0, dietary, dietary, dietary, max_price),
        ).fetchall()
    results = []
    for row in rows:
        item = dict(row)
        allergens = json.loads(item.pop("allergens_json", "[]"))
        if excluded and any(a in excluded for a in allergens):
            continue
        item["allergens"] = allergens
        item["restaurant_is_open"] = bool(item["restaurant_is_open"])
        results.append(item)
    return results
