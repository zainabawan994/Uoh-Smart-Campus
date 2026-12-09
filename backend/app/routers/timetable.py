"""Class timetables (student views, admin form entry, CSV bulk upload) and students' own uploaded timetables."""
import csv
import io
import time as clock
from collections import defaultdict, deque
from typing import Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import delete, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user, require_roles
from app.database import get_db
from app.config import settings
from app.menu_ocr import MenuExtractionError
from app.models import PersonalTimetable, Timetable, User, UserRole
from app.schemas import (
    DAYS, CSVUploadResult, MessageResponse, MySchedule, PersonalRow, PersonalRowOut, TimetableCreate, TimetableOut,
    TimetableRead, TimetableUpdate,
)
from app.timetable_reader import read_timetable

router = APIRouter(prefix="/api/timetable", tags=["timetable"])
admin_only = require_roles(UserRole.admin)

CSV_COLUMNS = [
    "department", "semester", "section", "day_of_week",
    "subject_name", "teacher_name", "room_no", "start_time", "end_time",
]
MAX_CSV_BYTES = 1024 * 1024
MAX_PERSONAL_ROWS = 150
READS_PER_HOUR = 10
# shortcut: per-process memory (the app runs one worker); move to the database if it ever runs several
_reads: dict = defaultdict(deque)


def _normalize_day(day: Optional[str]) -> Optional[str]:
    if not day:
        return None
    day = day.strip().capitalize()
    if day not in DAYS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"day must be one of {', '.join(DAYS)}")
    return day


@router.get("", response_model=list[TimetableOut])
async def get_timetable(
    department: Optional[str] = None,
    semester: Optional[int] = Query(None, ge=1, le=12),
    section: Optional[str] = None,
    day: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Without filters, returns the logged-in student's own class schedule."""
    if department is None and semester is None and section is None:
        department, semester, section = user.department, user.semester, user.section

    stmt = select(Timetable)
    if department:
        stmt = stmt.where(Timetable.department == department)
    if semester:
        stmt = stmt.where(Timetable.semester == semester)
    if section:
        stmt = stmt.where(Timetable.section == section.strip().upper())
    day = _normalize_day(day)
    if day:
        stmt = stmt.where(Timetable.day_of_week == day)
    rows = (await db.execute(stmt.order_by(Timetable.start_time))).scalars().all()
    # Order by weekday, then start time.
    return sorted(rows, key=lambda r: (DAYS.index(r.day_of_week), r.start_time))


@router.get("/options")
async def class_options(db: AsyncSession = Depends(get_db), _: User = Depends(get_current_user)):
    """Distinct classes for the filter dropdowns."""
    rows = (
        await db.execute(
            select(Timetable.department, Timetable.semester, Timetable.section)
            .distinct()
            .order_by(Timetable.department, Timetable.semester, Timetable.section)
        )
    ).all()
    return [{"department": d, "semester": s, "section": sec} for d, s, sec in rows]


# ---------------- A student's own timetable ----------------
@router.get("/mine", response_model=MySchedule)
async def my_schedule(day: Optional[str] = None, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The student's uploaded timetable if they have one, otherwise their class timetable."""
    day = _normalize_day(day)
    stmt = select(PersonalTimetable).where(PersonalTimetable.user_id == user.id)
    if (await db.execute(stmt.limit(1))).first():
        source = "personal"
    else:
        source = "class"
        stmt = select(Timetable).where(
            Timetable.department == user.department, Timetable.semester == user.semester, Timetable.section == user.section
        )
    model = PersonalTimetable if source == "personal" else Timetable
    if day:
        stmt = stmt.where(model.day_of_week == day)
    rows = (await db.execute(stmt)).scalars().all()
    rows = sorted(rows, key=lambda r: (DAYS.index(r.day_of_week), r.start_time))
    return MySchedule(source=source, rows=[PersonalRowOut.model_validate(r) for r in rows])


@router.post("/mine/read", response_model=TimetableRead)
async def read_my_file(file: UploadFile = File(...), user: User = Depends(get_current_user)):
    """Read a PDF, photo, Excel or CSV timetable. Nothing is saved; the student reviews the rows first."""
    recent = _reads[user.id]
    now = clock.monotonic()
    while recent and now - recent[0] > 3600:
        recent.popleft()
    if len(recent) >= READS_PER_HOUR:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "You have read 10 files in the last hour. Try again later.")
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    data = await file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"The file must be under {settings.MAX_UPLOAD_MB} MB")
    recent.append(now)
    who = f"{user.department}, semester {user.semester}, section {user.section}" if user.semester else user.department
    try:
        rows, skipped = await read_timetable(data, who, user.semester, user.section)
    except MenuExtractionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    if not rows:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "No classes were found in this file. Try a clearer photo or another format.")
    return TimetableRead(rows=rows, skipped=skipped)


@router.put("/mine", response_model=MessageResponse)
async def save_mine(
    rows: list[PersonalRow] = Body(..., max_length=MAX_PERSONAL_ROWS),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Replace the student's own timetable with the reviewed rows."""
    if not rows:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Add at least one class, or switch back to the class timetable")
    await db.execute(delete(PersonalTimetable).where(PersonalTimetable.user_id == user.id))
    db.add_all(PersonalTimetable(user_id=user.id, **r.model_dump()) for r in rows)
    await db.flush()
    return MessageResponse(detail=f"Saved {len(rows)} classes")


@router.delete("/mine", response_model=MessageResponse)
async def delete_mine(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await db.execute(delete(PersonalTimetable).where(PersonalTimetable.user_id == user.id))
    return MessageResponse(detail="Back to your class timetable")


@router.post("", response_model=TimetableOut, status_code=status.HTTP_201_CREATED)
async def create_entry(data: TimetableCreate, db: AsyncSession = Depends(get_db), _: User = Depends(admin_only)):
    entry = Timetable(**data.model_dump())
    db.add(entry)
    await db.flush()
    return entry


@router.put("/{entry_id:int}", response_model=TimetableOut)
async def update_entry(
    entry_id: int, data: TimetableUpdate, db: AsyncSession = Depends(get_db), _: User = Depends(admin_only)
):
    entry = await db.get(Timetable, entry_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Timetable entry not found")
    for key, value in data.model_dump().items():
        setattr(entry, key, value)
    await db.flush()
    return entry


@router.delete("/{entry_id:int}", response_model=MessageResponse)
async def delete_entry(entry_id: int, db: AsyncSession = Depends(get_db), _: User = Depends(admin_only)):
    entry = await db.get(Timetable, entry_id)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Timetable entry not found")
    await db.delete(entry)
    return MessageResponse(detail="Entry deleted")


@router.post("/upload-csv", response_model=CSVUploadResult)
async def upload_csv(
    file: UploadFile = File(...), db: AsyncSession = Depends(get_db), _: User = Depends(admin_only)
):
    """CSV header: department,semester,section,day_of_week,subject_name,teacher_name,room_no,start_time,end_time
    Times use 24-hour HH:MM. Valid rows are inserted; invalid rows are reported and skipped."""
    raw = await file.read(MAX_CSV_BYTES + 1)
    if len(raw) > MAX_CSV_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "CSV must be under 1 MB")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "CSV must be UTF-8 encoded")

    reader = csv.DictReader(io.StringIO(text))
    headers = [h.strip() for h in (reader.fieldnames or [])]
    missing = [c for c in CSV_COLUMNS if c not in headers]
    if missing:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Missing columns: {', '.join(missing)}")

    rows_to_insert, errors = [], []
    for line_no, row in enumerate(reader, start=2):  # line 1 is the header
        clean = {(k or "").strip(): (v or "").strip() for k, v in row.items()}
        try:
            rows_to_insert.append(TimetableCreate.model_validate(clean).model_dump())
        except ValidationError as exc:
            reasons = "; ".join(e["msg"] for e in exc.errors())
            errors.append(f"Line {line_no}: {reasons}")

    if rows_to_insert:
        for start in range(0, len(rows_to_insert), 500):
            await db.execute(insert(Timetable), rows_to_insert[start:start + 500])
    return CSVUploadResult(inserted=len(rows_to_insert), errors=errors[:50])
