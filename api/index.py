"""Vercel entry point: the FastAPI backend as one serverless function. Vercel serves the built frontend itself.

shortcut: serverless functions cannot hold WebSockets, so live SOS/cafe updates and the 6-hourly event sync
do not run here, and uploaded photos (in /tmp) vanish; move to Render/Railway (see DEPLOY.md) for those.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("UPLOAD_DIR", "/tmp/uploads")  # /tmp is the only writable folder on Vercel
os.environ["FRONTEND_DIST"] = "/nonexistent"  # Vercel serves frontend/dist directly
if os.environ.get("DATABASE_URL_UNPOOLED"):  # Neon's pooled URL breaks asyncpg's prepared statements
    os.environ["DATABASE_URL"] = os.environ["DATABASE_URL_UNPOOLED"]

from app.main import app  # noqa: E402,F401
