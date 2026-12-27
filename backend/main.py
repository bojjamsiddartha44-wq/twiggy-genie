"""FastAPI application entry point for Twiggy Genie."""
from __future__ import annotations

import os
import secrets
from datetime import datetime, timezone
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .database import (
    create_session,
    get_conn,
    hash_password,
    init_schema,
    search_menu_items,
    search_restaurants,
    verify_password,
)
from .mcp_server import MCP_TOOLS, execute_tool

load_dotenv()
init_schema()

app = FastAPI(title="Twiggy Genie API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("APP_URL", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SignupPayload(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=5, max_length=120)
    password: str = Field(min_length=6, max_length=128)
    phone: str = Field(default="", max_length=40)
    defaultAddress: str = Field(default="", max_length=240)


class LoginPayload(BaseModel):
    email: str
    password: str


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "service": "twiggy-genie-fastapi", "datasetVersion": "twiggy-v1-csv", "mcpTools": len(MCP_TOOLS)}


@app.post("/api/auth/signup", status_code=201)
def signup(payload: SignupPayload) -> dict[str, Any]:
    email = payload.email.strip().lower()
    uid = f"usr_{secrets.token_hex(8)}"
    pw_hash, salt = hash_password(payload.password)
    now = datetime.now(timezone.utc).isoformat()
    try:
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO users (id, name, email, password_hash, password_salt, default_address, phone, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (uid, payload.name.strip(), email, pw_hash, salt, payload.defaultAddress.strip(), payload.phone.strip(), now),
            )
    except Exception as exc:
        if "UNIQUE constraint" in str(exc):
            raise HTTPException(status_code=409, detail="Email already registered.") from exc
        raise HTTPException(status_code=500, detail="Could not create account.") from exc

    token = create_session(uid)
    return {
        "user": {
            "id": uid,
            "name": payload.name.strip(),
            "email": email,
            "defaultAddress": payload.defaultAddress.strip(),
            "phone": payload.phone.strip(),
            "allergens": [],
            "dietaryPreference": "all",
        },
        "token": token,
    }


@app.post("/api/auth/login")
def login(payload: LoginPayload) -> dict[str, Any]:
    email = payload.email.strip().lower()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if not row or not verify_password(payload.password, row["password_hash"], row["password_salt"]):
        raise HTTPException(status_code=401, detail="Incorrect email or password.")
    token = create_session(row["id"])
    return {"user": {"id": row["id"], "name": row["name"], "email": row["email"]}, "token": token}


@app.get("/api/restaurants")
def list_restaurants(
    q: str = Query(default=""),
    dietary: str = Query(default="all"),
    city: str = Query(default=""),
    cuisine: str = Query(default=""),
    openOnly: bool = Query(default=False),
) -> dict[str, Any]:
    restaurants = search_restaurants(q, dietary, city, cuisine, openOnly)
    return {"restaurants": restaurants, "total": len(restaurants)}


@app.get("/api/menu/search")
def menu_search(
    q: str = Query(default=""),
    dietary: str = Query(default="all"),
    city: str = Query(default=""),
    excludeAllergens: str = Query(default=""),
    maxPrice: int = Query(default=100000),
    openOnly: bool = Query(default=True),
) -> dict[str, Any]:
    excludes = [a.strip() for a in excludeAllergens.split(",") if a.strip()]
    return {
        "items": search_menu_items(
            query=q,
            dietary=dietary,
            exclude_allergens=excludes,
            max_price=maxPrice,
            city=city,
            open_only=openOnly,
        )
    }


@app.get("/api/mcp/tools")
def mcp_tools() -> dict[str, Any]:
    return {"protocolVersion": "2025-03-26", "tools": MCP_TOOLS}


@app.post("/api/mcp")
async def mcp_rpc(request: Request) -> dict[str, Any]:
    body = await request.json()
    method = body.get("method")
    req_id = body.get("id")
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": MCP_TOOLS}}
    if method == "tools/call":
        params = body.get("params") or {}
        result = execute_tool(str(params.get("name", "")), dict(params.get("arguments") or {}))
        return {"jsonrpc": "2.0", "id": req_id, "result": result}
    raise HTTPException(status_code=400, detail=f"Unsupported MCP method: {method}")
