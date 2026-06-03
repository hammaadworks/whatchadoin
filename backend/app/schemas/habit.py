import uuid
from typing import Optional, List
from pydantic import BaseModel
from app.models.habit import HabitBase

class HabitCreate(HabitBase):
    """Schema for creating a new habit."""
    pass

class HabitUpdate(BaseModel):
    """Schema for updating an existing habit."""
    name: Optional[str] = None
    priority: Optional[int] = None
    start_date: Optional[str] = None # Using str to avoid date validation issues during partial update if needed, or keep as date
    is_stacked: Optional[bool] = None
    base_unit_name: Optional[str] = None
    unit_hierarchy: Optional[dict] = None
    mark_off_unit: Optional[str] = None
    display_unit: Optional[str] = None
    color: Optional[str] = None
    frequency_type: Optional[str] = None
    frequency_count: Optional[int] = None

class HabitRead(HabitBase):
    """Schema for reading a habit's data."""
    id: uuid.UUID

class TimelineDaySchema(BaseModel):
    """Represents the state of a single day in the habit timeline view."""
    date: str
    target: float
    physically_logged_today: float
    allocated_to_this_day: float
    is_full: bool
    received_from_surplus: float = 0
    contributed_to_others: float = 0

class HabitStateRead(BaseModel):
    """Represents the complete, calculated state of a habit for dashboard display."""
    habit_id: uuid.UUID
    todayDeficit: float
    historicalDebt: float
    futureBuffer: float
    todayTarget: float = 0.0
    totalLifetimeSeconds: float
    avgWorkPerDay: float
    debtVelocity: float
    projectedClearanceDate: Optional[str] = None
    display_unit: Optional[str] = None
    mark_off_unit: str
    timeline: List[TimelineDaySchema] = []
