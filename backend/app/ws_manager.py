"""WebSocket connection managers for emergency alerts and cafe updates."""
import asyncio
import logging
from typing import Any

from fastapi import WebSocket
from fastapi.encoders import jsonable_encoder

from app.models import User

log = logging.getLogger(__name__)


class ConnectionManager:
    def __init__(self, name: str) -> None:
        self.name = name
        self._connections: dict[WebSocket, dict[str, Any]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket, user: User | None = None) -> None:
        await websocket.accept()
        info = {}
        if user is not None:
            info = {
                "id": str(user.id),
                "full_name": user.full_name,
                "reg_no": user.reg_no,
                "department": user.department,
                "role": user.role.value,
            }
        async with self._lock:
            self._connections[websocket] = info

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._connections.pop(websocket, None)

    async def send(self, websocket: WebSocket, data: Any) -> None:
        await websocket.send_json(jsonable_encoder(data))

    async def broadcast(self, data: Any) -> None:
        payload = jsonable_encoder(data)
        async with self._lock:
            targets = list(self._connections)
        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(payload)
            except Exception:  # client went away mid-send
                dead.append(ws)
        for ws in dead:
            await self.disconnect(ws)
        if dead:
            log.info("[%s] dropped %d stale connections", self.name, len(dead))


    @property
    def count(self) -> int:
        return len(self._connections)



emergency_manager = ConnectionManager("emergency")
campus_ws = ConnectionManager("campus")  # every signed-in user: help requests without the sender's name
cafe_manager_ws = ConnectionManager("cafe")
