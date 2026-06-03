import uuid
from datetime import date, datetime, timezone
from typing import Optional, TYPE_CHECKING
from sqlalchemy import Index
from sqlmodel import Field, Relationship, SQLModel

if TYPE_CHECKING:
    from .habit import Habit

class TargetPhaseBase(SQLModel):
    """Base model for a target phase, defining a goal for a specific period."""
    habit_id: uuid.UUID = Field(foreign_key="habit.id", index=True)
    start_date: date
    end_date: Optional[date] = Field(default=None, description="If null, the phase continues indefinitely.")
    target_value: float
    unit: str = Field(default="seconds", description="The unit this target_value was defined in.")

class TargetPhase(TargetPhaseBase, table=True):
    """Represents a target phase for a habit in the database."""
    __table_args__ = (
        Index("ix_target_phase_habit_id_start_date", "habit_id", "start_date"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    
    # Relationships
    habit: "Habit" = Relationship(back_populates="target_phases")

class HabitLogBase(SQLModel):
    """Base model for a log entry, representing an instance of a habit performed."""
    habit_id: uuid.UUID = Field(foreign_key="habit.id", index=True)
    logged_date: date = Field(index=True)
    value: float
    unit: str = Field(default="seconds", description="The unit this value was logged in.")

class HabitLog(HabitLogBase, table=True):
    """Represents a single log of a habit performed on a specific date."""
    __table_args__ = (
        Index("ix_habit_log_habit_id_logged_date", "habit_id", "logged_date"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    
    # Relationships
    habit: "Habit" = Relationship(back_populates="habit_logs")
