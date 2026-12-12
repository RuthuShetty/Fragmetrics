"""
Email Account Authentication, 2FA TOTP, Active Sessions, Password Reset, and Guest Mode routes.
"""

import os
from typing import Optional
from fastapi import APIRouter, Cookie, Depends, Header, Request, Response
from pydantic import BaseModel

from app.core.auth_store import SESSION_TTL_DAYS, auth_store

router = APIRouter(prefix="/api/auth", tags=["auth"])

SESSION_COOKIE_NAME = "fm_session"


def resolve_request_session(
    x_fm_session: Optional[str] = Header(default=None),
    fm_session: Optional[str] = Cookie(default=None),
) -> Optional[str]:
    if x_fm_session and x_fm_session.strip():
        return x_fm_session.strip()
    if fm_session and fm_session.strip():
        return fm_session.strip()
    return None


def _is_https_request(request: Request) -> bool:
    forwarded_proto = request.headers.get("x-forwarded-proto", "").lower()
    return (
        request.url.scheme == "https"
        or forwarded_proto == "https"
        or bool(os.environ.get("VERCEL"))
    )


def _set_session_cookie(response: Response, request: Request, token: Optional[str]) -> None:
    if not token:
        return
    is_https = _is_https_request(request)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_DAYS * 86400,
        httponly=True,
        secure=is_https,
        samesite="none" if is_https else "lax",
        path="/",
    )


def _clear_session_cookie(response: Response, request: Request) -> None:
    is_https = _is_https_request(request)
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=is_https,
        samesite="none" if is_https else "lax",
    )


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
) -> dict:
    status = auth_store.get_status(session_token)
    if session_token and status.get("session") is None and request.cookies.get(SESSION_COOKIE_NAME):
        _clear_session_cookie(response, request)
    return status


@router.post("/register")
def register_account(body: RegisterRequest) -> dict:
    return auth_store.register(body.email, body.password, body.confirm_password)


@router.post("/verify-email")
def verify_email_code(body: VerifyEmailRequest, request: Request, response: Response) -> dict:
    result = auth_store.verify_email(body.email, body.code)
    _set_session_cookie(response, request, result.get("session_token"))
    return result


@router.post("/resend-code")
def resend_verification_code(body: EmailOnlyRequest) -> dict:
    return auth_store.resend_code(body.email)


@router.post("/login")
def login_account(body: LoginRequest, request: Request, response: Response) -> dict:
    ua = request.headers.get("user-agent")
    result = auth_store.login(body.email, body.password, totp_code=body.totp_code, user_agent=ua)
    _set_session_cookie(response, request, result.get("session_token"))
    return result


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
    _set_session_cookie(response, request, result.get("session_token"))
    return result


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
        _clear_session_cookie(response, request)
    return result


@router.post("/sessions/revoke-others")
def revoke_other_sessions(session_token: Optional[str] = Depends(resolve_request_session)) -> dict:
    return auth_store.revoke_other_sessions(session_token)


@router.post("/guest")
def start_guest_session(request: Request, response: Response) -> dict:
    result = auth_store.start_guest(user_agent=request.headers.get("user-agent"))
    _set_session_cookie(response, request, result.get("session_token"))
    return result


@router.post("/logout")
def logout_session(
    request: Request,
    response: Response,
    session_token: Optional[str] = Depends(resolve_request_session),
) -> dict:
    result = auth_store.logout(session_token)
    _clear_session_cookie(response, request)
    return result
