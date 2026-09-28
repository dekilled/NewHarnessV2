import hashlib
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlparse

import bcrypt
import httpx
import jwt
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from core import audit, db

router = APIRouter(prefix="/api/auth")
ALG = "HS256"
ACCESS_MIN = 60
REFRESH_DAYS = 7
MAX_FAILS = 5
LOCK_MIN = 15
PUBLIC_PATHS = {"/api/", "/api/auth/login", "/api/auth/refresh", "/api/auth/logout", "/api/auth/google/session"}
EMERGENT_SESSION_URL = "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"


def _secret() -> str:
    return os.environ["JWT_SECRET"]


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    return bool(hashed) and bcrypt.checkpw(pw.encode(), hashed.encode())


def _token(user_id: str, kind: str, delta: timedelta) -> str:
    return jwt.encode({"sub": user_id, "type": kind, "exp": datetime.now(timezone.utc) + delta}, _secret(), algorithm=ALG)


def _set_cookie(resp: Response, key: str, value: str, max_age: int):
    resp.set_cookie(key=key, value=value, httponly=True, secure=True, samesite="none", max_age=max_age, path="/")


def _issue(resp: Response, user_id: str):
    _set_cookie(resp, "access_token", _token(user_id, "access", timedelta(minutes=ACCESS_MIN)), ACCESS_MIN * 60)
    _set_cookie(resp, "refresh_token", _token(user_id, "refresh", timedelta(days=REFRESH_DAYS)), REFRESH_DAYS * 86400)


def preview_token(project_id: str) -> str:
    return jwt.encode({"sub": project_id, "type": "preview", "exp": datetime.now(timezone.utc) + timedelta(hours=12)}, _secret(), algorithm=ALG)


def verify_preview(token: str) -> Optional[str]:
    try:
        p = jwt.decode(token, _secret(), algorithms=[ALG])
        return p["sub"] if p.get("type") == "preview" else None
    except jwt.InvalidTokenError:
        return None


def public_user(u: dict) -> dict:
    return {"user_id": u["user_id"], "email": u["email"], "name": u.get("name", ""), "role": u.get("role", "admin"), "picture": u.get("picture", "")}


def google_allowlist() -> set[str]:
    raw = os.environ.get("GOOGLE_ALLOWED_EMAILS", "")
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


async def current_user(request: Request) -> Optional[dict]:
    token = request.cookies.get("access_token")
    auth = request.headers.get("Authorization", "")
    if not token and auth.startswith("Bearer "):
        token = auth[7:]
    if token:
        try:
            payload = jwt.decode(token, _secret(), algorithms=[ALG])
            if payload.get("type") == "access":
                return await db.users.find_one({"user_id": payload["sub"]}, {"_id": 0, "password_hash": 0})
        except jwt.InvalidTokenError:
            pass
    st = request.cookies.get("session_token") or (auth[7:] if auth.startswith("Bearer ") else None)
    if st:
        s = await db.user_sessions.find_one({"session_token": st}, {"_id": 0})
        if s:
            exp = s["expires_at"]
            exp = datetime.fromisoformat(exp) if isinstance(exp, str) else exp
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp > datetime.now(timezone.utc):
                return await db.users.find_one({"user_id": s["user_id"]}, {"_id": 0, "password_hash": 0})
    return None


def origin_ok(request: Request) -> bool:
    origin = request.headers.get("origin")
    if not origin:
        return True
    if origin == "null":
        return False
    allowed = {o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip() and o.strip() != "*"}
    hosts = {request.headers.get("host", ""), request.headers.get("x-forwarded-host", "")} - {""}
    return origin in allowed or urlparse(origin).netloc in hosts


class LoginIn(BaseModel):
    email: str
    password: str


def _ip(request: Request) -> str:
    return (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[0].strip()


@router.post("/login")
async def login(body: LoginIn, request: Request, response: Response):
    email = body.email.strip().lower()
    ident = f"{_ip(request)}:{email}"
    att = await db.login_attempts.find_one({"identifier": ident})
    now = datetime.now(timezone.utc)
    if att and att.get("locked_until"):
        lu = att["locked_until"]
        lu = lu.replace(tzinfo=timezone.utc) if lu.tzinfo is None else lu
        if lu > now:
            raise HTTPException(429, f"Muitas tentativas. Tente novamente em {int((lu - now).total_seconds() // 60) + 1} min.")
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user.get("password_hash", "")):
        fails = (att or {}).get("count", 0) + 1
        upd = {"count": fails, "updated_at": now}
        if fails >= MAX_FAILS:
            upd = {"count": 0, "locked_until": now + timedelta(minutes=LOCK_MIN), "updated_at": now}
        await db.login_attempts.update_one({"identifier": ident}, {"$set": upd}, upsert=True)
        await audit("auth", f"Login falhou: {email}", ip=_ip(request))
        raise HTTPException(401, "Email ou senha inválidos")
    await db.login_attempts.delete_many({"identifier": ident})
    _issue(response, user["user_id"])
    await audit("auth", f"Login: {email}", ip=_ip(request))
    return public_user(user)


@router.post("/refresh")
async def refresh(request: Request, response: Response):
    token = request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(401, "Sem refresh token")
    try:
        payload = jwt.decode(token, _secret(), algorithms=[ALG])
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Refresh token inválido")
    if payload.get("type") != "refresh" or not await db.users.find_one({"user_id": payload["sub"]}):
        raise HTTPException(401, "Refresh token inválido")
    _set_cookie(response, "access_token", _token(payload["sub"], "access", timedelta(minutes=ACCESS_MIN)), ACCESS_MIN * 60)
    return {"ok": True}


@router.post("/logout")
async def logout(request: Request, response: Response):
    st = request.cookies.get("session_token")
    if st:
        await db.user_sessions.delete_many({"session_token": st})
    for k in ("access_token", "refresh_token", "session_token"):
        response.delete_cookie(k, path="/", secure=True, samesite="none")
    return {"ok": True}


@router.get("/me")
async def me(request: Request):
    return public_user(request.state.user)


class GoogleIn(BaseModel):
    session_id: str


@router.post("/google/session")
async def google_session(body: GoogleIn, request: Request, response: Response):
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(EMERGENT_SESSION_URL, headers={"X-Session-ID": body.session_id})
    if r.status_code != 200:
        raise HTTPException(401, "Sessão Google inválida")
    data = r.json()
    email = data["email"].strip().lower()
    admin = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    if email not in google_allowlist() and email != admin:
        await audit("auth", f"Login Google negado: {email}", ip=_ip(request))
        raise HTTPException(403, "Esta conta Google não está autorizada neste Harness")
    user = await db.users.find_one({"email": email})
    if not user:
        user = {"user_id": f"user_{uuid.uuid4().hex[:12]}", "email": email, "name": data.get("name", ""), "role": "admin", "created_at": datetime.now(timezone.utc)}
        await db.users.insert_one(dict(user))
    await db.users.update_one({"email": email}, {"$set": {"name": data.get("name") or user.get("name", ""), "picture": data.get("picture", "")}})
    await db.user_sessions.insert_one({"user_id": user["user_id"], "session_token": data["session_token"], "expires_at": datetime.now(timezone.utc) + timedelta(days=7), "created_at": datetime.now(timezone.utc)})
    _set_cookie(response, "session_token", data["session_token"], 7 * 86400)
    await audit("auth", f"Login Google: {email}", ip=_ip(request))
    return public_user(await db.users.find_one({"email": email}, {"_id": 0}))


async def seed_admin():
    email = os.environ["ADMIN_EMAIL"].strip().lower()
    pw = os.environ["ADMIN_PASSWORD"]
    existing = await db.users.find_one({"email": email})
    if not existing:
        await db.users.insert_one({"user_id": f"user_{uuid.uuid4().hex[:12]}", "email": email, "name": "Admin", "role": "admin",
                                   "password_hash": hash_password(pw), "created_at": datetime.now(timezone.utc)})
    elif not verify_password(pw, existing.get("password_hash", "")):
        await db.users.update_one({"email": email}, {"$set": {"password_hash": hash_password(pw)}})
    await db.users.create_index("email", unique=True)
    await db.users.create_index("user_id", unique=True)
    await db.login_attempts.create_index("identifier")
    await db.user_sessions.create_index("session_token")
    await db.user_sessions.create_index("expires_at", expireAfterSeconds=0)


def new_secret() -> str:
    return hashlib.sha256(secrets.token_bytes(32)).hexdigest()
