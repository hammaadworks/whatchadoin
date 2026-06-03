from typing import List
from fastapi import APIRouter, Depends

from app.database import SessionDep
from app.schemas.saas import FeedbackCreate, FeedbackRead
from app.services.saas_service import SaasService
from app.core.auth import verify_admin_token

router = APIRouter(prefix="/feedback", tags=["feedback"])

@router.post("/", response_model=FeedbackRead)
def submit_feedback(feedback: FeedbackCreate, session: SessionDep):
    """Allows a user to submit feedback."""
    db_feedback = SaasService.create_feedback(session, feedback)
    # We need to return FeedbackRead, so we fetch it again via service to get username
    feedbacks = SaasService.list_feedback(session)
    return next(f for f in feedbacks if f.id == db_feedback.id)

@router.get("/", response_model=List[FeedbackRead])
def get_all_feedback(
    session: SessionDep,
    admin_token: str = Depends(verify_admin_token)
):
    """Admin endpoint to retrieve all feedback with user details."""
    return SaasService.list_feedback(session)
