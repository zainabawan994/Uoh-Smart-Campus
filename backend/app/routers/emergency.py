"""Emergency SOS: REST endpoints plus the /ws/emergency real-time channel."""
import math
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user, get_ws_user, require_roles
from app.database import AsyncSessionLocal, get_db
from app.models import AlertStatus, EmergencyAlert, User, UserRole
from app.schemas import AlertOut, AlertStatusUpdate, SOSCreate
from app.ws_manager import campus_ws, emergency_manager

router = APIRouter(prefix="/api/emergency", tags=["emergency"])
ws_router = APIRouter(tags=["websockets"])

security_staff = require_roles(UserRole.security)
DUPLICATE_WINDOW = timedelta(seconds=30)
FALSE_ALARMS_TO_BLOCK = 2  # a user with this many false alarms is blocked from SOS automatically
CAMPUS_CENTER = (33.9946, 72.9106)  # same as frontend/src/lib/constants.js
CAMPUS_RADIUS_M = 1000  # campus plus GPS error margin


def _distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Haversine distance in metres."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(a))

# Allowed status changes. Security may skip straight to resolved (e.g. false alarm).
TRANSITIONS: dict[AlertStatus, set[AlertStatus]] = {
    AlertStatus.active: {AlertStatus.dispatched, AlertStatus.resolved},
    AlertStatus.dispatched: {AlertStatus.resolved},
    AlertStatus.resolved: set(),
}


async def _load_alert(db: AsyncSession, alert_id: uuid.UUID) -> Optional[EmergencyAlert]:
    result = await db.execute(
        select(EmergencyAlert)
        .options(selectinload(EmergencyAlert.user))
        .where(EmergencyAlert.id == alert_id)
        # reload server-generated columns (created_at) without lazy loading in async code
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


@router.post("/sos", response_model=AlertOut, status_code=status.HTTP_201_CREATED)
async def send_sos(
    data: SOSCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if user.sos_blocked:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You are blocked from sending SOS alerts because of false reports. Call campus security directly.")
    if _distance_m(data.latitude, data.longitude, *CAMPUS_CENTER) > CAMPUS_RADIUS_M:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Reports can only be sent from inside the University of Haripur campus.")

    # Guard against accidental double taps creating several alerts.
    since = datetime.now(timezone.utc) - DUPLICATE_WINDOW
    recent = await db.execute(
        select(EmergencyAlert.id).where(
            EmergencyAlert.user_id == user.id,
            EmergencyAlert.status == AlertStatus.active,
            EmergencyAlert.created_at >= since,
        )
    )
    existing_id = recent.scalars().first()
    if existing_id:
        alert = await _load_alert(db, existing_id)
        return AlertOut.model_validate(alert)

    alert = EmergencyAlert(
        user_id=user.id,
        alert_type=data.alert_type,
        latitude=data.latitude,
        longitude=data.longitude,
        location_note=(data.location_note or "").strip() or None,
        contact_phone=data.contact_phone or user.phone,
        accuracy_m=data.accuracy_m,
        status=AlertStatus.active,
    )
    db.add(alert)
    await db.flush()
    alert = await _load_alert(db, alert.id)
    out = AlertOut.model_validate(alert)
    await db.commit()  # persist before notifying the control room

    await emergency_manager.broadcast({"type": "new_alert", "alert": out.model_dump()})
    await campus_ws.broadcast({"type": "help", "alert": _public(out)})
    return out


@router.get("/alerts", response_model=list[AlertOut])
async def list_alerts(
    status_filter: Optional[AlertStatus] = Query(None, alias="status"),
    limit: int = Query(100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(security_staff),
):
    stmt = (
        select(EmergencyAlert)
        .options(selectinload(EmergencyAlert.user))
        .order_by(EmergencyAlert.created_at.desc())
        .limit(limit)
    )
    if status_filter:
        stmt = stmt.where(EmergencyAlert.status == status_filter)
    return (await db.execute(stmt)).scalars().all()


@router.get("/my", response_model=list[AlertOut])
async def my_alerts(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    result = await db.execute(
        select(EmergencyAlert)
        .options(selectinload(EmergencyAlert.user))
        .where(EmergencyAlert.user_id == user.id)
        .order_by(EmergencyAlert.created_at.desc())
        .limit(20)
    )
    return result.scalars().all()


@router.post("/my/{alert_id}/close", response_model=AlertOut)
async def close_my_alert(alert_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    """The reporter closes their own case, e.g. they are fine now or nobody came."""
    alert = await _load_alert(db, alert_id)
    if alert is None or alert.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Alert not found")
    if alert.status == AlertStatus.resolved:
        raise HTTPException(status.HTTP_409_CONFLICT, "This case is already closed")
    alert.status = AlertStatus.resolved
    alert.resolved_at = datetime.now(timezone.utc)
    alert.closed_by_reporter = True
    alert.closed_by = _who(user)
    await db.flush()
    out = AlertOut.model_validate(alert)
    await db.commit()

    await emergency_manager.broadcast({"type": "alert_updated", "alert": out.model_dump()})
    await campus_ws.broadcast({"type": "help", "alert": _public(out)})
    return out


@router.patch("/alerts/{alert_id}/status", response_model=AlertOut)
async def update_status(
    alert_id: uuid.UUID,
    data: AlertStatusUpdate,
    db: AsyncSession = Depends(get_db),
    staff: User = Depends(security_staff),
):
    alert = await _load_alert(db, alert_id)
    if alert is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Alert not found")
    if data.status not in TRANSITIONS[alert.status]:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Cannot change status from {alert.status.value} to {data.status.value}",
        )
    alert.status = data.status
    if data.status == AlertStatus.dispatched:
        alert.dispatched_at = datetime.now(timezone.utc)
    if data.status == AlertStatus.resolved:
        alert.resolved_at = datetime.now(timezone.utc)
        alert.closed_by = _who(staff)
        if data.false_alarm:
            alert.false_alarm = True
            await db.flush()
            count = await db.scalar(
                select(func.count()).select_from(EmergencyAlert)
                .where(EmergencyAlert.user_id == alert.user_id, EmergencyAlert.false_alarm.is_(True))
            )
            if count >= FALSE_ALARMS_TO_BLOCK:
                alert.user.sos_blocked = True
    await db.flush()
    out = AlertOut.model_validate(alert)
    await db.commit()

    await emergency_manager.broadcast({"type": "alert_updated", "alert": out.model_dump()})
    await campus_ws.broadcast({"type": "help", "alert": _public(out)})
    return out


def _who(user: User) -> str:
    return f"{user.full_name} ({user.reg_no}, {user.role.value})"[:160]


def _public(alert: AlertOut) -> dict:
    """What every user sees of an SOS: what and where, never who (name, ID, phone stay with security)."""
    return alert.model_dump(include={"id", "alert_type", "latitude", "longitude", "accuracy_m", "location_note", "status", "created_at"})


@ws_router.websocket("/ws/campus")
async def campus_ws_endpoint(websocket: WebSocket, token: Optional[str] = None):
    """Any signed-in user: open SOS alerts nearby people can help with."""
    user = await get_ws_user(websocket, token)
    if user is None:
        await websocket.accept()
        await websocket.close(code=4401, reason="Sign in first")
        return
    await campus_ws.connect(websocket, user)
    try:
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(EmergencyAlert).options(selectinload(EmergencyAlert.user))
                .where(EmergencyAlert.status != AlertStatus.resolved).order_by(EmergencyAlert.created_at.desc())
            )
            open_alerts = [_public(AlertOut.model_validate(a)) for a in result.scalars().all()]
        await campus_ws.send(websocket, {"type": "snapshot", "alerts": open_alerts})
        while True:
            if await websocket.receive_text() == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        await campus_ws.disconnect(websocket)


@ws_router.websocket("/ws/emergency")
async def emergency_ws(websocket: WebSocket, token: Optional[str] = None):
    user = await get_ws_user(websocket, token)
    if user is None or user.role not in (UserRole.security, UserRole.admin):
        # Accept first so the browser receives the close code (a pre-accept close shows as 1006).
        await websocket.accept()
        await websocket.close(code=4401 if user is None else 4403, reason="Security staff only")
        return

    await emergency_manager.connect(websocket, user)
    try:
        # Send the open alerts so a freshly opened dashboard is up to date.
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(EmergencyAlert)
                .options(selectinload(EmergencyAlert.user))
                .where(EmergencyAlert.status != AlertStatus.resolved)
                .order_by(EmergencyAlert.created_at.desc())
            )
            snapshot = [AlertOut.model_validate(a).model_dump() for a in result.scalars().all()]
        await emergency_manager.send(websocket, {"type": "snapshot", "alerts": snapshot})

        while True:
            msg = await websocket.receive_text()  # clients only send keep-alive pings
            if msg == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        await emergency_manager.disconnect(websocket)
