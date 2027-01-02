"""MiniAnnapolis Garmin worker: logs in and fetches workouts, sleep, HRV and steps.

Reads one JSON request on stdin and writes one JSON reply on stdout.
  {"cmd": "login", "tokens": dir}                 email/password come from the GARMIN_EMAIL / GARMIN_PASSWORD env vars
  {"cmd": "mfa", "tokens": dir, "state": {...}, "code": "123456"}
  {"cmd": "sync", "tokens": dir, "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "skip": [activityId, ...]}
Nothing is printed except the reply, and never a password or token.
"""

import json
import os
import sys
from datetime import date, datetime, timedelta, timezone

from garminconnect import (
    Garmin,
    GarminConnectAuthenticationError,
    GarminConnectConnectionError,
    GarminConnectTooManyRequestsError,
)


def reply(obj):
    sys.stdout.write(json.dumps(obj))
    sys.stdout.flush()


def token_file(d):
    os.makedirs(d, mode=0o700, exist_ok=True)
    return os.path.join(d, "garmin_tokens.json")


def save(g, d):
    path = token_file(d)
    g.client.dump(path)
    os.chmod(path, 0o600)


def login(req):
    email, password = os.environ.get("GARMIN_EMAIL", ""), os.environ.get("GARMIN_PASSWORD", "")
    if not email or not password:
        return reply({"ok": False, "error": "Add GARMIN_EMAIL and GARMIN_PASSWORD to apps/server/.env first"})
    g = Garmin(email, password, return_on_mfa=True)
    status, state = g.login()
    if status == "needs_mfa":
        return reply({"ok": False, "mfa": True, "state": state})
    save(g, req["tokens"])
    reply({"ok": True, "name": safe(g.get_full_name)})


def mfa(req):
    g = Garmin()
    g.resume_login(req["state"], str(req["code"]).strip())
    save(g, req["tokens"])
    reply({"ok": True, "name": safe(g.get_full_name)})


def safe(fn, *a):
    try:
        return fn(*a)
    except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
        raise
    except Exception:  # one missing day shouldn't stop the sync
        return None


def num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def day(g, d):
    s = safe(g.get_user_summary, d) or {}
    sleep = safe(g.get_sleep_data, d) or {}
    dto = sleep.get("dailySleepDTO") or {}
    scores = dto.get("sleepScores") or {}
    hrv = (safe(g.get_hrv_data, d) or {}).get("hrvSummary") or {}
    return {
        "date": d,
        "steps": num(s.get("totalSteps")),
        "stepGoal": num(s.get("dailyStepGoal")),
        "restingHr": num(s.get("restingHeartRate")),
        "activeKcal": num(s.get("activeKilocalories")),
        "bodyBattery": num(s.get("bodyBatteryMostRecentValue")) or num(s.get("bodyBatteryHighestValue")),
        "sleepS": num(dto.get("sleepTimeSeconds")),
        "sleepScore": num((scores.get("overall") or {}).get("value")),
        "hrv": num(hrv.get("lastNightAvg")),
        "hrvStatus": hrv.get("status") if isinstance(hrv.get("status"), str) else None,
        "wakeAt": local_hm(dto.get("sleepEndTimestampLocal")),
    }


def local_hm(ms):
    # Garmin's "Local" timestamps are local wall-clock time written as if it were UTC.
    if not isinstance(ms, (int, float)) or isinstance(ms, bool):
        return None
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%H:%M")


def sets_for(g, aid):
    data = safe(g.get_activity_exercise_sets, aid) or {}
    out = []
    for s in data.get("exerciseSets") or []:
        if s.get("setType") != "ACTIVE":
            continue
        ex = (s.get("exercises") or [{}])[0] or {}
        w = num(s.get("weight"))
        out.append({
            "category": ex.get("category") or "UNKNOWN",
            "name": ex.get("name") or ex.get("category") or "UNKNOWN",
            "reps": num(s.get("repetitionCount")),
            # Garmin stores set weights in grams.
            "weight": round(w / 1000, 2) if w else None,
            "seconds": round(num(s.get("duration")) or 0) or None,
        })
    return out


def sync(req):
    g = Garmin()
    g.login(token_file(req["tokens"]))
    start, end = date.fromisoformat(req["from"]), date.fromisoformat(req["to"])
    skip = set(int(x) for x in req.get("skip") or [])
    acts = []
    for a in safe(g.get_activities_by_date, start.isoformat(), end.isoformat()) or []:
        aid = a.get("activityId")
        if not aid:
            continue
        kind = (a.get("activityType") or {}).get("typeKey") or "other"
        acts.append({
            "id": aid,
            "name": a.get("activityName") or kind.replace("_", " ").title(),
            "type": kind,
            "start": a.get("startTimeLocal"),
            "durationS": num(a.get("duration")),
            "distanceM": num(a.get("distance")),
            "calories": num(a.get("calories")),
            "avgHr": num(a.get("averageHR")),
            "maxHr": num(a.get("maxHR")),
            "sets": sets_for(g, aid) if kind == "strength_training" and int(aid) not in skip else None,
        })
    days = []
    d = start
    while d <= end:
        days.append(day(g, d.isoformat()))
        d += timedelta(days=1)
    # Weigh-ins (a Garmin scale, or weight typed into Garmin Connect). Garmin stores grams.
    weights = []
    body = safe(g.get_body_composition, start.isoformat(), end.isoformat()) or {}
    for w in body.get("dateWeightList") or []:
        kg, when = num(w.get("weight")), w.get("calendarDate")
        if kg and when:
            weights.append({"date": when, "kg": round(kg / 1000, 2) if kg > 500 else kg, "bodyFat": num(w.get("bodyFat"))})
    reply({"ok": True, "activities": acts, "days": days, "weights": weights})


def main():
    req = json.loads(sys.stdin.read() or "{}")
    try:
        {"login": login, "mfa": mfa, "sync": sync}[req.get("cmd")](req)
    except GarminConnectAuthenticationError as e:
        reply({"ok": False, "auth": True, "error": f"Garmin didn't accept the login: {str(e)[:160]}"})
    except GarminConnectTooManyRequestsError:
        reply({"ok": False, "error": "Garmin says too many requests. MA will try again later"})
    except GarminConnectConnectionError as e:
        reply({"ok": False, "error": f"Couldn't reach Garmin: {str(e)[:160]}"})
    except Exception as e:  # noqa: BLE001
        reply({"ok": False, "error": f"{type(e).__name__}: {str(e)[:160]}"})


if __name__ == "__main__":
    main()
