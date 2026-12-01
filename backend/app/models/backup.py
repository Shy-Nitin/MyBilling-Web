from datetime import datetime
from sqlalchemy import Column, Integer, String, Boolean, DateTime, LargeBinary
from backend.app.core.database import Base

class SystemBackup(Base):
    __tablename__ = "system_backups"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(200), unique=True, index=True, nullable=False)
    size_bytes = Column(Integer, nullable=False, default=0)
    is_auto_snapshot = Column(Boolean, nullable=False, default=False)
    created_by = Column(String(255), nullable=True)
    data = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
