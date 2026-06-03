import uuid
from datetime import datetime
from typing import Optional
from pydantic import BaseModel

class WaitlistCreate(BaseModel):
    email: str
    name: Optional[str] = None

class WaitlistRead(BaseModel):
    id: uuid.UUID
    email: str
    name: Optional[str] = None
    referral_count: int
    created_at: datetime

class TestimonialCreate(BaseModel):
    author_name: str
    author_title: str
    content: str
    rating: int = 5
    avatar_url: Optional[str] = None
    is_published: bool = False

class FeedbackCreate(BaseModel):
    user_id: uuid.UUID
    content: str

class FeedbackRead(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    user_username: str
    content: str
    created_at: datetime
