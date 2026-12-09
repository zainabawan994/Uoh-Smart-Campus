import os
from typing import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings

_on_vercel = bool(os.environ.get("VERCEL"))
_connect_args = (
    {"statement_cache_size": 0}
    if (":6543" in settings.DATABASE_URL or "pooler." in settings.DATABASE_URL)
    else {}
)
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DB_ECHO,
    pool_pre_ping=True,
    pool_size=5 if _on_vercel else 10,
    max_overflow=5 if _on_vercel else 20,
    connect_args=_connect_args,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    """Declarative base for all ORM models."""


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding a session; commits on success, rolls back on error."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def init_db() -> None:
    """Create all tables automatically (idempotent). Call from the app lifespan."""
    from app import models  # noqa: F401  (registers models on Base.metadata)

    async with engine.begin() as conn:
        # Serialize DDL across concurrent serverless cold starts so CREATE TYPE never races.
        await conn.execute(text("SELECT pg_advisory_xact_lock(74829103)"))
        await conn.run_sync(Base.metadata.create_all)
        # create_all does not add columns to existing tables. Keep this idempotent
        # compatibility migration until a full Alembic migration chain is introduced.
        await conn.execute(
            text("ALTER TABLE cafe_menu ADD COLUMN IF NOT EXISTS image_url VARCHAR(500)")
        )
        await conn.execute(
            text("ALTER TABLE scraped_events ADD COLUMN IF NOT EXISTS image_url VARCHAR(1000)")
        )
        await conn.execute(text("ALTER TABLE scraped_events ADD COLUMN IF NOT EXISTS society VARCHAR(100)"))
        await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS society VARCHAR(100)"))
        await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(20)"))
        await conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS sos_blocked BOOLEAN NOT NULL DEFAULT false"))
        await conn.execute(text("ALTER TABLE emergency_alerts ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(20)"))
        await conn.execute(text("ALTER TABLE emergency_alerts ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ"))
        await conn.execute(text("ALTER TABLE emergency_alerts ADD COLUMN IF NOT EXISTS accuracy_m INTEGER"))
        await conn.execute(text("ALTER TABLE emergency_alerts ADD COLUMN IF NOT EXISTS false_alarm BOOLEAN NOT NULL DEFAULT false"))
        await conn.execute(text("ALTER TABLE emergency_alerts ADD COLUMN IF NOT EXISTS closed_by VARCHAR(160)"))
        await conn.execute(text("ALTER TABLE emergency_alerts ADD COLUMN IF NOT EXISTS closed_by_reporter BOOLEAN NOT NULL DEFAULT false"))


async def close_db() -> None:
    await engine.dispose()
