# app.py — Kanban Board App with Supabase
from fastapi import FastAPI, File, UploadFile, HTTPException, Form, Depends, Header
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List
from starlette.responses import FileResponse, Response
import httpx
import os
import re
import json
import bcrypt
import jwt
from datetime import datetime, timedelta

# ─── Config ───
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
os.makedirs(STATIC_DIR, exist_ok=True)

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://oniboqwdorycjsjomjpf.supabase.co")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "")
JWT_SECRET = os.environ.get("JWT_SECRET", "kanban-secret-key-2026")

def get_supabase_headers():
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }

# ─── App ───
app = FastAPI(title="Kanban App")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# ─── Auth helpers ───
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()

def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except:
        return False

def create_token(user_id: int, email: str) -> str:
    payload = {"user_id": user_id, "email": email, "exp": datetime.utcnow() + timedelta(days=7)}
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")

def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except:
        raise HTTPException(401, "Token inválido")

async def get_current_user(authorization: str = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Token requerido")
    token = authorization.split(" ")[1]
    return decode_token(token)

# ─── Supabase helpers ───
async def sb_get(table: str, params: dict = None):
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.get(f"{SUPABASE_URL}/rest/v1/{table}", headers=get_supabase_headers(), params=params)
        if r.status_code >= 400:
            raise HTTPException(r.status_code, r.text)
        return r.json()

async def sb_insert(table: str, data):
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(f"{SUPABASE_URL}/rest/v1/{table}", headers=get_supabase_headers(), json=data)
        if r.status_code >= 400:
            raise HTTPException(r.status_code, r.text)
        result = r.json()
        return result[0] if isinstance(result, list) and result else result

async def sb_update(table: str, id: int, data):
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.patch(f"{SUPABASE_URL}/rest/v1/{table}?id=eq.{id}", headers=get_supabase_headers(), json=data)
        if r.status_code >= 400:
            raise HTTPException(r.status_code, r.text)
        result = r.json()
        return result[0] if isinstance(result, list) and result else result

async def sb_delete(table: str, id: int):
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.delete(f"{SUPABASE_URL}/rest/v1/{table}?id=eq.{id}", headers=get_supabase_headers())
        if r.status_code >= 400:
            raise HTTPException(r.status_code, r.text)
        return True

async def sb_query(table: str, filters: List[str], params: dict = None):
    p = {k: v for k, v in (params or {}).items()}
    for f in filters:
        if "=" in f:
            k, v = f.split("=", 1)
            p[k] = v
    return await sb_get(table, p)

# ═══════════════════════════════════
# API: Auth
# ═══════════════════════════════════

class RegisterRequest(BaseModel):
    nombre: str
    email: str
    password: str

class LoginRequest(BaseModel):
    email: str
    password: str

@app.post("/api/auth/register")
async def register(body: RegisterRequest):
    existing = await sb_get("users", {"email": f"eq.{body.email}"})
    if existing:
        raise HTTPException(409, "Email ya registrado")
    password_hash = hash_password(body.password)
    user = await sb_insert("users", {"nombre": body.nombre, "email": body.email, "password_hash": password_hash})
    token = create_token(user["id"], user["email"])
    return {"token": token, "user": {"id": user["id"], "nombre": user["nombre"], "email": user["email"]}}

@app.post("/api/auth/login")
async def login(body: LoginRequest):
    users = await sb_get("users", {"email": f"eq.{body.email}"})
    if not users:
        raise HTTPException(401, "Credenciales inválidas")
    user = users[0]
    if not verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "Credenciales inválidas")
    token = create_token(user["id"], user["email"])
    return {"token": token, "user": {"id": user["id"], "nombre": user["nombre"], "email": user["email"]}}

@app.get("/api/auth/me")
async def get_me(user=Depends(get_current_user)):
    users = await sb_get("users", {"id": f"eq.{user['user_id']}"})
    if not users:
        raise HTTPException(404, "Usuario no encontrado")
    u = users[0]
    return {"id": u["id"], "nombre": u["nombre"], "email": u["email"], "avatar": u.get("avatar", "")}

# ═══════════════════════════════════
# API: Projects
# ═══════════════════════════════════

class ProjectCreate(BaseModel):
    nombre: str
    descripcion: Optional[str] = ""
    color: Optional[str] = "#2563eb"

@app.get("/api/projects")
async def list_projects(user=Depends(get_current_user)):
    uid = user["user_id"]
    projects = await sb_query("projects", [f"owner_id=eq.{uid}"], {
        "select": "*,user!owner_id(nombre,email)",
        "order": "created_at.desc"
    })
    return projects

@app.post("/api/projects")
async def create_project(body: ProjectCreate, user=Depends(get_current_user)):
    uid = user["user_id"]
    project = await sb_insert("projects", {
        "nombre": body.nombre,
        "descripcion": body.descripcion,
        "color": body.color,
        "owner_id": uid
    })
    await sb_insert("project_members", {"project_id": project["id"], "user_id": uid, "role": "owner"})
    cols = ["Por hacer", "En proceso", "Revisado", "Hecho"]
    for i, col in enumerate(cols):
        await sb_insert("columns", {"project_id": project["id"], "nombre": col, "orden": i})
    return project

@app.delete("/api/projects/{project_id}")
async def delete_project(project_id: int, user=Depends(get_current_user)):
    await sb_delete("projects", project_id)
    return {"ok": True}

# ═══════════════════════════════════
# API: Columns
# ═══════════════════════════════════

@app.get("/api/projects/{project_id}/columns")
async def get_columns(project_id: int, user=Depends(get_current_user)):
    return await sb_query("columns", [f"project_id=eq.{project_id}"], {"select": "*", "order": "orden.asc"})

class ColumnCreate(BaseModel):
    nombre: str
    color: Optional[str] = "#E8A87C"

@app.post("/api/projects/{project_id}/columns")
async def create_column(project_id: int, body: ColumnCreate, user=Depends(get_current_user)):
    columns = await sb_query("columns", [f"project_id=eq.{project_id}"], {"select": "orden", "order": "orden.desc", "limit": "1"})
    next_order = (columns[0]["orden"] + 1) if columns else 0
    return await sb_insert("columns", {"project_id": project_id, "nombre": body.nombre, "color": body.color, "orden": next_order})

@app.put("/api/columns/{column_id}")
async def update_column(column_id: int, body: ColumnCreate, user=Depends(get_current_user)):
    return await sb_update("columns", column_id, {"nombre": body.nombre, "color": body.color})

@app.delete("/api/columns/{column_id}")
async def delete_column(column_id: int, user=Depends(get_current_user)):
    await sb_delete("columns", column_id)
    return {"ok": True}

# ═══════════════════════════════════
# API: Cards
# ═══════════════════════════════════

class CardCreate(BaseModel):
    column_id: int
    titulo: str
    descripcion: Optional[str] = ""
    asignado_a: Optional[int] = None
    fecha_limite: Optional[str] = None
    prioridad: Optional[str] = "media"

@app.get("/api/projects/{project_id}/cards")
async def get_cards(project_id: int, user=Depends(get_current_user)):
    return await sb_query("cards", [f"project_id=eq.{project_id}"], {
        "select": "*,asignado_a_user:users!cards_asignado_a_fkey(nombre,email),column:columns!cards_column_id_fkey(nombre,color)",
        "order": "orden.asc"
    })

@app.post("/api/projects/{project_id}/cards")
async def create_card(project_id: int, body: CardCreate, user=Depends(get_current_user)):
    cards = await sb_query("cards", [f"column_id=eq.{body.column_id}"], {"select": "orden", "order": "orden.desc", "limit": "1"})
    next_order = (cards[0]["orden"] + 1) if cards else 0
    card = await sb_insert("cards", {
        "column_id": body.column_id,
        "project_id": project_id,
        "titulo": body.titulo,
        "descripcion": body.descripcion,
        "asignado_a": body.asignado_a,
        "fecha_limite": body.fecha_limite,
        "prioridad": body.prioridad,
        "orden": next_order
    })
    if body.asignado_a:
        await sb_insert("notifications", {
            "user_id": body.asignado_a,
            "tipo": "asignacion",
            "titulo": "Nueva tarea asignada",
            "mensaje": f"Te asignaron: {body.titulo}"
        })
    return card

@app.put("/api/cards/{card_id}")
async def update_card(card_id: int, body: CardCreate, user=Depends(get_current_user)):
    data = {
        "titulo": body.titulo,
        "descripcion": body.descripcion,
        "asignado_a": body.asignado_a,
        "fecha_limite": body.fecha_limite,
        "prioridad": body.prioridad,
        "updated_at": datetime.utcnow().isoformat()
    }
    return await sb_update("cards", card_id, data)

@app.put("/api/cards/{card_id}/move")
async def move_card(card_id: int, column_id: int = Form(...), user=Depends(get_current_user)):
    cards = await sb_query("cards", [f"column_id=eq.{column_id}"], {"select": "orden", "order": "orden.desc", "limit": "1"})
    next_order = (cards[0]["orden"] + 1) if cards else 0
    return await sb_update("cards", card_id, {"column_id": column_id, "orden": next_order, "updated_at": datetime.utcnow().isoformat()})

@app.delete("/api/cards/{card_id}")
async def delete_card(card_id: int, user=Depends(get_current_user)):
    await sb_delete("cards", card_id)
    return {"ok": True}

# ═══════════════════════════════════
# API: Comments
# ═══════════════════════════════════

@app.get("/api/cards/{card_id}/comments")
async def get_comments(card_id: int, user=Depends(get_current_user)):
    return await sb_query("card_comments", [f"card_id=eq.{card_id}"], {
        "select": "*,user:users!card_comments_user_id_fkey(nombre,avatar)",
        "order": "created_at.desc"
    })

class CommentCreate(BaseModel):
    contenido: str

@app.post("/api/cards/{card_id}/comments")
async def add_comment(card_id: int, body: CommentCreate, user=Depends(get_current_user)):
    uid = user["user_id"]
    return await sb_insert("card_comments", {
        "card_id": card_id,
        "user_id": uid,
        "contenido": body.contenido
    })

# ═══════════════════════════════════
# API: Notifications
# ═══════════════════════════════════

@app.get("/api/notifications")
async def get_notifications(user=Depends(get_current_user)):
    uid = user["user_id"]
    return await sb_query("notifications", [f"user_id=eq.{uid}"], {"order": "created_at.desc", "limit": "50"})

@app.put("/api/notifications/{notif_id}/read")
async def mark_read(notif_id: int, user=Depends(get_current_user)):
    return await sb_update("notifications", notif_id, {"leida": True})

# ═══════════════════════════════════
# API: Dashboard Stats
# ═══════════════════════════════════

@app.get("/api/dashboard/stats")
async def dashboard_stats(user=Depends(get_current_user)):
    uid = user["user_id"]
    projects = await sb_query("projects", [f"owner_id=eq.{uid}"], {"select": "id"})
    total_projects = len(projects)
    total_cards = 0
    cards_by_priority = {"baja": 0, "media": 0, "alta": 0, "urgente": 0}
    for p in projects:
        pid = p["id"]
        cards = await sb_query("cards", [f"project_id=eq.{pid}"], {"select": "prioridad"})
        total_cards += len(cards)
        for c in cards:
            prio = c.get("prioridad", "media")
            cards_by_priority[prio] = cards_by_priority.get(prio, 0) + 1
    return {
        "projects": total_projects,
        "cards": total_cards,
        "by_priority": cards_by_priority
    }

# ═══════════════════════════════════
# SPA: Serve frontend
# ═══════════════════════════════════

@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        return Response(status_code=404)
    file_path = os.path.join(STATIC_DIR, full_path)
    if os.path.isfile(file_path):
        return FileResponse(file_path)
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))
