"""
Email Account Authentication, 2FA TOTP, Active Sessions, Password Reset, and Guest Mode routes.
"""

import os
from typing import Optional
import urllib.parse
from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel

from app.core.auth_store import ACCESS_TOKEN_TTL_SECONDS, SESSION_TTL_DAYS, auth_store

router = APIRouter(prefix="/api/auth", tags=["auth"])

SESSION_COOKIE_NAME = "fm_session"
REFRESH_COOKIE_NAME = "fm_refresh"


def extract_trusted_client_ip(request: Request) -> str:
    """Return client IP from Vercel-managed header when deployed on Vercel, else socket client host."""
    if os.environ.get("VERCEL"):
        vercel_ip = (request.headers.get("x-vercel-forwarded-for") or "").strip()
        if vercel_ip:
            return vercel_ip.split(",")[0].strip()[:64]
    return (request.client.host if request.client else "") or "unknown"


def resolve_request_session(
    x_fm_session: Optional[str] = Header(default=None),
    fm_session: Optional[str] = Cookie(default=None),
) -> Optional[str]:
    if x_fm_session and x_fm_session.strip():
        return x_fm_session.strip()
    if fm_session and fm_session.strip():
        return fm_session.strip()
    return None


def has_refresh_session_cookie(fm_refresh: Optional[str] = Cookie(default=None)) -> bool:
    return bool(fm_refresh and fm_refresh.strip())


def _is_https_request(request: Request) -> bool:
    forwarded_proto = request.headers.get("x-forwarded-proto", "").lower()
    return (
        request.url.scheme == "https"
        or forwarded_proto == "https"
        or bool(os.environ.get("VERCEL"))
    )


def _is_cross_origin_browser(request: Request) -> bool:
    if request.headers.get("x-fm-same-origin") == "1":
        return False
    origin = request.headers.get("origin")
    if not origin:
        return False
    origin_host = (urllib.parse.urlparse(origin).hostname or "").lower()
    host_header = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(":")[0].lower()
    return bool(origin_host and host_header and origin_host != host_header)


def _cookie_policy(request: Request) -> tuple[bool, str]:
    is_https = _is_https_request(request)
    cross_origin = _is_cross_origin_browser(request)
    samesite = "none" if (is_https and cross_origin) else "lax"
    return is_https, samesite


def _set_auth_cookies(
    response: Response,
    request: Request,
    access_token: Optional[str],
    refresh_token: Optional[str] = None,
) -> None:
    secure, samesite = _cookie_policy(request)
    if access_token:
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=access_token,
            max_age=ACCESS_TOKEN_TTL_SECONDS,
            httponly=True,
            secure=secure,
            samesite=samesite,
            path="/",
        )
    if refresh_token:
        response.set_cookie(
            key=REFRESH_COOKIE_NAME,
            value=refresh_token,
            max_age=SESSION_TTL_DAYS * 86400,
            httponly=True,
            secure=secure,
            samesite=samesite,
            path="/api",
        )


def _clear_auth_cookies(response: Response, request: Request) -> None:
    secure, samesite = _cookie_policy(request)
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=secure,
        samesite=samesite,
    )
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/api",
        httponly=True,
        secure=secure,
        samesite=samesite,
    )
    # Clear any legacy /api/auth scoped cookie from earlier deployments
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/api/auth",
        httponly=True,
        secure=secure,
        samesite=samesite,
    )


def _finalise_session_response(response: Response, request: Request, result: dict) -> dict:
    access_tok = result.get("session_token")
    refresh_tok = result.pop("_refresh_token", None)
    _set_auth_cookies(response, request, access_tok, refresh_tok)
    return result


class RegisterRequest(BaseModel):
    email: str
    password: str
    confirm_password: str


class VerifyEmailRequest(BaseModel):
    email: str
    code: str


class EmailOnlyRequest(BaseModel):
    email: str


class LoginRequest(BaseModel):
    email: str
    password: str
    totp_code: Optional[str] = None


class ResetPasswordRequest(BaseModel):
    email: str
    code: str
    new_password: str
    confirm_password: str


class TwoFactorLoginVerifyRequest(BaseModel):
    challenge_token: str
    code: str


class TwoFactorCodeRequest(BaseModel):
    code: str


class PasswordOptionalRequest(BaseModel):
    password: Optional[str] = None


class PasswordConfirmRequest(BaseModel):
    password: str


class DisableTwoFactorRequest(BaseModel):
    password: str
    code: str


@router.get("/status")
def auth_status(
    request: Request,
    response: Response,
    session_token: Optional[str] = Depends(resolve_request_session),
    fm_refresh: Optional[str] = Cookie(default=None),
) -> dict:
    status = auth_store.get_status(session_token, refresh_token=fm_refresh)
    rotated_access = status.pop("_rotated_access_token", None)
    rotated_refresh = status.pop("_rotated_refresh_token", None)
    if rotated_access and rotated_refresh:
        _set_auth_cookies(response, request, rotated_access, rotated_refresh)
    elif status.get("session") is None and status.get("session_expired") and (
        request.cookies.get(SESSION_COOKIE_NAME) or request.cookies.get(REFRESH_COOKIE_NAME)
    ):
        _clear_auth_cookies(response, request)
    return status


@router.post("/refresh")
def refresh_auth_session(
    request: Request,
    response: Response,
    fm_refresh: Optional[str] = Cookie(default=None),
) -> dict:
    try:
        result = auth_store.refresh_session(fm_refresh)
    except HTTPException as exc:
        if exc.status_code == 401:
            _clear_auth_cookies(response, request)
        raise
    return _finalise_session_response(response, request, result)


@router.post("/register")
def register_account(body: RegisterRequest) -> dict:
    return auth_store.register(body.email, body.password, body.confirm_password)


@router.post("/verify-email")
def verify_email_code(body: VerifyEmailRequest, request: Request, response: Response) -> dict:
    result = auth_store.verify_email(body.email, body.code)
    return _finalise_session_response(response, request, result)


@router.post("/resend-code")
def resend_verification_code(body: EmailOnlyRequest) -> dict:
    return auth_store.resend_code(body.email)


@router.post("/login")
def login_account(body: LoginRequest, request: Request, response: Response) -> dict:
    ua = request.headers.get("user-agent")
    client_ip = extract_trusted_client_ip(request)
    result = auth_store.login(
        body.email,
        body.password,
        totp_code=body.totp_code,
        user_agent=ua,
        client_ip=client_ip,
    )
    return _finalise_session_response(response, request, result)


@router.post("/forgot-password")
def forgot_password(body: EmailOnlyRequest) -> dict:
    return auth_store.forgot_password(body.email)


@router.post("/reset-password")
def reset_password(body: ResetPasswordRequest) -> dict:
    return auth_store.reset_password(
        body.email,
        body.code,
        body.new_password,
        body.confirm_password,
    )


@router.post("/2fa/login-verify")
def verify_two_factor_login(body: TwoFactorLoginVerifyRequest, request: Request, response: Response) -> dict:
    result = auth_store.verify_two_factor_login(
        body.challenge_token,
        body.code,
        user_agent=request.headers.get("user-agent"),
    )
    return _finalise_session_response(response, request, result)


@router.post("/2fa/setup")
def setup_two_factor(session_token: Optional[str] = Depends(resolve_request_session)) -> dict:
    return auth_store.setup_two_factor(session_token)


@router.post("/2fa/regenerate-setup")
def regenerate_two_factor_setup(
    body: Optional[PasswordOptionalRequest] = None,
    session_token: Optional[str] = Depends(resolve_request_session),
) -> dict:
    return auth_store.regenerate_two_factor_setup(
        session_token,
        password=body.password if body else None,
    )


@router.post("/2fa/enable")
def enable_two_factor(
    body: TwoFactorCodeRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
) -> dict:
    return auth_store.enable_two_factor(session_token, body.code)


@router.post("/2fa/recovery-codes/regenerate")
def regenerate_recovery_codes(
    body: PasswordConfirmRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
) -> dict:
    return auth_store.regenerate_recovery_codes(session_token, body.password)


@router.post("/2fa/disable")
def disable_two_factor(
    body: DisableTwoFactorRequest,
    session_token: Optional[str] = Depends(resolve_request_session),
) -> dict:
    return auth_store.disable_two_factor(session_token, body.password, body.code)


@router.get("/sessions")
def list_sessions(session_token: Optional[str] = Depends(resolve_request_session)) -> dict:
    return {"sessions": auth_store.list_active_sessions(session_token)}


@router.delete("/sessions/{session_id}")
def revoke_session(
    session_id: str,
    request: Request,
    response: Response,
    session_token: Optional[str] = Depends(resolve_request_session),
) -> dict:
    result = auth_store.revoke_session_by_id(session_token, session_id)
    if result.get("logged_out_current"):
        _clear_auth_cookies(response, request)
    return result


@router.post("/sessions/revoke-others")
def revoke_other_sessions(session_token: Optional[str] = Depends(resolve_request_session)) -> dict:
    return auth_store.revoke_other_sessions(session_token)


@router.post("/guest")
def start_guest_session(request: Request, response: Response) -> dict:
    result = auth_store.start_guest(user_agent=request.headers.get("user-agent"))
    return _finalise_session_response(response, request, result)


@router.post("/logout")
def logout_session(
    request: Request,
    response: Response,
    session_token: Optional[str] = Depends(resolve_request_session),
    fm_refresh: Optional[str] = Cookie(default=None),
) -> dict:
    result = auth_store.logout(session_token, refresh_token=fm_refresh)
    _clear_auth_cookies(response, request)
    return result
