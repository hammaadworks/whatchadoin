import uuid
from typing import List, Optional
from datetime import date
from fastapi import HTTPException
from sqlmodel import Session, select
from app.models.habit import Habit
from app.models.user import User
from app.models.ledger import TargetPhase, HabitLog
from app.schemas.habit import HabitCreate, HabitUpdate, HabitStateRead
from app.core.ledger_engine import LedgerEngine
from app.core.unit_converter import UnitConverter
from app.core.time_utils import get_current_logical_date
from app.core.logger import get_logger

logger = get_logger(__name__)

class HabitService:
    @staticmethod
    def get_habit_state(session: Session, habit_id: uuid.UUID) -> HabitStateRead:
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")
            
        user = session.get(User, habit.user_id)
        today = get_current_logical_date(user)
        
        phases = session.exec(select(TargetPhase).where(TargetPhase.habit_id == habit_id)).all()
        logs = session.exec(select(HabitLog).where(HabitLog.habit_id == habit_id)).all()
        
        result = LedgerEngine.calculate_timeline(
            habit.start_date,
            today,
            list(phases),
            list(logs),
            fill_direction=user.fill_direction if user else "start_date",
            is_stacked=habit.is_stacked,
            frequency_type=habit.frequency_type,
            frequency_count=habit.frequency_count
        )
        analytics = LedgerEngine.calculate_analytics(result, today, logs=list(logs), timezone_offset=user.timezone_offset if user else 0)
        
        return HabitStateRead(
            habit_id=habit_id,
            todayDeficit=result.todayDeficit,
            historicalDebt=result.historicalDebt,
            futureBuffer=result.futureBuffer,
            todayTarget=result.timeline[-1].target if result.timeline else 0.0,
            totalLifetimeSeconds=analytics["totalLifetimeSeconds"],
            avgWorkPerDay=analytics["avgWorkPerDay"],
            debtVelocity=analytics["debtVelocity"],
            projectedClearanceDate=analytics["projectedClearanceDate"],
            display_unit=habit.display_unit or habit.mark_off_unit,
            mark_off_unit=habit.mark_off_unit,
            timeline=[d.model_dump() for d in result.timeline]
        )

    @staticmethod
    def create_habit(session: Session, habit_data: HabitCreate) -> Habit:
        logger.info(f"Creating habit: '{habit_data.name}' for user {habit_data.user_id}")
        if habit_data.unit_hierarchy:
            if not UnitConverter.validate_hierarchy(habit_data.unit_hierarchy, set(habit_data.unit_hierarchy.keys())):
                raise HTTPException(status_code=400, detail="Unit hierarchy must eventually resolve to a time base")

        db_habit = Habit.model_validate(habit_data)
        session.add(db_habit)
        session.commit()
        session.refresh(db_habit)
        return db_habit

    @staticmethod
    def update_habit(session: Session, habit_id: uuid.UUID, habit_update: HabitUpdate) -> Habit:
        logger.info(f"Updating habit {habit_id}")
        db_habit = session.get(Habit, habit_id)
        if not db_habit:
            raise HTTPException(status_code=404, detail="Habit not found")
        
        if habit_update.unit_hierarchy is not None:
            if habit_update.unit_hierarchy:
                if not UnitConverter.validate_hierarchy(habit_update.unit_hierarchy, set(habit_update.unit_hierarchy.keys())):
                    raise HTTPException(status_code=400, detail="Unit hierarchy must eventually resolve to a time base")
                
                # Propagation: Re-calculate TargetPhases and logs if hierarchy changed
                if db_habit.unit_hierarchy != habit_update.unit_hierarchy:
                    HabitService._propagate_hierarchy_change(session, db_habit, habit_update.unit_hierarchy)

        if habit_update.start_date is not None:
            HabitService._handle_start_date_change(session, db_habit, habit_update.start_date)

        habit_data = habit_update.model_dump(exclude_unset=True)
        for key, value in habit_data.items():
            setattr(db_habit, key, value)
        
        session.add(db_habit)
        session.commit()
        session.refresh(db_habit)
        return db_habit

    @staticmethod
    def _propagate_hierarchy_change(session: Session, db_habit: Habit, new_hierarchy: dict):
        logger.info(f"Hierarchy change detected for habit {db_habit.id}. Propagating...")
        phases = session.exec(select(TargetPhase).where(TargetPhase.habit_id == db_habit.id)).all()
        for p in phases:
            if p.unit and p.unit != db_habit.base_unit_name:
                try:
                    old_mult = UnitConverter.to_base_units(1, p.unit, db_habit.unit_hierarchy, db_habit.base_unit_name)
                    if old_mult > 0:
                        original_val = p.target_value / old_mult
                        new_mult = UnitConverter.to_base_units(1, p.unit, new_hierarchy, db_habit.base_unit_name)
                        p.target_value = float(original_val * new_mult)
                        session.add(p)
                except ValueError:
                    pass 
        
        logs = session.exec(select(HabitLog).where(HabitLog.habit_id == db_habit.id)).all()
        for l in logs:
            if l.unit and l.unit != db_habit.base_unit_name:
                try:
                    old_mult = UnitConverter.to_base_units(1, l.unit, db_habit.unit_hierarchy, db_habit.base_unit_name)
                    if old_mult > 0:
                        original_val = l.value / old_mult
                        new_mult = UnitConverter.to_base_units(1, l.unit, new_hierarchy, db_habit.base_unit_name)
                        l.value = float(original_val * new_mult)
                        session.add(l)
                except ValueError:
                    pass

    @staticmethod
    def _handle_start_date_change(session: Session, db_habit: Habit, new_start_date: date):
        old_start_date = db_habit.start_date
        logger.info(f"Start date change for habit {db_habit.id}: {old_start_date} -> {new_start_date}")
        
        phases = session.exec(select(TargetPhase).where(TargetPhase.habit_id == db_habit.id)).all()
        if not phases:
            default_phase = TargetPhase(
                habit_id=db_habit.id,
                start_date=new_start_date,
                target_value=0,
                unit=db_habit.base_unit_name
            )
            session.add(default_phase)
        else:
            for p in phases:
                if p.start_date == old_start_date:
                    p.start_date = new_start_date
                    session.add(p)

    @staticmethod
    def delete_habit(session: Session, habit_id: uuid.UUID):
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")
        session.delete(habit)
        session.commit()

    @staticmethod
    def list_habits(session: Session, user_id: Optional[uuid.UUID] = None) -> List[Habit]:
        statement = select(Habit)
        if user_id:
            statement = statement.where(Habit.user_id == user_id)
        return session.exec(statement).all()

    @staticmethod
    def get_habit(session: Session, habit_id: uuid.UUID) -> Habit:
        habit = session.get(Habit, habit_id)
        if not habit:
            raise HTTPException(status_code=404, detail="Habit not found")
        return habit
