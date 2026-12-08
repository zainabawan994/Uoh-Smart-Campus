"""Vercel entry point: the FastAPI backend as one serverless function. Vercel serves the built frontend itself.

shortcut: serverless functions cannot hold WebSockets, so live SOS/cafe updates and the 6-hourly event sync
do not run here, and uploaded photos (in /tmp) vanish; move to Render/Railway (see DEPLOY.md) for those.
"""
import os
import sys
from urllib.parse import parse_qsl, urlencode

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("UPLOAD_DIR", "/tmp/uploads")  # /tmp is the only writable folder on Vercel
os.environ["FRONTEND_DIST"] = "/nonexistent"  # Vercel serves frontend/dist directly
if os.environ.get("DATABASE_URL_UNPOOLED"):  # Neon's pooled URL breaks asyncpg's prepared statements
    os.environ["DATABASE_URL"] = os.environ["DATABASE_URL_UNPOOLED"]

from app.main import app as backend  # noqa: E402


async def app(scope, receive, send):
    """vercel.json rewrites /api/* to this function as ?__p=<original path>; give FastAPI the original path back."""
    if scope["type"] == "http":
        query = parse_qsl(scope.get("query_string", b"").decode(), keep_blank_values=True)
        original = next((v for k, v in query if k == "__p"), None)
        if original:
            rest = urlencode([(k, v) for k, v in query if k != "__p"])
            scope = {**scope, "path": original, "raw_path": original.encode(), "query_string": rest.encode()}
    await backend(scope, receive, send)
