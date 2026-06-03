import uuid
from datetime import datetime, date
from typing import Optional
from pydantic import BaseModel, Field
from app.models.ledger import TargetPhaseBase, HabitLogBase

class TargetPhaseCreate(BaseModel):
    """Schema for creating a new target phase for a habit."""
    habit_id: uuid.UUID
    start_date: date
    end_date: Optional[date] = None
    target_value: float
    unit: Optional[str] = Field(default=None, description="The unit for target_value, will be converted to base units.")

class TargetPhaseRead(TargetPhaseBase):
    """Schema for reading a target phase's data."""
    id: uuid.UUID

class HabitLogCreate(HabitLogBase):
    """Schema for creating a new habit log via certain internal endpoints."""
    pass

class HabitLogRead(HabitLogBase):
    """Schema for reading a habit log's data."""
    id: uuid.UUID
    created_at: datetime

class HabitLogRequest(BaseModel):
    """Schema for creating a new habit log from user input, allows specifying units."""
    logged_date: date
    value: float
    unit: str
