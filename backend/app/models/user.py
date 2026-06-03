import uuid
from typing import List, TYPE_CHECKING
from sqlalchemy import Column, JSON
from sqlmodel import Field, Relationship, SQLModel
from app.core.enums import FillDirection

if TYPE_CHECKING:
    from .habit import Habit
    from .saas import Feedback

class UserBase(SQLModel):
    """Base model for a user, containing shared properties."""
    username: str = Field(index=True, unique=True)
    daily_buffers: dict = Field(
        default_factory=dict, 
        sa_column=Column(JSON),
        description="Named time deductions in seconds (e.g., {'Sleep': 28800, 'Chores': 7200})."
    )
    day_start_hour: int = Field(default=0, description="The hour (0-23) when the user's day starts.")
    week_start_day: int = Field(default=0, description="The day (0-6, 0=Monday) when the user's week starts.")
    fill_direction: FillDirection = Field(default=FillDirection.START_DATE, description="Direction to fill deficits.")
    timezone_offset: int = Field(default=0, description="Timezone offset in minutes from UTC (e.g., 330 for IST).")

class User(UserBase, table=True):
    """Represents a user in the database."""
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    
    # Relationships
    habits: List["Habit"] = Relationship(back_populates="user", cascade_delete=True)
    feedbacks: List["Feedback"] = Relationship(back_populates="user", cascade_delete=True)
