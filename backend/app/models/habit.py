import uuid
from datetime import date, datetime, timezone
from typing import Optional, List, TYPE_CHECKING
from sqlalchemy import Column, JSON
from sqlmodel import Field, Relationship, SQLModel
from app.core.enums import FrequencyType
from app.core.constants import DEFAULT_PRIORITY

if TYPE_CHECKING:
    from .user import User
    from .ledger import TargetPhase, HabitLog

class HabitBase(SQLModel):
    """Base model for a habit, containing shared properties."""
    name: str = Field(index=True)
    user_id: uuid.UUID = Field(foreign_key="user.id", index=True)
    is_stacked: bool = Field(default=False, description="If true, allows debt/buffer to accumulate.")
    priority: int = Field(default=DEFAULT_PRIORITY, description="Lower number means higher priority.")
    start_date: date = Field(default_factory=lambda: datetime.now(timezone.utc).date())
    base_unit_name: str = Field(default="seconds", description="The smallest unit for tracking this habit.")
    unit_hierarchy: dict = Field(
        default_factory=dict,
        sa_column=Column(JSON),
        description="Defines conversion rates between different units."
    )
    mark_off_unit: str = Field(description="The primary unit used for logging progress.")
    display_unit: Optional[str] = Field(default=None, description="The unit preferred for UI display.")
    color: Optional[str] = Field(default=None, description="A hex color code for UI theming.")
    frequency_type: FrequencyType = Field(default=FrequencyType.DAILY, description="Frequency type: daily, weekly, monthly.")
    frequency_count: int = Field(default=1, description="Number of times per frequency period.")

class Habit(HabitBase, table=True):
    """Represents a habit in the database, linked to a user."""
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)

    # Relationships
    user: "User" = Relationship(back_populates="habits")
    target_phases: List["TargetPhase"] = Relationship(back_populates="habit", cascade_delete=True)
    habit_logs: List["HabitLog"] = Relationship(back_populates="habit", cascade_delete=True)
