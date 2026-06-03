import uuid
from typing import List
from fastapi import HTTPException
from sqlmodel import Session, select
from app.models.habit import Habit
from app.models.user import User
from app.models.ledger import TargetPhase, HabitLog
from app.schemas.ledger import TargetPhaseCreate, HabitLogRequest
from app.core.unit_converter import UnitConverter
from app.core.time_utils import get_current_logical_date
from app.core.logger import get_logger

logger = get_logger(__name__)

class LedgerService:
    @staticmethod
    def create_target_phase(session: Session, habit_id: uuid.UUID, phase_data: TargetPhaseCreate) -> TargetPhase:
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")

        target_in_seconds = phase_data.target_value
        if phase_data.unit:
            try:
                target_in_seconds = UnitConverter.to_base_units(
                    phase_data.target_value, phase_data.unit, habit.unit_hierarchy, habit.base_unit_name
                )
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))

        db_phase = TargetPhase(
            habit_id=habit_id,
            start_date=phase_data.start_date,
            end_date=phase_data.end_date,
            target_value=int(target_in_seconds),
            unit=phase_data.unit or habit.base_unit_name
        )
        session.add(db_phase)
        session.commit()
        session.refresh(db_phase)
        return db_phase

    @staticmethod
    def update_target_phase(session: Session, habit_id: uuid.UUID, phase_id: uuid.UUID, phase_update: TargetPhaseCreate) -> TargetPhase:
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")
        
        db_phase = session.get(TargetPhase, phase_id)
        if not db_phase or db_phase.habit_id != habit_id:
            raise HTTPException(status_code=404, detail="Phase not found")

        target_in_seconds = phase_update.target_value
        if phase_update.unit:
            try:
                target_in_seconds = UnitConverter.to_base_units(
                    phase_update.target_value, phase_update.unit, habit.unit_hierarchy, habit.base_unit_name
                )
            except ValueError as e:
                raise HTTPException(status_code=400, detail=str(e))

        db_phase.start_date = phase_update.start_date
        db_phase.end_date = phase_update.end_date
        db_phase.target_value = int(target_in_seconds)
        db_phase.unit = phase_update.unit or habit.base_unit_name
        
        session.add(db_phase)
        session.commit()
        session.refresh(db_phase)
        return db_phase

    @staticmethod
    def delete_target_phase(session: Session, habit_id: uuid.UUID, phase_id: uuid.UUID):
        db_phase = session.get(TargetPhase, phase_id)
        if not db_phase or db_phase.habit_id != habit_id:
            raise HTTPException(status_code=404, detail="Phase not found")
        
        session.delete(db_phase)
        session.commit()

    @staticmethod
    def list_target_phases(session: Session, habit_id: uuid.UUID) -> List[TargetPhase]:
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")
        
        return session.exec(select(TargetPhase).where(TargetPhase.habit_id == habit_id)).all()

    @staticmethod
    def get_today_logs(session: Session, habit_id: uuid.UUID) -> List[HabitLog]:
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")
        user = session.get(User, habit.user_id)
        today = get_current_logical_date(user)

        return session.exec(
            select(HabitLog)
            .where(HabitLog.habit_id == habit_id)
            .where(HabitLog.logged_date == today)
        ).all()

    @staticmethod
    def create_habit_log(session: Session, habit_id: uuid.UUID, log_req: HabitLogRequest) -> HabitLog:
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")
            
        user = session.get(User, habit.user_id)
        today = get_current_logical_date(user)
        if log_req.logged_date != today:
            raise HTTPException(status_code=400, detail=f"Can only log for today ({today})")
            
        valid_units = UnitConverter.get_valid_units(habit.unit_hierarchy)

        if log_req.unit not in valid_units:
            raise HTTPException(
                status_code=400, 
                detail=f"Invalid unit '{log_req.unit}'. Must be one of the defined units for this habit."
            )

        try:
            base_value = UnitConverter.to_base_units(
                log_req.value, log_req.unit, habit.unit_hierarchy, habit.base_unit_name
            )
            if base_value > 86400:
                 raise HTTPException(status_code=400, detail="Cannot log more than 24 hours for a single entry.")
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
            
        db_log = HabitLog(
            habit_id=habit_id,
            logged_date=log_req.logged_date,
            value=float(base_value),
            unit=log_req.unit
        )
        session.add(db_log)
        session.commit()
        session.refresh(db_log)
        return db_log

    @staticmethod
    def delete_habit_log(session: Session, habit_id: uuid.UUID, log_id: uuid.UUID):
        log = session.get(HabitLog, log_id)
        if not log:
            raise HTTPException(status_code=404, detail="Log not found")
            
        if log.habit_id != habit_id:
            raise HTTPException(status_code=400, detail="Log does not belong to this habit")
        
        habit = session.get(Habit, habit_id)
        user = session.get(User, habit.user_id)
        today = get_current_logical_date(user)
        
        if log.logged_date != today:
            raise HTTPException(status_code=400, detail=f"Can only delete logs for today ({today})")
            
        session.delete(log)
        session.commit()
