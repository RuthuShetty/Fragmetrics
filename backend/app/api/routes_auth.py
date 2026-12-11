"""
Email Account Authentication, 2FA TOTP, Active Sessions, Password Reset, and Guest Mode routes.
"""

from typing import Optional
from fastapi import APIRouter, Header, Request
from pydantic import BaseModel

from app.core.auth_store import auth_store

router = APIRouter(prefix="/api/auth", tags=["auth"])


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
def auth_status(x_fm_session: Optional[str] = Header(default=None)) -> dict:
    return auth_store.get_status(x_fm_session)


@router.post("/register")
def register_account(body: RegisterRequest) -> dict:
    return auth_store.register(body.email, body.password, body.confirm_password)


@router.post("/verify-email")
def verify_email_code(body: VerifyEmailRequest) -> dict:
    return auth_store.verify_email(body.email, body.code)


@router.post("/resend-code")
def resend_verification_code(body: EmailOnlyRequest) -> dict:
    return auth_store.resend_code(body.email)


@router.post("/login")
def login_account(body: LoginRequest, request: Request) -> dict:
    ua = request.headers.get("user-agent")
    return auth_store.login(body.email, body.password, totp_code=body.totp_code, user_agent=ua)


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
def verify_two_factor_login(body: TwoFactorLoginVerifyRequest, request: Request) -> dict:
    return auth_store.verify_two_factor_login(
        body.challenge_token,
        body.code,
        user_agent=request.headers.get("user-agent"),
    )


@router.post("/2fa/setup")
def setup_two_factor(x_fm_session: Optional[str] = Header(default=None)) -> dict:
    return auth_store.setup_two_factor(x_fm_session)


@router.post("/2fa/regenerate-setup")
def regenerate_two_factor_setup(
    body: Optional[PasswordOptionalRequest] = None,
    x_fm_session: Optional[str] = Header(default=None),
) -> dict:
    return auth_store.regenerate_two_factor_setup(
        x_fm_session,
        password=body.password if body else None,
    )


@router.post("/2fa/enable")
def enable_two_factor(
    body: TwoFactorCodeRequest,
    x_fm_session: Optional[str] = Header(default=None),
) -> dict:
    return auth_store.enable_two_factor(x_fm_session, body.code)


@router.post("/2fa/recovery-codes/regenerate")
def regenerate_recovery_codes(
    body: PasswordConfirmRequest,
    x_fm_session: Optional[str] = Header(default=None),
) -> dict:
    return auth_store.regenerate_recovery_codes(x_fm_session, body.password)


@router.post("/2fa/disable")
def disable_two_factor(
    body: DisableTwoFactorRequest,
    x_fm_session: Optional[str] = Header(default=None),
) -> dict:
    return auth_store.disable_two_factor(x_fm_session, body.password, body.code)


@router.get("/sessions")
def list_sessions(x_fm_session: Optional[str] = Header(default=None)) -> dict:
    return {"sessions": auth_store.list_active_sessions(x_fm_session)}


@router.delete("/sessions/{session_id}")
def revoke_session(
    session_id: str,
    x_fm_session: Optional[str] = Header(default=None),
) -> dict:
    return auth_store.revoke_session_by_id(x_fm_session, session_id)


@router.post("/sessions/revoke-others")
def revoke_other_sessions(x_fm_session: Optional[str] = Header(default=None)) -> dict:
    return auth_store.revoke_other_sessions(x_fm_session)


@router.post("/guest")
def start_guest_session(request: Request) -> dict:
    return auth_store.start_guest(user_agent=request.headers.get("user-agent"))


@router.post("/logout")
def logout_session(x_fm_session: Optional[str] = Header(default=None)) -> dict:
    return auth_store.logout(x_fm_session)
