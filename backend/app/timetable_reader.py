"""Read a student's timetable from a photo, PDF, Excel sheet or CSV with Gemini. Nothing is saved here."""
import io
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


async def read_timetable(data: bytes, who: str) -> tuple[list[PersonalRow], int]:
    """Returns the valid rows and how many found rows were dropped as invalid."""
    found = (await read_json([*_content_for(data), PROMPT.format(who=who)], SCHEMA))["rows"]
    rows, skipped = [], 0
    for raw in found:
        try:
            rows.append(PersonalRow.model_validate({**raw, "start_time": _hhmm(raw["start_time"]), "end_time": _hhmm(raw["end_time"])}))
        except ValidationError:
            skipped += 1
    rows.sort(key=lambda r: (DAYS.index(r.day_of_week), r.start_time))
    return rows, skipped
