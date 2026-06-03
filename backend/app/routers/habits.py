import uuid
from typing import List, Optional

from fastapi import APIRouter, HTTPException

from app.database import SessionDep
from app.schemas.habit import HabitCreate, HabitRead, HabitUpdate, HabitStateRead
from app.schemas.ledger import TargetPhaseCreate, TargetPhaseRead, HabitLogRead, HabitLogRequest
from app.services.habit_service import HabitService
from app.services.ledger_service import LedgerService
from app.core.logger import get_logger

logger = get_logger(__name__)

router = APIRouter(prefix="/habits", tags=["habits"])

# --- Habit Metrics Endpoint ---

@router.get("/{habit_id}/state", response_model=HabitStateRead)
def get_habit_performance_metrics(habit_id: uuid.UUID, session: SessionDep):
    """Calculates deep-performance metrics for a specific protocol."""
    return HabitService.get_habit_state(session, habit_id)

# --- Habit CRUD Endpoints ---

@router.post("/", response_model=HabitRead)
def create_habit(habit: HabitCreate, session: SessionDep):
    """Creates a new habit."""
    return HabitService.create_habit(session, habit)

@router.patch("/{habit_id}", response_model=HabitRead)
def update_habit(habit_id: uuid.UUID, habit_update: HabitUpdate, session: SessionDep):
    """Updates an existing habit partially."""
    return HabitService.update_habit(session, habit_id, habit_update)

@router.delete("/{habit_id}", status_code=204)
def delete_habit(habit_id: uuid.UUID, session: SessionDep):
    """Deletes a habit."""
    HabitService.delete_habit(session, habit_id)
    return None

@router.get("/", response_model=List[HabitRead])
def read_habits(session: SessionDep, user_id: Optional[uuid.UUID] = None):
    """Retrieves a list of habits, optionally filtered by user ID."""
    return HabitService.list_habits(session, user_id)

@router.get("/{habit_id}", response_model=HabitRead)
def read_habit(habit_id: uuid.UUID, session: SessionDep):
    """Retrieves a single habit by its ID."""
    return HabitService.get_habit(session, habit_id)

# --- Target Phase CRUD Endpoints ---

@router.post("/{habit_id}/phases/", response_model=TargetPhaseRead)
def create_target_phase(habit_id: uuid.UUID, phase: TargetPhaseCreate, session: SessionDep):
    """Creates a new target phase for a habit."""
    return LedgerService.create_target_phase(session, habit_id, phase)

@router.put("/{habit_id}/phases/{phase_id}", response_model=TargetPhaseRead)
def update_target_phase(habit_id: uuid.UUID, phase_id: uuid.UUID, phase_update: TargetPhaseCreate, session: SessionDep):
    """Updates an existing target phase."""
    return LedgerService.update_target_phase(session, habit_id, phase_id, phase_update)

@router.delete("/{habit_id}/phases/{phase_id}", status_code=204)
def delete_target_phase(habit_id: uuid.UUID, phase_id: uuid.UUID, session: SessionDep):
    """Deletes a target phase."""
    LedgerService.delete_target_phase(session, habit_id, phase_id)
    return None

@router.get("/{habit_id}/phases/", response_model=List[TargetPhaseRead])
def read_target_phases(habit_id: uuid.UUID, session: SessionDep):
    """Retrieves all target phases for a specific habit."""
    return LedgerService.list_target_phases(session, habit_id)

# --- Habit Log CRUD Endpoints ---

@router.get("/{habit_id}/logs/today", response_model=List[HabitLogRead])
def read_today_logs(habit_id: uuid.UUID, session: SessionDep):
    """Retrieves all logs for a specific habit that were created today."""
    return LedgerService.get_today_logs(session, habit_id)

@router.post("/{habit_id}/logs/", response_model=HabitLogRead)
def create_habit_log(habit_id: uuid.UUID, log_req: HabitLogRequest, session: SessionDep):
    """Creates a new log for a habit for the current day."""
    return LedgerService.create_habit_log(session, habit_id, log_req)

@router.delete("/{habit_id}/logs/{log_id}", status_code=204)
def delete_habit_log(habit_id: uuid.UUID, log_id: uuid.UUID, session: SessionDep):
    """Deletes a habit log."""
    LedgerService.delete_habit_log(session, habit_id, log_id)
    return None
