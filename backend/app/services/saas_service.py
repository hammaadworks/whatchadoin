import uuid
from typing import List, Optional
from sqlmodel import Session, select
from app.models.saas import WaitlistEntry, Testimonial, Feedback
from app.models.user import User
from app.schemas.saas import WaitlistCreate, TestimonialCreate, FeedbackCreate, FeedbackRead
from app.core.logger import get_logger

logger = get_logger(__name__)

class SaasService:
    # Waitlist
    @staticmethod
    def signup_waitlist(session: Session, entry_data: WaitlistCreate) -> WaitlistEntry:
        statement = select(WaitlistEntry).where(WaitlistEntry.email == entry_data.email)
        existing = session.exec(statement).first()
        if existing:
            return existing
        
        db_entry = WaitlistEntry.model_validate(entry_data)
        session.add(db_entry)
        session.commit()
        session.refresh(db_entry)
        return db_entry

    @staticmethod
    def get_waitlist_count(session: Session) -> int:
        statement = select(WaitlistEntry)
        return len(session.exec(statement).all())

    @staticmethod
    def list_waitlist(session: Session, offset: int = 0, limit: int = 100) -> List[WaitlistEntry]:
        statement = select(WaitlistEntry).offset(offset).limit(limit)
        return session.exec(statement).all()

    @staticmethod
    def delete_waitlist_entry(session: Session, entry_id: uuid.UUID):
        db_entry = session.get(WaitlistEntry, entry_id)
        if db_entry:
            session.delete(db_entry)
            session.commit()

    # Testimonials
    @staticmethod
    def create_testimonial(session: Session, testimonial_data: TestimonialCreate) -> Testimonial:
        db_testimonial = Testimonial.model_validate(testimonial_data)
        session.add(db_testimonial)
        session.commit()
        session.refresh(db_testimonial)
        return db_testimonial

    @staticmethod
    def list_testimonials(session: Session, published_only: bool = True) -> List[Testimonial]:
        statement = select(Testimonial)
        if published_only:
            statement = statement.where(Testimonial.is_published == True)
        return session.exec(statement).all()

    # Feedback
    @staticmethod
    def create_feedback(session: Session, feedback_data: FeedbackCreate) -> Feedback:
        db_feedback = Feedback.model_validate(feedback_data)
        session.add(db_feedback)
        session.commit()
        session.refresh(db_feedback)
        return db_feedback

    @staticmethod
    def list_feedback(session: Session) -> List[FeedbackRead]:
        statement = select(Feedback)
        feedbacks = session.exec(statement).all()
        
        results = []
        for f in feedbacks:
            user = session.get(User, f.user_id)
            results.append(FeedbackRead(
                id=f.id,
                user_id=f.user_id,
                user_username=user.username if user else "Unknown",
                content=f.content,
                created_at=f.created_at
            ))
        return results
