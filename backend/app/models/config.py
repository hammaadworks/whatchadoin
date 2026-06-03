from datetime import datetime, timezone
from sqlmodel import Field, SQLModel

class SystemConfig(SQLModel, table=True):
    """System-wide configuration settings (e.g., admin credentials)."""
    key: str = Field(primary_key=True)
    value: str
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
