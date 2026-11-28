from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, StringConstraints

from app import auth
from app.auth import current_user, require_admin

router = APIRouter()
Role = Literal["user", "admin"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Password = Annotated[SecretStr, Field(min_length=12, max_length=128)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Register(Input):
    email: EmailStr
    password: Password
    name: Name | None = None


class CreateUser(Register):
    role: Role = "user"


class UserUpdate(Input):
    email: EmailStr | None = None
    password: Password | None = None
    role: Role | None = None
    name: Name | None = None


class Login(Input):
    email: EmailStr
    password: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class Refresh(Input):
    refresh_token: Annotated[SecretStr, Field(min_length=1, max_length=256)]


class User(BaseModel):
    id: str
    email: EmailStr
    name: str | None
    role: Role
    created_at: int


class Tokens(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"]
    expires_in: int


@router.post("/auth/register", response_model=User, status_code=201, tags=["Authentication"])
def register(data: Register):
    return auth.register(str(data.email), data.password.get_secret_value(), data.name)


@router.post("/auth/login", response_model=Tokens, tags=["Authentication"])
def login_route(data: Login, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return auth.login(str(data.email), data.password.get_secret_value())


@router.post("/auth/refresh", response_model=Tokens, tags=["Authentication"])
def refresh_route(data: Refresh, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return auth.refresh_session(data.refresh_token.get_secret_value())


@router.post("/auth/logout", status_code=204, tags=["Authentication"])
def logout(actor: dict = Depends(current_user)):
    auth.logout(actor)
    return Response(status_code=204)


@router.get("/users/me", response_model=User, tags=["Users"])
def self_profile(actor: dict = Depends(current_user)):
    return actor


@router.get("/users", response_model=list[User], tags=["Users"])
def list_users(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
               actor: dict = Depends(require_admin)):
    return auth.list_users(limit, offset)


@router.post("/users", status_code=201, response_model=User, tags=["Users"])
def create_user(data: CreateUser, actor: dict = Depends(require_admin)):
    return auth.create_user(str(data.email), data.password.get_secret_value(), data.name, data.role, actor)


@router.get("/users/{user_id}", response_model=User, tags=["Users"])
def get_user(user_id: str, actor: dict = Depends(current_user)):
    return auth.get_user(user_id, actor)


@router.patch("/users/{user_id}", response_model=User, tags=["Users"])
def update_user(user_id: str, data: UserUpdate, actor: dict = Depends(current_user)):
    changes = data.model_dump(exclude_unset=True)
    if data.password is not None:
        changes['password'] = data.password.get_secret_value()
    return auth.update_user(user_id, changes, actor)


@router.delete("/users/{user_id}", status_code=204, tags=["Users"])
def delete_user(user_id: str, actor: dict = Depends(current_user)):
    auth.delete_user(user_id, actor)
    return Response(status_code=204)
