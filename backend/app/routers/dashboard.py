import uuid
from typing import Optional

from fastapi import APIRouter

from app.database import SessionDep
from app.schemas.dashboard import DashboardAgenda, TemporalSnapshot
from app.services.dashboard_service import DashboardService

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

@router.get("/agenda", response_model=DashboardAgenda)
def generate_daily_agenda_snapshot(session: SessionDep, user_id: Optional[uuid.UUID] = None):
    """
    Synthesizes a high-fidelity temporal snapshot of the user's habits.
    """
    return DashboardService.generate_agenda(session, user_id)

@router.get("/snapshot", response_model=TemporalSnapshot)
def get_temporal_snapshot(date_str: str, session: SessionDep, user_id: Optional[uuid.UUID] = None):
    """
    Retrieves a snapshot of all habits for a specific historical date.
    """
    return DashboardService.get_snapshot(session, date_str, user_id)
