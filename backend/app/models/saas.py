import uuid
from datetime import datetime, timezone
from typing import Optional, TYPE_CHECKING
from sqlmodel import Field, Relationship, SQLModel

if TYPE_CHECKING:
    from .user import User

class WaitlistEntry(SQLModel, table=True):
    """Represents a potential lead in the SaaS waitlist."""
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    email: str = Field(index=True, unique=True)
    name: Optional[str] = None
    referral_count: int = Field(default=0)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Testimonial(SQLModel, table=True):
    """Dynamic social proof for the landing page."""
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    author_name: str
    author_title: str
    content: str
    rating: int = Field(default=5)
    avatar_url: Optional[str] = None
    is_published: bool = Field(default=False)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Feedback(SQLModel, table=True):
    """User feedback for the application."""
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="user.id", index=True)
    content: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    # Relationships
    user: "User" = Relationship(back_populates="feedbacks")
