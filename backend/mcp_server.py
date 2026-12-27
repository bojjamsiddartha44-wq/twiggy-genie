"""MCP JSON-RPC 2.0 tool registry for Twiggy Genie Python FastAPI backend."""
from __future__ import annotations

from typing import Any

from .database import get_conn, sanitize_description, search_menu_items, search_restaurants

MCP_TOOLS: list[dict[str, Any]] = [
    {
        "name": "search_restaurants",
        "description": "Search restaurants across 6 Indian cities by name, ID (R001-R120), city, cuisine, or dietary filter.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "city": {"type": "string"},
                "cuisine": {"type": "string"},
                "dietary": {"type": "string", "enum": ["all", "veg", "egg", "jain"]},
                "openOnly": {"type": "boolean"},
            },
        },
    },
    {
        "name": "search_menu_items",
        "description": "Search dishes (D0001-D3000) with Veg/Egg/Jain filters, allergen exclusions, city filter, and max price in INR.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "city": {"type": "string"},
                "dietary": {"type": "string", "enum": ["all", "veg", "egg", "jain"]},
                "excludeAllergens": {"type": "array", "items": {"type": "string"}},
                "maxPriceInr": {"type": "number"},
                "openOnly": {"type": "boolean"},
            },
        },
    },
    {
        "name": "get_restaurant_menu",
        "description": "Fetch a restaurant (e.g. R001) and its full menu.",
        "inputSchema": {
            "type": "object",
            "properties": {"restaurantId": {"type": "string"}},
            "required": ["restaurantId"],
        },
    },
]


def execute_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
    if name == "search_restaurants":
        results = search_restaurants(
            query=str(args.get("query", "")),
            dietary=str(args.get("dietary", "all")),
            city=str(args.get("city", "")),
            cuisine=str(args.get("cuisine", "")),
            open_only=bool(args.get("openOnly", False)),
        )
        return {"count": len(results), "restaurants": results[:12]}

    if name == "search_menu_items":
        max_inr = args.get("maxPriceInr")
        max_price = int(float(max_inr)) if max_inr else 100000
        results = search_menu_items(
            query=str(args.get("query", "")),
            dietary=str(args.get("dietary", "all")),
            exclude_allergens=list(args.get("excludeAllergens", [])),
            max_price=max_price,
            city=str(args.get("city", "")),
            open_only=bool(args.get("openOnly", True)),
        )
        return {"count": len(results), "items": results[:6]}

    if name == "get_restaurant_menu":
        rid = str(args.get("restaurantId", "")).strip()
        with get_conn() as conn:
            rest = conn.execute(
                "SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?)", (rid,)
            ).fetchone()
            if not rest:
                return {"error": f"Restaurant '{rid}' not found."}
            items = conn.execute(
                "SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY id ASC",
                (rest["id"],),
            ).fetchall()
        rest_dict = dict(rest)
        rest_dict["description"] = sanitize_description(rest_dict["description"])
        rest_dict["is_open"] = bool(rest_dict["is_open"])
        return {"restaurant": rest_dict, "menu": [dict(i) for i in items]}

    return {"error": f"Unknown tool: {name}"}
