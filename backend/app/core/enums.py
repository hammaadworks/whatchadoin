from enum import Enum

class FillDirection(str, Enum):
    START_DATE = "start_date"
    TODAY = "today"

class FrequencyType(str, Enum):
    DAILY = "daily"
    WEEKLY = "weekly"
    MONTHLY = "monthly"
