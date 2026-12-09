"""End-to-end check of write actions against a running backend; cleans up after itself.

Run (backend must be running on 8001):  python -m tests.test_write_flows
Leaves one RESOLVED test SOS alert behind, because alerts have no delete endpoint.
"""
import json
import os
import uuid

import httpx

BASE = os.environ.get("API", "http://127.0.0.1:8001")
SEED = {"admin": ("A00-0001", "Admin@123"), "student": ("F23-0382", "Student@123"),
        "cafe": ("C00-0001", "Cafe@123"), "security": ("S00-0001", "Security@123")}


def login(c, ident, pw):
    r = c.post("/api/auth/login", json={"identifier": ident, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}, r.json()["access_token"]


def ok(r, code=200):
    assert r.status_code == code, f"{r.request.method} {r.request.url.path} -> {r.status_code} {r.text[:200]}"
    return r.json() if r.content else None



def main():
    with httpx.Client(base_url=BASE, timeout=30) as c:
        H = {role: login(c, *cred) for role, cred in SEED.items()}

        # Register a new student, then remove it as admin.
        reg = f"T{uuid.uuid4().int % 90 + 10}-{uuid.uuid4().int % 9000 + 1000}"
        new = ok(c.post("/api/auth/register", json={
            "reg_no": reg, "full_name": "E2E Test", "email": f"{reg.lower()}@example.com",
            "department": "Computer Science", "semester": 1, "section": "A", "phone": "03001234567", "password": "Testpass123"}), 201)
        ok(c.post("/api/auth/register", json={
            "reg_no": reg, "full_name": "Dup", "email": f"x{reg.lower()}@example.com",
            "department": "Computer Science", "semester": 1, "section": "A", "phone": "03001234567", "password": "Testpass123"}), 409)
        ok(c.delete(f"/api/users/{new['user']['id']}", headers=H["admin"][0]))
        print("register / duplicate / delete user: ok")

        # Feed: post, like, comment, reply, delete; students cannot post announcements.
        post = ok(c.post("/api/posts", data={"content": "E2E test post", "category": "general"}, headers=H["student"][0]), 201)
        ok(c.post(f"/api/posts/{post['id']}/like", headers=H["student"][0]))
        com = ok(c.post(f"/api/posts/{post['id']}/comments", json={"comment_text": "hi"}, headers=H["student"][0]), 201)
        ok(c.post(f"/api/posts/{post['id']}/comments", json={"comment_text": "reply", "parent_id": com["id"]}, headers=H["admin"][0]), 201)
        thread = ok(c.get(f"/api/posts/{post['id']}/comments", headers=H["student"][0]))
        assert [x["comment_text"] for x in thread] == ["hi", "reply"] and thread[1]["parent_id"] == com["id"], thread
        page = ok(c.get("/api/posts", params={"limit": 50}, headers=H["student"][0]))
        mine = next(p for p in page if p["id"] == post["id"])
        assert mine["comments_count"] == 2 and "comments" not in mine, mine
        older = ok(c.get("/api/posts", params={"before": mine["created_at"], "limit": 50}, headers=H["student"][0]))
        assert all(p["created_at"] < mine["created_at"] for p in older) and post["id"] not in {p["id"] for p in older}
        ok(c.post("/api/posts", data={"content": "x", "category": "announcement"}, headers=H["student"][0]), 403)
        ok(c.delete(f"/api/posts/{post['id']}", headers=H["student"][0]))
        print("feed post / like / comment / reply / delete: ok")

        # A student's own timetable: class timetable by default, saved rows replace it, delete goes back.
        S = H["student"][0]
        assert ok(c.get("/api/timetable/mine", headers=S))["source"] == "class"
        rows = [{"day_of_week": "monday", "subject_name": "My Lab", "teacher_name": "", "room_no": "", "start_time": "09:00", "end_time": "11:00"}]
        ok(c.put("/api/timetable/mine", json=rows, headers=S))
        mine = ok(c.get("/api/timetable/mine", params={"day": "Monday"}, headers=S))
        assert mine["source"] == "personal" and [r["subject_name"] for r in mine["rows"]] == ["My Lab"], mine
        ok(c.put("/api/timetable/mine", json=[{**rows[0], "end_time": "08:00"}], headers=S), 422)
        ok(c.post("/api/timetable/mine/read", files={"file": ("t.xls", b"\xd0\xcf\x11\xe0old", "application/vnd.ms-excel")}, headers=S), 422)
        # A day-across grid is read without Gemini (no API key needed).
        grid = b'Time,Monday,Tuesday\n8:30-9:30,"Anatomy\nDr. A\nRoom 12",-\n1:30-2:30,-,Physics\n'
        got = ok(c.post("/api/timetable/mine/read", files={"file": ("t.csv", grid, "text/csv")}, headers=S))["rows"]
        assert [(r["day_of_week"], r["subject_name"], r["room_no"], r["start_time"][:5]) for r in got] == [("Monday", "Anatomy", "12", "08:30"), ("Tuesday", "Physics", "", "13:30")], got
        ok(c.delete("/api/timetable/mine", headers=S))
        assert ok(c.get("/api/timetable/mine", headers=S))["source"] == "class"
        print("personal timetable save / show / delete: ok")

        # SOS: student raises, security dispatches and resolves.
        alert = ok(c.post("/api/emergency/sos", json={
            "alert_type": "medical", "latitude": 33.9946, "longitude": 72.9106, "location_note": "E2E TEST - ignore"},
            headers=H["student"][0]), 201)
        ok(c.patch(f"/api/emergency/alerts/{alert['id']}/status", json={"status": "dispatched"}, headers=H["security"][0]))
        ok(c.patch(f"/api/emergency/alerts/{alert['id']}/status", json={"status": "resolved"}, headers=H["security"][0]))
        ok(c.patch(f"/api/emergency/alerts/{alert['id']}/status", json={"status": "resolved"}, headers=H["student"][0]), 403)
        print("SOS raise / dispatch / resolve: ok")

        # Every signed-in user hears about an SOS so people nearby can help, but never who sent it.
        from websockets.sync.client import connect
        with connect(BASE.replace("http", "ws") + "/ws/campus?token=" + H["cafe"][1]) as ws:
            assert json.loads(ws.recv())["type"] == "snapshot"
            sos = ok(c.post("/api/emergency/sos", json={"alert_type": "fire", "latitude": 33.99, "longitude": 72.91, "location_note": "E2E TEST - ignore"}, headers=H["student"][0]), 201)
            msg = json.loads(ws.recv(timeout=10))
            assert msg["type"] == "help" and msg["alert"]["id"] == sos["id"] and "user" not in msg["alert"], msg
            ok(c.patch(f"/api/emergency/alerts/{sos['id']}/status", json={"status": "resolved"}, headers=H["security"][0]))
            assert json.loads(ws.recv(timeout=10))["alert"]["status"] == "resolved"
        print("SOS help request to everyone, without the name: ok")

        # Cafe: manager creates, toggles, edits, deletes; students cannot.
        item = ok(c.post("/api/cafe/menu", json={"item_name": "E2E Tea", "category": "beverages", "price": 50}, headers=H["cafe"][0]), 201)
        ok(c.patch(f"/api/cafe/menu/{item['id']}/availability", json={"is_available": False}, headers=H["cafe"][0]))
        ok(c.patch(f"/api/cafe/menu/{item['id']}", json={"price": 60}, headers=H["cafe"][0]))
        ok(c.post("/api/cafe/menu", json={"item_name": "x", "category": "snacks", "price": 1}, headers=H["student"][0]), 403)
        ok(c.delete(f"/api/cafe/menu/{item['id']}", headers=H["cafe"][0]))
        print("cafe create / toggle / edit / delete: ok")

        # Timetable: admin creates, edits, deletes.
        entry = {"department": "Computer Science", "semester": 9, "section": "Z", "day_of_week": "monday",
                 "subject_name": "E2E Test", "teacher_name": "Test", "room_no": "R1",
                 "start_time": "08:00:00", "end_time": "09:00:00"}
        tt = ok(c.post("/api/timetable", json=entry, headers=H["admin"][0]), 201)
        ok(c.put(f"/api/timetable/{tt['id']}", json={**entry, "room_no": "R2"}, headers=H["admin"][0]))
        ok(c.delete(f"/api/timetable/{tt['id']}", headers=H["admin"][0]))
        print("timetable create / edit / delete: ok")

        # Events: import rejects non-social / internal URLs.
        ok(c.post("/api/events/import", json={"url": "http://127.0.0.1:5432/x"}, headers=H["admin"][0]), 400)
        ok(c.post("/api/events/import", json={"url": "https://www.facebook.com/x"}, headers=H["student"][0]), 403)
        print("event import guards: ok")

        # Manual society event: admin adds, it filters by society, students cannot add, admin deletes.
        ev = ok(c.post("/api/events", json={"title": "E2E Society Meetup", "society": "E2E Society", "event_date": "Friday"}, headers=H["admin"][0]), 201)
        assert ev["platform"] == "manual" and ev["society"] == "E2E Society", ev
        assert [e["id"] for e in ok(c.get("/api/events", params={"society": "E2E Society"}, headers=H["student"][0]))] == [ev["id"]]
        assert "E2E Society" in ok(c.get("/api/events/societies", headers=H["student"][0]))
        ok(c.post("/api/events", json={"title": "x" * 5}, headers=H["student"][0]), 403)
        ok(c.post("/api/events", json={"title": "Bad link", "link": "javascript:alert(1)"}, headers=H["admin"][0]), 422)
        # A society rep (a student made rep by admin) posts only for their own society.
        me = ok(c.get("/api/auth/me", headers=H["student"][0]))
        ok(c.patch(f"/api/users/{me['id']}/society", json={"society": "E2E Reps"}, headers=H["admin"][0]))
        ok(c.patch(f"/api/users/{me['id']}/society", json={"society": "x"}, headers=H["student"][0]), 403)
        rep = ok(c.post("/api/events", json={"title": "Rep event", "society": "Someone Else"}, headers=H["student"][0]), 201)
        assert rep["society"] == "E2E Reps", rep
        ok(c.delete(f"/api/events/{ev['id']}", headers=H["student"][0]), 403)
        ok(c.delete(f"/api/events/{rep['id']}", headers=H["student"][0]))
        ok(c.patch(f"/api/users/{me['id']}/society", json={"society": None}, headers=H["admin"][0]))
        ok(c.post("/api/events", json={"title": "x" * 5}, headers=H["student"][0]), 403)
        ok(c.delete(f"/api/events/{ev['id']}", headers=H["admin"][0]))
        print("manual society event add / filter / delete / society rep: ok")

    print("ALL WRITE FLOWS OK")


if __name__ == "__main__":
    main()
