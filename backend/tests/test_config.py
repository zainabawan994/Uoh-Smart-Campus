"""Run: venv/Scripts/python.exe -m tests.test_config"""
from app.config import Settings

neon = Settings(DATABASE_URL="postgresql://u:p@ep-x.neon.tech/db?sslmode=require&channel_binding=require").DATABASE_URL
assert neon == "postgresql+asyncpg://u:p@ep-x.neon.tech/db?ssl=require", neon
assert Settings(DATABASE_URL="postgres://u:p@h:5432/d").DATABASE_URL == "postgresql+asyncpg://u:p@h:5432/d"
print("database URL handling: ok")
