import uuid
from typing import List

from fastapi import APIRouter, HTTPException

from app.database import SessionDep
from app.schemas.user import UserCreate, UserRead, UserUpdate
from app.services.user_service import UserService

router = APIRouter(prefix="/users", tags=["users"])

@router.post("/", response_model=UserRead)
def create_user(user: UserCreate, session: SessionDep):
    """Creates a new user."""
    return UserService.create_user(session, user)

@router.get("/", response_model=List[UserRead])
def read_users(session: SessionDep):
    """Retrieves all users."""
    return UserService.list_users(session)

@router.get("/{user_id}", response_model=UserRead)
def read_user(user_id: uuid.UUID, session: SessionDep):
    """Retrieves a single user by ID."""
    return UserService.get_user(session, user_id)

@router.patch("/{user_id}", response_model=UserRead)
def update_user(user_id: uuid.UUID, user_update: UserUpdate, session: SessionDep):
    """Updates a user's data."""
    return UserService.update_user(session, user_id, user_update)

@router.get("/by-username/{username}", response_model=UserRead)
def read_user_by_username(username: str, session: SessionDep):
    """Retrieves a user by their username."""
    user = UserService.get_user_by_username(session, username)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user
