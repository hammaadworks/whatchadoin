import uuid
from typing import List, Optional
from datetime import datetime, timezone, date
from sqlmodel import Session, select
from app.models.habit import Habit
from app.models.user import User
from app.models.ledger import TargetPhase, HabitLog
from app.schemas.dashboard import DashboardAgenda, AgendaItem, TemporalSnapshot, HistoricalHabitState
from app.core.ledger_engine import LedgerEngine
from app.core.time_utils import get_current_logical_date
from app.core.logger import get_logger
from app.core.constants import SECONDS_PER_DAY

logger = get_logger(__name__)

class DashboardService:
    @staticmethod
    def generate_agenda(session: Session, user_id: Optional[uuid.UUID] = None) -> DashboardAgenda:
        logger.info(f"Generating agenda for user {user_id}")
        user = session.get(User, user_id) if user_id else None
        today = get_current_logical_date(user) if user else datetime.now(timezone.utc).date()
        
        statement = select(Habit)
        if user_id:
            statement = statement.where(Habit.user_id == user_id)
        habits = session.exec(statement).all()
        habit_ids = [h.id for h in habits]
        
        phases_by_habit = {h_id: [] for h_id in habit_ids}
        logs_by_habit = {h_id: [] for h_id in habit_ids}
        
        if habit_ids:
            all_phases = session.exec(select(TargetPhase).where(TargetPhase.habit_id.in_(habit_ids))).all()
            for p in all_phases:
                phases_by_habit[p.habit_id].append(p)
                
            all_logs = session.exec(select(HabitLog).where(HabitLog.habit_id.in_(habit_ids))).all()
            for l in all_logs:
                logs_by_habit[l.habit_id].append(l)

        tier1_items = []
        tier2_items = []
        completed_items = []
        total_habit_time_seconds = 0
        
        for habit in habits:
            phases = phases_by_habit[habit.id]
            logs = logs_by_habit[habit.id]
            
            result = LedgerEngine.calculate_timeline(
                habit.start_date,
                today,
                phases,
                logs,
                fill_direction=user.fill_direction if user else "start_date",
                is_stacked=habit.is_stacked,
                frequency_type=habit.frequency_type,
                frequency_count=habit.frequency_count
            )
            analytics = LedgerEngine.calculate_analytics(result, today, logs, user.timezone_offset if user else 0)
            
            # Calculate daily target for non-stacked habits for quota
            active_phase = next((p for p in phases if p.start_date <= today and (p.end_date is None or p.end_date >= today)), None)
            if active_phase and not habit.is_stacked:
                total_habit_time_seconds += active_phase.target_value

            item = AgendaItem(
                habit_id=habit.id,
                name=habit.name,
                priority=habit.priority,
                start_date=habit.start_date,
                base_unit_name=habit.base_unit_name,
                unit_hierarchy=habit.unit_hierarchy,
                todayDeficit=result.todayDeficit,
                historicalDebt=result.historicalDebt,
                futureBuffer=result.futureBuffer,
                totalLifetimeSeconds=analytics["totalLifetimeSeconds"],
                avgWorkPerDay=analytics["avgWorkPerDay"],
                debtVelocity=analytics["debtVelocity"],
                projectedClearanceDate=analytics["projectedClearanceDate"],
                progress_pct=analytics.get("progress_pct", 0.0),
                modal_completion_hour=analytics.get("modal_completion_hour"),
                received_from_surplus=result.timeline[-1].received_from_surplus if result.timeline else 0,
                contributed_to_others=result.timeline[-1].contributed_to_others if result.timeline else 0,
                todayTarget=result.timeline[-1].target if result.timeline else 0,
                display_unit=habit.display_unit or habit.mark_off_unit,
                mark_off_unit=habit.mark_off_unit,
                is_stacked=habit.is_stacked
            )
            
            if item.todayDeficit > 0:
                tier1_items.append(item)
            elif item.historicalDebt > 0:
                tier2_items.append(item)
            else:
                completed_items.append(item)
                
        tier1_items.sort(key=lambda x: (x.priority, -x.todayDeficit))
        tier2_items.sort(key=lambda x: -x.historicalDebt)
        
        daily_quota_remaining_seconds = SECONDS_PER_DAY - total_habit_time_seconds
        if user and user.daily_buffers:
            buffer_seconds = sum(user.daily_buffers.values())
            daily_quota_remaining_seconds -= buffer_seconds

        return DashboardAgenda(
            tier1=tier1_items,
            tier2=tier2_items,
            completed=completed_items,
            daily_quota_remaining_seconds=int(daily_quota_remaining_seconds)
        )

    @staticmethod
    def get_snapshot(session: Session, date_str: str, user_id: Optional[uuid.UUID] = None) -> TemporalSnapshot:
        target_date = date.fromisoformat(date_str)
        statement = select(Habit)
        if user_id:
            statement = statement.where(Habit.user_id == user_id)
        
        habits = session.exec(statement).all()
        user = session.get(User, user_id) if user_id else None
        today = get_current_logical_date(user) if user else datetime.now(timezone.utc).date()
        
        snapshot_habits = []
        for habit in habits:
            phases = session.exec(select(TargetPhase).where(TargetPhase.habit_id == habit.id)).all()
            logs = session.exec(select(HabitLog).where(HabitLog.habit_id == habit.id)).all()
            
            calc_until = max(today, target_date)
            result = LedgerEngine.calculate_timeline(
                habit.start_date, 
                calc_until, 
                list(phases), 
                list(logs),
                is_stacked=habit.is_stacked,
                frequency_type=habit.frequency_type,
                frequency_count=habit.frequency_count
            )
            
            day_data = next((d for d in result.timeline if d.date == date_str), None)
            if day_data:
                snapshot_habits.append(HistoricalHabitState(
                    habit_id=habit.id,
                    name=habit.name,
                    target=day_data.target,
                    physically_logged=day_data.physically_logged_today,
                    received_from_surplus=day_data.received_from_surplus,
                    total_allocated=day_data.allocated_to_this_day,
                    is_full=day_data.is_full,
                    unit=habit.display_unit or habit.mark_off_unit,
                    unit_hierarchy=habit.unit_hierarchy
                ))
                
        return TemporalSnapshot(date=date_str, habits=snapshot_habits)
