"""Read a student's timetable from a photo, PDF, Excel sheet or CSV with Gemini. Nothing is saved here."""
import csv
import io
import re
import zipfile

from google.genai import types
from openpyxl import load_workbook
from pydantic import ValidationError

from app.menu_ocr import MenuExtractionError as ReadError, read_json
from app.schemas import DAYS, PersonalRow
from app.uploads import _detect_image_ext

SCHEMA = {
    "type": "object",
    "properties": {
        "rows": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "day_of_week": {"type": "string", "enum": list(DAYS)},
                    "subject_name": {"type": "string"},
                    "teacher_name": {"type": "string"},
                    "room_no": {"type": "string"},
                    "start_time": {"type": "string", "description": "24-hour HH:MM"},
                    "end_time": {"type": "string", "description": "24-hour HH:MM"},
                },
                "required": ["day_of_week", "subject_name", "teacher_name", "room_no", "start_time", "end_time"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["rows"],
    "additionalProperties": False,
}
PROMPT = (
    "This is a university class timetable from the University of Haripur, Pakistan. "
    "List every class as one row: the day, subject name, teacher name, room, and start and end time "
    "in 24-hour HH:MM. Afternoon classes written like 2:00 are 14:00 unless the timetable says otherwise. "
    "A subject that meets on several days is one row per day. A lab that spans several periods is one row "
    "from its first start to its last end. Write an empty string for a teacher or room the timetable doesn't show. "
    "Skip breaks, prayer times and empty slots. Do not invent classes, rooms or times. "
    "If the timetable covers several classes or sections, include only the rows for {who} when you can tell "
    "which those are; otherwise include every row."
)
MAX_SHEET_CHARS = 200_000  # a whole-department workbook is far below this; anything bigger is not a timetable


def _sheet_text(data: bytes) -> str:
    try:
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except (zipfile.BadZipFile, KeyError, ValueError) as exc:
        raise ReadError("This Excel file could not be opened. Save it again as .xlsx or CSV.") from exc
    parts = []
    for sheet in book.worksheets:
        parts.append(f"## Sheet: {sheet.title}")
        for row in sheet.iter_rows(values_only=True):
            if any(cell is not None for cell in row):
                parts.append(" | ".join("" if cell is None else str(cell) for cell in row))
    return "\n".join(parts)


TIME_RANGE = re.compile(r"(\d{1,2})[:.](\d{2})\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?", re.I)
DAY_OF = {d.lower()[:3]: d for d in DAYS}


def _clock(h: str, m: str, ampm: str | None) -> str:
    hour = int(h) % 12 if ampm else int(h)
    if (ampm or "").lower() == "pm" or (not ampm and hour < 8):  # 1:30 in a class timetable is 13:30
        hour += 12
    return f"{hour:02d}:{m}"


def _day(cell) -> str | None:
    return DAY_OF.get(str(cell or "").strip().lower()[:3]) if str(cell or "").strip().lower()[:3] in DAY_OF and len(str(cell).strip()) <= 9 else None


def _grids(tables: list[tuple[str, list[list]]]) -> list[tuple[str, list[dict]]]:
    """Read day-across, time-down grids (a cell holds subject, teacher, room on separate lines). No AI, no key."""
    found = []
    for title, rows in tables:
        out, days = [], None
        for row in rows:
            cells = ["" if c is None else str(c).strip() for c in row]
            if sum(1 for c in cells if _day(c)) >= 2:
                days = {i: _day(c) for i, c in enumerate(cells) if _day(c)}
                continue
            t = TIME_RANGE.search(cells[0]) if days and cells else None
            if not t:
                continue
            start, end = _clock(*t.group(1, 2, 3)), _clock(*t.group(4, 5, 6))
            for i, day in days.items():
                lines = [x.strip() for x in cells[i].splitlines() if x.strip()] if i < len(cells) else []
                if not lines or not re.search(r"[a-z]", lines[0], re.I):
                    continue
                room = next((x for x in lines[1:] if x.lower().startswith("room")), "")
                teacher = next((x for x in lines[1:] if x is not room and x.lower() not in ("theory", "lab", "practical")), "")
                out.append({"day_of_week": day, "subject_name": lines[0], "teacher_name": teacher,
                            "room_no": re.sub(r"^room\s*", "", room, flags=re.I), "start_time": start, "end_time": end})
        if out:
            found.append((title, out))
    return found


def _flat(rows: list[list]) -> list[dict]:
    """A list with a header row: day, subject, start and end columns (the admin CSV shape works)."""
    if not rows:
        return []
    head = [str(c or "").strip().lower() for c in rows[0]]
    col = lambda *names: next((i for i, h in enumerate(head) if any(n in h for n in names)), None)
    d, sub, st, en, tea, rm = col("day"), col("subject", "course"), col("start"), col("end"), col("teacher", "instructor"), col("room")
    if None in (d, sub, st, en):
        return []
    get = lambda r, i: "" if i is None or i >= len(r) or r[i] is None else str(r[i]).strip()
    return [{"day_of_week": _day(get(r, d)) or get(r, d), "subject_name": get(r, sub), "teacher_name": get(r, tea),
             "room_no": get(r, rm), "start_time": get(r, st)[:5], "end_time": get(r, en)[:5]} for r in rows[1:] if any(r)]


def _pick(sheets: list[tuple[str, list[dict]]], semester: int | None, section: str | None) -> list[dict]:
    """A workbook often has one sheet per class: keep the student's own when its title names it."""
    if semester and section:
        mine = [rows for title, rows in sheets
                if re.search(rf"(?<!\d){semester}(st|nd|rd|th)?\b", title, re.I) and re.search(rf"sec(tion)?\s*-?\s*{section}\b", title, re.I)]
        if mine:
            return [r for rows in mine for r in rows]
    return [r for _, rows in sheets for r in rows]


def _tables(data: bytes) -> list[tuple[str, list[list]]] | None:
    """The file as plain tables when it is a spreadsheet or CSV; None for photos and PDFs."""
    if data.startswith(b"PK\x03\x04"):
        try:
            book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        except (zipfile.BadZipFile, KeyError, ValueError) as exc:
            raise ReadError("This Excel file could not be opened. Save it again as .xlsx or CSV.") from exc
        return [(sh.title, [list(r) for r in sh.iter_rows(values_only=True)]) for sh in book.worksheets]
    if _detect_image_ext(data[:16]) or data.startswith(b"%PDF") or data.startswith(b"\xd0\xcf\x11\xe0"):
        return None
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return [("", list(csv.reader(io.StringIO(data.decode(enc)))))]
        except UnicodeDecodeError:
            continue
    return None


def _content_for(data: bytes) -> list:
    """The file as a Gemini part, chosen from its first bytes rather than its name."""
    ext = _detect_image_ext(data[:16])
    if ext:
        media = {".jpg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp"}[ext]
        return [types.Part.from_bytes(data=data, mime_type=media)]
    if data.startswith(b"%PDF"):
        return [types.Part.from_bytes(data=data, mime_type="application/pdf")]
    if data.startswith(b"\xd0\xcf\x11\xe0"):
        raise ReadError("Old .xls files are not supported. In Excel, use Save As .xlsx or CSV and upload again.")
    if data.startswith(b"PK\x03\x04"):
        text = _sheet_text(data)
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            try:
                text = data.decode("cp1252")
            except UnicodeDecodeError as exc:
                raise ReadError("Upload a PDF, a photo (JPG, PNG, WEBP), an Excel .xlsx or a CSV file.") from exc
    if not text.strip():
        raise ReadError("The file is empty.")
    if len(text) > MAX_SHEET_CHARS:
        raise ReadError("This file is too large to be one timetable. Upload just your class's sheet.")
    return [f"<timetable_file>\n{text}\n</timetable_file>"]


def _hhmm(value: str) -> str:
    value = value.strip()
    return f"0{value}" if len(value) == 4 and value[1] == ":" else value  # 9:00 -> 09:00


async def read_timetable(data: bytes, who: str, semester: int | None = None, section: str | None = None) -> tuple[list[PersonalRow], int]:
    """Returns the valid rows and how many found rows were dropped as invalid.
    Excel and CSV in a grid or list layout are read here without Gemini; anything else (photo, PDF, odd layout) goes to Gemini."""
    tables = _tables(data)
    sheets = _grids(tables) if tables else []
    if tables and not sheets:
        sheets = [(t, r) for t, rows in tables if (r := _flat(rows))]
    if sheets:
        found = _pick(sheets, semester, section)
    else:
        found = (await read_json([*_content_for(data), PROMPT.format(who=who)], SCHEMA))["rows"]
    rows, skipped = [], 0
    for raw in found:
        try:
            rows.append(PersonalRow.model_validate({**raw, "start_time": _hhmm(raw["start_time"]), "end_time": _hhmm(raw["end_time"])}))
        except ValidationError:
            skipped += 1
    rows.sort(key=lambda r: (DAYS.index(r.day_of_week), r.start_time))
    return rows, skipped
