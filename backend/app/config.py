from functools import lru_cache
import os

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/uoh_campus"
    SECRET_KEY: str = "change-me"
    ALGORITHM: str = "HS256"
    # Session cookie (httpOnly, so page scripts can never read the login token).
    COOKIE_NAME: str = "uoh_session"
    COOKIE_SECURE: bool = False      # set true when the site is served over HTTPS
    COOKIE_SAMESITE: str = "lax"     # use "none" (with COOKIE_SECURE=true) only if frontend and API are on different sites
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    UOH_BASE_URL: str = "https://www.uoh.edu.pk"
    SCRAPE_INTERVAL_HOURS: int = 6
    # Comma-separated public pages (Facebook, Instagram, LinkedIn, society sites) scanned for events.
    EVENT_SOURCES: str = ""

    # Gemini reads photographed menus (cafe manager) and uploaded timetables (students).
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash"

    UPLOAD_DIR: str = "uploads"
    MAX_UPLOAD_MB: int = 5
    BLOB_READ_WRITE_TOKEN: str = ""
    CRON_SECRET: str = ""

    DB_ECHO: bool = False

    # "production" refuses to start while staff accounts still use the published seed passwords.
    ENVIRONMENT: str = "development"

    # First admin for a fresh (empty) database. Used only when no admin account exists yet.
    ADMIN_PASSWORD: str = ""
    ADMIN_REG_NO: str = "A00-0001"
    ADMIN_EMAIL: str = "admin@uoh.edu.pk"
    ADMIN_NAME: str = "Campus Administrator"

    # Built frontend (frontend/dist). When present, the backend serves the whole site from one domain.
    FRONTEND_DIST: str = "../frontend/dist"

    @model_validator(mode="before")
    @classmethod
    def fallback_postgres_url(cls, data: object) -> object:
        """Accept Vercel/Supabase POSTGRES_URL when DATABASE_URL is not set explicitly."""
        if isinstance(data, dict) and not data.get("DATABASE_URL") and not os.environ.get("DATABASE_URL"):
            pg_url = os.environ.get("POSTGRES_URL") or os.environ.get("POSTGRES_URL_NON_POOLING")
            if pg_url:
                data = {**data, "DATABASE_URL": pg_url}
        return data

    @field_validator("DATABASE_URL")
    @classmethod
    def use_asyncpg(cls, v: str) -> str:
        """Cloud hosts give postgres:// or postgresql:// URLs; SQLAlchemy async needs the asyncpg driver."""
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                v = "postgresql+asyncpg://" + v[len(prefix):]
        # Neon/Supabase add libpq or pooler options (sslmode, channel_binding, supa, pgbouncer) that asyncpg rejects.
        base, _, query = v.partition("?")
        ignored = ("channel_binding=", "supa=", "pgbouncer=")
        params = [q.replace("sslmode=", "ssl=", 1) for q in query.split("&") if q and not q.startswith(ignored)]
        return base + ("?" + "&".join(params) if params else "")

    @property
    def resolved_upload_dir(self) -> str:
        """Use /tmp/uploads on Vercel's read-only filesystem when no custom UPLOAD_DIR is set."""
        if self.UPLOAD_DIR == "uploads" and os.environ.get("VERCEL"):
            return "/tmp/uploads"
        return self.UPLOAD_DIR

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
