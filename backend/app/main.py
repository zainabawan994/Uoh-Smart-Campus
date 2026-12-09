"""FastAPI entry point. Run with:  uvicorn app.main:app --reload  (from the backend folder)."""
import logging
import os
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal, close_db, get_db, init_db
from app.routers import auth, cafe, emergency, events, posts, timetable, users
from app.scraper import sync_events
from app.security import RedactTokenFilter, ensure_first_admin, security_headers_middleware, staff_on_seed_passwords
from app.ws_manager import emergency_manager

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("uoh")
for _name in ("uvicorn.access", "uvicorn.error"):
    logging.getLogger(_name).addFilter(RedactTokenFilter())

scheduler = AsyncIOScheduler(timezone="UTC")


async def scheduled_event_sync() -> None:
    try:
        async with AsyncSessionLocal() as db:
            await sync_events(db)
    except Exception:
        log.exception("Scheduled event sync failed")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.SECRET_KEY in ("change-me", "change-me-to-a-long-random-string"):
        if settings.ENVIRONMENT == "production":  # anyone could forge login tokens with the public default
            raise RuntimeError("SECRET_KEY is the public default. Set a long random SECRET_KEY.")
        log.warning("SECRET_KEY is the default value. Set a random SECRET_KEY in .env before deploying.")
    Path(settings.resolved_upload_dir).mkdir(parents=True, exist_ok=True)
    await init_db()
    async with AsyncSessionLocal() as db:
        created = await ensure_first_admin(db)
        weak = await staff_on_seed_passwords(db)
    if created:
        log.info("Created the first admin account %s from ADMIN_PASSWORD.", created)
    if weak:
        message = f"Staff accounts still use the public seed passwords: {', '.join(weak)}. Change them (Change password in the app)."
        if settings.ENVIRONMENT == "production":
            raise RuntimeError(message)
        log.warning(message)

    on_vercel = bool(os.environ.get("VERCEL"))
    if not on_vercel:
        scheduler.add_job(
            scheduled_event_sync,
            "interval",
            hours=settings.SCRAPE_INTERVAL_HOURS,
            next_run_time=datetime.now(timezone.utc) + timedelta(seconds=15),  # first sync shortly after boot
            id="uoh_event_sync",
            max_instances=1,
            coalesce=True,
            replace_existing=True,
        )
        scheduler.start()
        log.info("Started. Event scraper runs every %d hours.", settings.SCRAPE_INTERVAL_HOURS)
    yield
    if not on_vercel and scheduler.running:
        scheduler.shutdown(wait=False)
    await close_db()


app = FastAPI(
    title="UoH Smart Campus & Emergency Portal",
    description="University of Haripur, KP, Pakistan: SOS alerts, social feed, timetable, cafeteria and events.",
    version="1.0.0",
    lifespan=lifespan,
    # The API map helps attackers more than users once deployed.
    docs_url=None if settings.ENVIRONMENT == "production" else "/docs",
    redoc_url=None if settings.ENVIRONMENT == "production" else "/redoc",
    openapi_url=None if settings.ENVIRONMENT == "production" else "/openapi.json",
)

app.middleware("http")(security_headers_middleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

Path(settings.resolved_upload_dir).mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.resolved_upload_dir), name="uploads")

for module in (auth, users, emergency, posts, timetable, cafe, events):
    app.include_router(module.router)
for module in (emergency, cafe):
    app.include_router(module.ws_router)


@app.get("/api/health", tags=["health"])
async def health():
    return {
        "status": "ok",
        "emergency_dashboards_connected": emergency_manager.count,
    }


@app.api_route("/api/cron/events-sync", methods=["GET", "POST"], tags=["events"])
async def cron_events_sync(request: Request, db: AsyncSession = Depends(get_db)):
    """Scheduled event sync endpoint invoked by Vercel Schedules with CRON_SECRET."""
    cron_secret = settings.CRON_SECRET or os.environ.get("CRON_SECRET", "")
    auth_header = request.headers.get("authorization", "")
    if not cron_secret or not secrets.compare_digest(auth_header, f"Bearer {cron_secret}"):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Unauthorized")
    return await sync_events(db)


DIST = Path(settings.FRONTEND_DIST).resolve()
if (DIST / "index.html").is_file():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def frontend(full_path: str):
        """Serve the React app; unknown paths get index.html so client-side routes like /cafe work."""
        if full_path.startswith(("api/", "ws/", "uploads/")):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
        file = (DIST / full_path).resolve()
        if full_path and file.is_file() and DIST in file.parents:
            return FileResponse(file)
        # Always revalidate the page, so a new deploy's scripts load instead of a cached old app.
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
