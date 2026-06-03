from typing import List, Dict, Optional
from datetime import date, timedelta
from pydantic import BaseModel
from app.models.ledger import TargetPhase, HabitLog
from app.core.logger import get_logger
from app.core.deeplogger import deeplog
from app.core.constants import EPSILON, SECONDS_PER_DAY, DAYS_IN_MONTH_AVG

logger = get_logger(__name__)

class TimelineDay(BaseModel):
    date: str
    target: float
    physically_logged_today: float = 0
    allocated_to_this_day: float = 0
    is_full: bool = False
    received_from_surplus: float = 0
    contributed_to_others: float = 0

class LedgerResult(BaseModel):
    timeline: List[TimelineDay]
    futureBuffer: float
    todayDeficit: float
    historicalDebt: float

class LedgerEngine:
    @staticmethod
    @deeplog
    def calculate_timeline(
        start_date: date,
        today: date,
        phases: List[TargetPhase],
        logs: List[HabitLog],
        fill_direction: str = "start_date",
        is_stacked: bool = True,
        frequency_type: str = "daily",
        frequency_count: int = 1
    ) -> LedgerResult:
        logger.info(f"Calculating timeline: start={start_date}, today={today}, phases={len(phases)}, logs={len(logs)}")
        
        phases = sorted(phases, key=lambda p: p.start_date)
        target_multiplier = LedgerEngine._get_target_multiplier(frequency_type, frequency_count)
        
        timeline: List[TimelineDay] = []
        current_date = start_date
        
        while current_date <= today:
            target = LedgerEngine._get_target_for_date(current_date, phases) * target_multiplier
            timeline.append(TimelineDay(date=current_date.isoformat(), target=target))
            current_date += timedelta(days=1)
            
        logs_by_date: Dict[str, float] = {}
        for log in logs:
            d_str = log.logged_date.isoformat()
            logs_by_date[d_str] = logs_by_date.get(d_str, 0.0) + float(log.value)
            
        future_buffer = 0.0
        oldest_unfilled_idx = 0
        
        for current_idx, day in enumerate(timeline):
            day.physically_logged_today = logs_by_date.get(day.date, 0.0)
            
            available_to_allocate = day.physically_logged_today + future_buffer
            day.received_from_surplus = future_buffer
            future_buffer = 0.0
            
            # Step A: Fill Today
            if available_to_allocate >= day.target - EPSILON:
                day.allocated_to_this_day = day.target
                day.is_full = True
                available_to_allocate -= day.target
            else:
                day.allocated_to_this_day = available_to_allocate
                day.is_full = False
                available_to_allocate = 0.0
                
            # Step B: Fill Past (Waterfall)
            if is_stacked and available_to_allocate > EPSILON:
                available_to_allocate, oldest_unfilled_idx = LedgerEngine._fill_past_deficits(
                    timeline, current_idx, available_to_allocate, fill_direction, oldest_unfilled_idx
                )
            
            # Step C: Fill Future
            if is_stacked and available_to_allocate > EPSILON:
                future_buffer = available_to_allocate
            
            kept_by_today = min(day.physically_logged_today, day.allocated_to_this_day)
            day.contributed_to_others = max(0.0, day.physically_logged_today - kept_by_today)
                
        return LedgerEngine._finalize_result(timeline, future_buffer)

    @staticmethod
    def _get_target_multiplier(frequency_type: str, frequency_count: int) -> float:
        if frequency_type == "weekly":
            return frequency_count / 7.0
        if frequency_type == "monthly":
            return frequency_count / DAYS_IN_MONTH_AVG
        return float(frequency_count)

    @staticmethod
    def _get_target_for_date(d: date, phases: List[TargetPhase]) -> float:
        active_target = 0.0
        for phase in phases:
            if phase.start_date <= d:
                if phase.end_date is None or d <= phase.end_date:
                    active_target = phase.target_value
        return float(active_target)

    @staticmethod
    def _fill_past_deficits(timeline, current_idx, available, direction, oldest_idx):
        indices = range(current_idx - 1, -1, -1) if direction == "today" else range(oldest_idx, current_idx)
        
        for idx in indices:
            if available <= EPSILON:
                break
            past_day = timeline[idx]
            if past_day.is_full:
                if direction == "start_date" and idx == oldest_idx:
                    oldest_idx += 1
                continue
            
            deficit = past_day.target - past_day.allocated_to_this_day
            if deficit > EPSILON:
                amount = min(available, deficit)
                past_day.allocated_to_this_day += amount
                past_day.received_from_surplus += amount
                available -= amount
                if past_day.allocated_to_this_day >= past_day.target - EPSILON:
                    past_day.is_full = True
                    if direction == "start_date" and idx == oldest_idx:
                        oldest_idx += 1
        return available, oldest_idx

    @staticmethod
    def _finalize_result(timeline, buffer):
        if not timeline:
            return LedgerResult(timeline=[], futureBuffer=0.0, todayDeficit=0.0, historicalDebt=0.0)
        
        today_day = timeline[-1]
        today_deficit = max(0.0, today_day.target - today_day.allocated_to_this_day)
        historical_debt = sum(max(0.0, d.target - d.allocated_to_this_day) for d in timeline[:-1] if not d.is_full)
        
        return LedgerResult(
            timeline=timeline,
            futureBuffer=float(buffer),
            todayDeficit=float(today_deficit),
            historicalDebt=float(historical_debt)
        )

    @staticmethod
    @deeplog
    def calculate_analytics(result: LedgerResult, today: date, logs: List[HabitLog] = None, timezone_offset: int = 0) -> dict:
        total_lifetime_seconds = sum(day.physically_logged_today for day in result.timeline)
        total_days = len(result.timeline)
        avg_work_per_day = total_lifetime_seconds / total_days if total_days > 0 else 0
        
        total_required = sum(day.target for day in result.timeline)
        effective_done = sum(day.allocated_to_this_day for day in result.timeline)
        progress_pct = min(100.0, (effective_done / total_required) * 100) if total_required > 0 else 0.0
        
        # 7-day velocity
        past_7_days = result.timeline[-8:-1] if len(result.timeline) > 7 else result.timeline[:-1]
        expected_7d = sum(d.target for d in past_7_days)
        actual_7d = sum(d.physically_logged_today for d in past_7_days)
        velocity = actual_7d / expected_7d if expected_7d > 0 else (1.0 if actual_7d > 0 else 0.0)
        
        avg_surplus_per_day = (actual_7d - expected_7d) / len(past_7_days) if past_7_days else 0
        if avg_surplus_per_day <= EPSILON and total_days > 0:
            avg_surplus_per_day = (total_lifetime_seconds - total_required) / total_days

        projected_clearance = None
        if result.historicalDebt > EPSILON and avg_surplus_per_day > EPSILON:
            days_to_clear = int(result.historicalDebt / avg_surplus_per_day)
            if days_to_clear < 3650:
                projected_clearance = (today + timedelta(days=days_to_clear)).isoformat()
                
        modal_hour = LedgerEngine._calculate_modal_hour(logs, timezone_offset)
            
        return {
            "totalLifetimeSeconds": total_lifetime_seconds,
            "avgWorkPerDay": round(avg_work_per_day, 2),
            "debtVelocity": round(velocity, 2),
            "projectedClearanceDate": projected_clearance,
            "progress_pct": round(progress_pct, 2),
            "modal_completion_hour": modal_hour
        }

    @staticmethod
    def _calculate_modal_hour(logs, offset):
        if not logs:
            return None
        hours = []
        for log in logs:
            if log.created_at:
                local_time = log.created_at + timedelta(minutes=offset)
                hours.append(local_time.hour)
        if not hours:
            return None
        from collections import Counter
        return Counter(hours).most_common(1)[0][0]
