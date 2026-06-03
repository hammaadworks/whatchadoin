import uuid
from typing import Optional
from pydantic import BaseModel
from app.models.user import UserBase

class UserCreate(UserBase):
    """Schema for creating a new user."""
    pass

class UserUpdate(BaseModel):
    """Schema for updating a user's data."""
    username: Optional[str] = None
    daily_buffers: Optional[dict] = None
    day_start_hour: Optional[int] = None
    week_start_day: Optional[int] = None
    fill_direction: Optional[str] = None
    timezone_offset: Optional[int] = None

class UserRead(UserBase):
    """Schema for reading a user's data."""
    id: uuid.UUID
