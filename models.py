from sqlalchemy import Column, Integer, Text, Float, DateTime, ForeignKey, Boolean
from datetime import datetime
from database import Base


class ScanHistory(Base):
    __tablename__ = "scan_history"

    id = Column(Integer, primary_key=True, index=True)
    submitted_text = Column(Text, nullable=False)
    overall_similarity = Column(Float, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    ai_probability = Column(Float, nullable=True)
    ai_label = Column(Text, nullable=True)
    source_type = Column(Text, nullable=True)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(Text, unique=True, nullable=False, index=True)
    password_hash = Column(Text, nullable=False)
    full_name = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    is_active = Column(Boolean, default=True, nullable=False)


class CorpusDocument(Base):
    __tablename__ = "corpus_documents"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(Text, nullable=False)
    source_url = Column(Text, nullable=True)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)


class RetentionSetting(Base):
    __tablename__ = "retention_settings"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    days = Column(Integer, nullable=False, default=90)
