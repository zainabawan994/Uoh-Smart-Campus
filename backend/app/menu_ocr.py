"""Read a photographed cafe menu with Gemini and return structured items."""
import json

from google import genai
from google.genai import errors, types

from app.config import settings
from app.models import CafeCategory

SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "item_name": {"type": "string"},
                    "category": {"type": "string", "enum": [c.value for c in CafeCategory]},
                    "price": {"type": "number"},
                },
                "required": ["item_name", "category", "price"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}
PROMPT = (
    "This is a photo of a university cafeteria menu in Pakistan (prices in PKR). "
    "List every food or drink item with its price. Map each to one category: "
    "fast_food (burgers, pizza, fries, shawarma, rolls), desi (karahi, biryani, daal, roti, chana), "
    "snacks (samosa, pakora, sandwiches, cakes, biscuits), beverages (tea, coffee, juice, cold drinks, water). "
    "If an item has several sizes, list each size as its own item, e.g. 'Pizza (Large)'. "
    "Skip items with no readable price. Do not invent items."
)


class MenuExtractionError(Exception):
    pass


async def read_json(parts: list, schema: dict) -> dict:
    """Ask Gemini to read a photo, PDF or text and answer in JSON matching schema. Shared with the timetable reader."""
    key = settings.GEMINI_API_KEY.strip()
    if not key or "your-key" in key:
        # A Windows/OS environment variable overrides backend/.env, so a leftover placeholder there wins.
        raise MenuExtractionError("Reading photos and files is not configured. Set GEMINI_API_KEY in backend/.env.")
    client = genai.Client(api_key=key, http_options=types.HttpOptions(timeout=120_000))  # ms; a stuck request must not hang the upload
    try:
        response = await client.aio.models.generate_content(
            model=settings.GEMINI_MODEL,
            contents=parts,
            config=types.GenerateContentConfig(response_mime_type="application/json", response_json_schema=schema),
        )
    except errors.ClientError as exc:
        if exc.code in (401, 403) or "API key" in str(exc):
            raise MenuExtractionError("GEMINI_API_KEY was rejected. Check the key in backend/.env.") from exc
        if exc.code == 429:
            raise MenuExtractionError("The Gemini quota is used up for now. Try again in a minute.") from exc
        raise MenuExtractionError("This file could not be read. Try a clearer photo or a smaller file.") from exc
    except errors.APIError as exc:
        raise MenuExtractionError(f"The reader service had an error ({exc.code}). Try again in a minute.") from exc
    except OSError as exc:  # network down, DNS, timeouts
        raise MenuExtractionError("Could not reach the reader service. Check the internet connection.") from exc
    try:
        return json.loads(response.text or "")
    except json.JSONDecodeError as exc:
        raise MenuExtractionError("Nothing could be read from this file. Try a clearer photo or another format.") from exc


async def extract_menu(data: bytes, media_type: str) -> list[dict]:
    items = (await read_json([types.Part.from_bytes(data=data, mime_type=media_type), PROMPT], SCHEMA))["items"]
    # Keep only sane rows; the manager reviews everything before publishing.
    return [
        {"item_name": i["item_name"].strip()[:120], "category": i["category"], "price": round(i["price"], 2)}
        for i in items if i["item_name"].strip() and 0 < i["price"] < 100000
    ]
