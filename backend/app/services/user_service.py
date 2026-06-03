import uuid
from typing import List, Optional
from fastapi import HTTPException
from sqlmodel import Session, select
from app.models.user import User
from app.schemas.user import UserCreate, UserUpdate
from app.core.logger import get_logger

logger = get_logger(__name__)

class UserService:
    @staticmethod
    def create_user(session: Session, user_data: UserCreate) -> User:
        db_user = User.model_validate(user_data)
        session.add(db_user)
        session.commit()
        session.refresh(db_user)
        return db_user

    @staticmethod
    def update_user(session: Session, user_id: uuid.UUID, user_update: UserUpdate) -> User:
        db_user = session.get(User, user_id)
        if not db_user:
            raise HTTPException(status_code=404, detail="User not found")
        
        user_data = user_update.model_dump(exclude_unset=True)
        for key, value in user_data.items():
            setattr(db_user, key, value)
            
        session.add(db_user)
        session.commit()
        session.refresh(db_user)
        return db_user

    @staticmethod
    def get_user(session: Session, user_id: uuid.UUID) -> User:
        user = session.get(User, user_id)
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        return user

    @staticmethod
    def list_users(session: Session) -> List[User]:
        return session.exec(select(User)).all()
        
    @staticmethod
    def get_user_by_username(session: Session, username: str) -> Optional[User]:
        return session.exec(select(User).where(User.username == username)).first()
