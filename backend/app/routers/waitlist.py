from typing import List
import uuid
from fastapi import APIRouter, Query, Depends

from app.database import SessionDep
from app.schemas.saas import WaitlistCreate, WaitlistRead
from app.services.saas_service import SaasService
from app.core.auth import verify_admin_token

router = APIRouter(prefix="/waitlist", tags=["Waitlist"])

@router.post("/signup", response_model=WaitlistRead)
def signup(entry: WaitlistCreate, session: SessionDep):
    """Add a new lead to the waitlist."""
    return SaasService.signup_waitlist(session, entry)

@router.get("/count")
def get_waitlist_count(session: SessionDep):
    """Return total number of signups for social proof."""
    return {"count": SaasService.get_waitlist_count(session)}

@router.get("/", response_model=List[WaitlistRead])
def get_all_leads(
    session: SessionDep,
    offset: int = 0,
    limit: int = Query(default=100, lte=100),
    admin_token: str = Depends(verify_admin_token)
):
    """Admin endpoint to list all leads."""
    return SaasService.list_waitlist(session, offset, limit)

@router.delete("/{lead_id}")
def delete_lead(
    lead_id: uuid.UUID, 
    session: SessionDep,
    admin_token: str = Depends(verify_admin_token)
):
    """Admin endpoint to delete a lead from the waitlist."""
    SaasService.delete_waitlist_entry(session, lead_id)
    return {"ok": True}
