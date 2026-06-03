import uuid
from typing import List, Optional
from pydantic import BaseModel
from datetime import date

class AgendaItem(BaseModel):
    """Represents a single habit item on the dashboard agenda."""
    habit_id: uuid.UUID
    name: str
    priority: int
    start_date: date
    base_unit_name: str
    unit_hierarchy: dict
    todayDeficit: float
    historicalDebt: float
    futureBuffer: float
    totalLifetimeSeconds: float
    avgWorkPerDay: float
    debtVelocity: float
    projectedClearanceDate: Optional[str] = None
    progress_pct: float = 0.0
    modal_completion_hour: Optional[int] = None
    received_from_surplus: float = 0
    contributed_to_others: float = 0
    todayTarget: float = 0
    display_unit: Optional[str] = None
    mark_off_unit: str
    is_stacked: bool = False

class DashboardAgenda(BaseModel):
    """Defines the structure of the dashboard agenda response."""
    tier1: List[AgendaItem]
    tier2: List[AgendaItem]
    completed: List[AgendaItem]
    daily_quota_remaining_seconds: int

class HistoricalHabitState(BaseModel):
    habit_id: uuid.UUID
    name: str
    target: float
    physically_logged: float
    received_from_surplus: float
    total_allocated: float
    is_full: bool
    unit: str
    unit_hierarchy: dict

class TemporalSnapshot(BaseModel):
    date: str
    habits: List[HistoricalHabitState]
