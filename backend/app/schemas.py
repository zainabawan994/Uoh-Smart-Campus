import re
import uuid
from datetime import datetime, time
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, computed_field, field_validator, model_validator

from app.models import AlertStatus, AlertType, CafeCategory, PostCategory, UserRole

REG_NO_PATTERN = re.compile(r"^[A-Z]\d{2}-\d{3,5}$")  # e.g. F23-0382
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$")  # EmailStr plus a real top-level domain (.pk, .com)
PHONE_PATTERN = r"^(\+92|0)3\d{9}$"  # Pakistani mobile, e.g. 03001234567 or +923001234567
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ----------------------------- Auth / Users ----------------------------- #
class UserBase(BaseModel):
    reg_no: str = Field(..., examples=["F23-0382"])
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    department: str = Field(..., min_length=2, max_length=100)
    semester: int = Field(1, ge=1, le=12)
    section: str = Field("A", min_length=1, max_length=10)

    @field_validator("reg_no")
    @classmethod
    def validate_reg_no(cls, v: str) -> str:
        v = v.strip().upper()
        if not REG_NO_PATTERN.match(v):
            raise ValueError("Registration ID must look like F23-0382")
        return v

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        if not EMAIL_PATTERN.match(v):
            raise ValueError("Enter a valid email, e.g. ali@uoh.edu.pk")
        return v.lower()

    @field_validator("section")
    @classmethod
    def upper_section(cls, v: str) -> str:
        return v.strip().upper()


class UserCreate(UserBase):
    """Public registration. Role is always 'student'; admins assign other roles."""

    password: str = Field(..., min_length=8, max_length=128)
    phone: str = Field(..., pattern=PHONE_PATTERN, examples=["03001234567"])

    @model_validator(mode="after")
    def strong_password(self):
        from app.security import password_problem
        problem = password_problem(self.password, self.reg_no, str(self.email).split("@")[0])
        if problem:
            raise ValueError(problem)
        return self


class PasswordChange(BaseModel):
    current_password: str = Field(..., max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class UserLogin(BaseModel):
    """Login with either reg_no or email in `identifier`."""

    identifier: str = Field(..., examples=["F23-0382"])
    password: str


class UserOut(ORMModel):
    id: uuid.UUID
    reg_no: str
    full_name: str
    email: EmailStr
    department: str
    semester: int
    section: str
    role: UserRole
    phone: Optional[str] = None
    sos_blocked: bool = False
    society: Optional[str] = None
    created_at: datetime


class UserBrief(ORMModel):
    """Embedded author info for alerts, posts and comments."""

    id: uuid.UUID
    reg_no: str
    full_name: str
    department: str


class UserRoleUpdate(BaseModel):
    role: UserRole


class UserSosBlockUpdate(BaseModel):
    blocked: bool


class UserSocietyUpdate(BaseModel):
    society: Optional[str] = Field(None, max_length=100)  # empty or null removes the rep


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class TokenPayload(BaseModel):
    sub: str
    role: UserRole
    exp: int


# ------------------------------ Emergency ------------------------------- #
class SOSCreate(BaseModel):
    alert_type: AlertType
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    location_note: Optional[str] = Field(None, max_length=255)
    contact_phone: Optional[str] = Field(None, pattern=PHONE_PATTERN)  # defaults to the account phone
    accuracy_m: Optional[int] = Field(None, ge=0, le=100000)


class AlertStatusUpdate(BaseModel):
    status: AlertStatus
    false_alarm: bool = False  # only with status "resolved"


class AlertOut(ORMModel):
    id: uuid.UUID
    alert_type: AlertType
    latitude: float
    longitude: float
    location_note: Optional[str]
    status: AlertStatus
    created_at: datetime
    resolved_at: Optional[datetime]
    contact_phone: Optional[str] = None
    closed_by_reporter: bool = False
    false_alarm: bool = False
    dispatched_at: Optional[datetime] = None
    accuracy_m: Optional[int] = None
    closed_by: Optional[str] = None
    user: "AlertUser"


class AlertUser(UserBrief):
    """Reporter details for security staff only (never sent in the public help feed), to follow up and spot spam."""

    email: EmailStr
    phone: Optional[str] = None
    sos_blocked: bool = False
    semester: int
    section: str
    created_at: datetime


# ---------------------------- Social Feed ------------------------------- #
class PostCreate(BaseModel):
    """JSON body variant; the router also accepts multipart form with an image file."""

    title: Optional[str] = Field(None, max_length=200)
    content: str = Field(..., min_length=1, max_length=5000)
    category: PostCategory = PostCategory.general


class CommentCreate(BaseModel):
    comment_text: str = Field(..., min_length=1, max_length=2000)
    parent_id: Optional[int] = None  # reply to another comment on the same post


class CommentOut(ORMModel):
    id: int
    post_id: uuid.UUID
    parent_id: Optional[int] = None
    comment_text: str
    created_at: datetime
    user: UserBrief


class PostOut(ORMModel):
    id: uuid.UUID
    title: Optional[str]
    content: str
    category: PostCategory
    image_url: Optional[str]
    likes_count: int
    created_at: datetime
    user: UserBrief
    comments_count: int = 0
    liked_by_me: bool = False


class LikeResult(BaseModel):
    post_id: uuid.UUID
    liked: bool
    likes_count: int


# ------------------------------ Timetable ------------------------------- #
class ClassSlot(BaseModel):
    """One period: day and times, validated the same way for class and personal timetables."""

    day_of_week: str
    start_time: time
    end_time: time

    @field_validator("day_of_week")
    @classmethod
    def validate_day(cls, v: str) -> str:
        v = v.strip().capitalize()
        if v not in DAYS:
            raise ValueError(f"day_of_week must be one of {', '.join(DAYS)}")
        return v

    @model_validator(mode="after")
    def check_times(self):
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class TimetableBase(ClassSlot):
    department: str = Field(..., min_length=2, max_length=100)
    semester: int = Field(..., ge=1, le=12)
    section: str = Field(..., min_length=1, max_length=10)
    subject_name: str = Field(..., min_length=1, max_length=150)
    teacher_name: str = Field(..., min_length=1, max_length=120)
    room_no: str = Field(..., min_length=1, max_length=30)

    @field_validator("section")
    @classmethod
    def upper_section(cls, v: str) -> str:
        return v.strip().upper()


class TimetableCreate(TimetableBase):
    pass


class TimetableUpdate(TimetableBase):
    pass


class TimetableOut(ORMModel, TimetableBase):
    id: int


class PersonalRow(ClassSlot):
    """A row of a student's own timetable. Teacher and room may be blank when the file doesn't show them."""

    subject_name: str = Field(..., min_length=1, max_length=150)
    teacher_name: str = Field("", max_length=120)
    room_no: str = Field("", max_length=30)


class PersonalRowOut(ORMModel, PersonalRow):
    id: int


class MySchedule(BaseModel):
    source: str  # "personal" (the student's upload) or "class" (the official class timetable)
    rows: list[PersonalRowOut]


class TimetableRead(BaseModel):
    rows: list[PersonalRow]
    skipped: int  # rows the reader found but that failed validation


class CSVUploadResult(BaseModel):
    inserted: int
    errors: list[str] = []


# ------------------------------ Cafeteria ------------------------------- #
class CafeItemBase(BaseModel):
    item_name: str = Field(..., min_length=1, max_length=120)
    category: CafeCategory
    price: Decimal = Field(..., gt=0, max_digits=10, decimal_places=2)
    is_available: bool = True


class CafeItemCreate(CafeItemBase):
    pass


class CafeItemUpdate(BaseModel):
    item_name: Optional[str] = Field(None, min_length=1, max_length=120)
    category: Optional[CafeCategory] = None
    price: Optional[Decimal] = Field(None, gt=0, max_digits=10, decimal_places=2)
    is_available: Optional[bool] = None


class AvailabilityUpdate(BaseModel):
    is_available: bool


class CafeItemOut(ORMModel, CafeItemBase):
    id: int
    image_url: Optional[str] = None
    updated_at: datetime


# ------------------------------- Events --------------------------------- #
class EventOut(ORMModel):
    id: int
    title: str
    summary: Optional[str]
    event_date: Optional[str]
    source_url: str
    image_url: Optional[str] = None
    society: Optional[str] = None
    scraped_at: datetime

    @computed_field
    @property
    def category(self) -> str:
        from app.scraper import categorize
        return categorize(f"{self.title} {self.summary or ''}")

    @computed_field
    @property
    def platform(self) -> str:
        from app.scraper import platform_of
        return platform_of(self.source_url)


class EventImport(BaseModel):
    url: str = Field(..., min_length=8, max_length=1000)
    society: Optional[str] = Field(None, max_length=100)


class EventCreate(BaseModel):
    """An event typed in by hand, e.g. a society's event that was never posted online."""

    title: str = Field(..., min_length=3, max_length=500)
    summary: Optional[str] = Field(None, max_length=3000)
    event_date: Optional[str] = Field(None, max_length=100)
    society: Optional[str] = Field(None, max_length=100)
    link: Optional[str] = Field(None, max_length=1000, pattern=r"^https://")  # https only: it becomes a clickable href


class SyncResult(BaseModel):
    fetched: int
    inserted: int
    source: str  # "live" or "fallback"


class MessageResponse(BaseModel):
    detail: str
