"""On-demand Teams feedback scheduler backed by Firestore.

The worker starts automatically when the first feedback-delivery job is queued.
Jobs and the encrypted delegated MSAL cache live in Firestore, not Render's
ephemeral filesystem. Keep the Sessions page open while the scheduler is active
so its heartbeat prevents a Render Free web service from sleeping.
"""
import os
import json
import threading
import time
import html
from datetime import datetime, timezone, timedelta
from urllib.parse import quote

import requests
import msal
import firebase_admin
from firebase_admin import credentials, firestore
from cryptography.fernet import Fernet
from urllib.parse import urlparse

GRAPH = "https://graph.microsoft.com/v1.0"
SCOPES = ["User.Read", "ChatMessage.Send", "OnlineMeetings.Read", "OnlineMeetings.ReadWrite"]
JOBS_COLLECTION = os.getenv("FEEDBACK_JOBS_COLLECTION", "maheFeedbackDeliveryJobs")
SESSIONS_COLLECTION = os.getenv("FEEDBACK_SESSIONS_COLLECTION", "maheFeedbackSessions")
AUTH_COLLECTION = os.getenv("FEEDBACK_AUTH_COLLECTION", "maheFeedbackSchedulerAuth")
CONTROL_COLLECTION = os.getenv("FEEDBACK_CONTROL_COLLECTION", "maheFeedbackSchedulerControl")
_AUTH_FLOWS = {}
_AUTH_LOCK = threading.Lock()
_WORKER_LOCK = threading.Lock()
_WORKER_STOP = threading.Event()
_WORKER_THREAD = None
_WORKER_STARTED = False
_FIRESTORE_CLIENT = None
_FIREBASE_APP = None


def _db():
    global _FIRESTORE_CLIENT, _FIREBASE_APP
    if _FIRESTORE_CLIENT is not None:
        return _FIRESTORE_CLIENT
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if not raw:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON is missing from the backend environment.")
    try:
        service_account = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service-account JSON.") from exc
    try:
        _FIREBASE_APP = firebase_admin.get_app("mahe-feedback-scheduler")
    except ValueError:
        _FIREBASE_APP = firebase_admin.initialize_app(
            credentials.Certificate(service_account),
            name="mahe-feedback-scheduler",
        )
    _FIRESTORE_CLIENT = firestore.client(app=_FIREBASE_APP)
    return _FIRESTORE_CLIENT


def _fernet():
    key = os.getenv("TOKEN_CACHE_ENCRYPTION_KEY", "").strip()
    if not key:
        raise RuntimeError("TOKEN_CACHE_ENCRYPTION_KEY is not configured. Generate a Fernet key and set it in Render.")
    try:
        return Fernet(key.encode())
    except Exception as exc:
        raise RuntimeError("TOKEN_CACHE_ENCRYPTION_KEY is invalid. Use a valid Fernet key.") from exc


def _config():
    client_id = os.getenv("MS_CLIENT_ID", "").strip()
    tenant_id = os.getenv("MS_TENANT_ID", "").strip()
    client_secret = os.getenv("MS_CLIENT_SECRET", "").strip()
    redirect_uri = os.getenv("MS_REDIRECT_URI", "").strip()
    missing = [name for name, value in [("MS_CLIENT_ID", client_id), ("MS_TENANT_ID", tenant_id), ("MS_CLIENT_SECRET", client_secret), ("MS_REDIRECT_URI", redirect_uri)] if not value]
    if missing:
        raise RuntimeError("Missing backend environment variables: " + ", ".join(missing))
    return client_id, tenant_id, client_secret, redirect_uri


def _load_cache():
    cache = msal.SerializableTokenCache()
    snapshot = _db().collection(AUTH_COLLECTION).document("msalTokenCache").get()
    if snapshot.exists:
        encrypted = snapshot.to_dict().get("encryptedCache")
        if encrypted:
            cache.deserialize(_fernet().decrypt(encrypted.encode()).decode("utf-8"))
    return cache


def _save_cache(cache):
    if cache.has_state_changed:
        encrypted = _fernet().encrypt(cache.serialize().encode("utf-8")).decode("utf-8")
        _db().collection(AUTH_COLLECTION).document("msalTokenCache").set({
            "encryptedCache": encrypted,
            "updatedAtUtc": datetime.now(timezone.utc).isoformat(),
        })


def _client(cache=None):
    client_id, tenant_id, secret, _ = _config()
    return msal.ConfidentialClientApplication(
        client_id=client_id,
        authority=f"https://login.microsoftonline.com/{tenant_id}",
        client_credential=secret,
        token_cache=cache if cache is not None else _load_cache(),
    )


def begin_background_microsoft_auth():
    _, _, _, redirect_uri = _config()
    cache = _load_cache()
    flow = _client(cache).initiate_auth_code_flow(scopes=SCOPES, redirect_uri=redirect_uri)
    if "auth_uri" not in flow:
        raise RuntimeError(flow.get("error_description") or "Could not start Microsoft authorization flow.")
    with _AUTH_LOCK:
        _AUTH_FLOWS[flow["state"]] = flow
    return flow["auth_uri"]


def complete_background_microsoft_auth(code, state, auth_response=None):
    if not code or not state:
        raise RuntimeError("Microsoft authorization callback is missing code or state.")
    with _AUTH_LOCK:
        flow = _AUTH_FLOWS.pop(state, None)
    if not flow:
        raise RuntimeError("Microsoft authorization state expired. Start the connection process again.")
    cache = _load_cache()
    result = _client(cache).acquire_token_by_auth_code_flow(flow, auth_response or {"code": code, "state": state})
    if "access_token" not in result:
        raise RuntimeError(result.get("error_description") or result.get("error") or "Microsoft authorization failed.")
    _save_cache(cache)
    username = result.get("id_token_claims", {}).get("preferred_username", "")
    _db().collection(AUTH_COLLECTION).document("connectionStatus").set({"connected": True, "username": username, "updatedAtUtc": datetime.now(timezone.utc).isoformat()})
    return {"connected": True, "username": username}


def background_microsoft_auth_status():
    try:
        cache = _load_cache()
        app = _client(cache)
        accounts = app.get_accounts()
        if not accounts:
            return {"connected": False, "reason": "Background Microsoft authorization has not been completed."}
        result = app.acquire_token_silent(SCOPES, account=accounts[0])
        _save_cache(cache)
        connected = bool(result and result.get("access_token"))
        return {"connected": connected, "username": accounts[0].get("username", ""), "reason": None if connected else "Microsoft sign-in is required again."}
    except Exception as exc:
        return {"connected": False, "reason": str(exc)}


def _acquire_access_token():
    cache = _load_cache()
    app = _client(cache)
    accounts = app.get_accounts()
    if not accounts:
        raise RuntimeError("Background Microsoft authorization is missing. Connect background Teams delivery in the Sessions page.")
    result = app.acquire_token_silent(SCOPES, account=accounts[0])
    _save_cache(cache)
    if not result or not result.get("access_token"):
        detail = (result or {}).get("error_description") or "Microsoft token renewal requires sign-in again."
        raise RuntimeError(detail)
    return result["access_token"]


def initialize_feedback_scheduler():
    """Validate Firestore configuration without starting the worker."""
    _db().collection(JOBS_COLLECTION).limit(1).get()
    return {"worker": "running" if _WORKER_STARTED else "stopped"}


def set_scheduler_desired_state(active: bool):
    _db().collection(CONTROL_COLLECTION).document("state").set({
        "desiredActive": bool(active),
        "updatedAtUtc": datetime.now(timezone.utc).isoformat(),
    })


def get_scheduler_desired_state():
    snapshot = _db().collection(CONTROL_COLLECTION).document("state").get()
    return bool((snapshot.to_dict() or {}).get("desiredActive", False)) if snapshot.exists else False


def start_feedback_scheduler():
    global _WORKER_STARTED, _WORKER_THREAD
    initialize_feedback_scheduler()
    auth_status = background_microsoft_auth_status()
    if not auth_status.get("connected"):
        raise RuntimeError(auth_status.get("reason") or "Connect background Microsoft authentication first.")
    with _WORKER_LOCK:
        if _WORKER_STARTED and _WORKER_THREAD and _WORKER_THREAD.is_alive():
            return get_feedback_scheduler_status()
        _WORKER_STOP.clear()
        _WORKER_THREAD = threading.Thread(target=_worker_loop, name="teams-feedback-scheduler", daemon=True)
        _WORKER_THREAD.start()
        _WORKER_STARTED = True
    set_scheduler_desired_state(True)
    return get_feedback_scheduler_status()


def stop_feedback_scheduler():
    global _WORKER_STARTED
    _WORKER_STOP.set()
    thread = _WORKER_THREAD
    if thread and thread.is_alive():
        thread.join(timeout=4)
    with _WORKER_LOCK:
        _WORKER_STARTED = bool(thread and thread.is_alive())
    set_scheduler_desired_state(False)
    return get_feedback_scheduler_status()


def _parse_datetime(value):
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except Exception as exc:
        raise ValueError("sessionDateTime must be a valid ISO-8601 datetime with timezone information.") from exc
    if parsed.tzinfo is None:
        raise ValueError("sessionDateTime must include a timezone (the frontend sends UTC ISO timestamps).")
    return parsed.astimezone(timezone.utc)




def create_feedback_job(session_id, chat_id, session_name, session_start, session_end, feedback_url):
    if not chat_id.strip():
        raise ValueError(
            "Meeting chat ID is missing. The meeting lookup must return chatInfo.threadId."
        )

    parsed_url = urlparse(feedback_url)
    is_https = parsed_url.scheme == "https"
    is_local_http = parsed_url.scheme == "http" and parsed_url.hostname in ("localhost", "127.0.0.1")
    if not (is_https or is_local_http):
        raise ValueError("Feedback URL must be HTTPS, except localhost URLs used for local testing.")

    start = _parse_datetime(session_start)
    end = _parse_datetime(session_end)
    if end <= start:
        raise ValueError("sessionEndDateTime must be later than sessionDateTime.")

    send_at = end - timedelta(minutes=10)
    now = datetime.now(timezone.utc)
    if end <= now:
        raise ValueError("The session end time has already passed; no chat message was scheduled.")
    # If this workflow is run within the final 10 minutes, send as soon as possible.
    if send_at < now:
        send_at = now

    ref = _db().collection(JOBS_COLLECTION).document(session_id)
    existing = ref.get()
    old = existing.to_dict() if existing.exists else {}
    status = "sent" if old.get("status") == "sent" else "scheduled"

    data = {
        "id": session_id,
        "sessionId": session_id,
        "chatId": chat_id,
        "sessionName": session_name,
        "feedbackUrl": feedback_url,
        "sessionStartUtc": start.isoformat(),
        "sessionEndUtc": end.isoformat(),
        "sendAtUtc": send_at.isoformat(),
        "status": status,
        "attempts": int(old.get("attempts", 0)),
        "createdAtUtc": old.get("createdAtUtc") or now.isoformat(),
        "sentAtUtc": old.get("sentAtUtc"),
        "lastError": None,
    }
    ref.set(data)

    # Automatically arm the durable worker when the first chat-delivery job
    # is queued. The operator no longer needs to start the backend manually.
    try:
        start_feedback_scheduler()
    except Exception as exc:
        # Keep the persisted job so it can be retried when the service/auth is
        # available; surface the startup issue in the API response.
        print("[Feedback Scheduler] Automatic worker start failed:", exc)

    return {
        "success": True,
        "jobId": session_id,
        "status": status,
        "sendAt": send_at.isoformat(),
        "sessionStart": start.isoformat(),
        "sessionEnd": end.isoformat(),
    }

def get_feedback_scheduler_status():
    counts = {}
    try:
        for snapshot in _db().collection(JOBS_COLLECTION).stream():
            status = (snapshot.to_dict() or {}).get("status", "unknown")
            counts[status] = counts.get(status, 0) + 1
    except Exception as exc:
        return {"jobs": counts, "worker": "running" if _WORKER_STARTED else "stopped", "storageError": str(exc)}
    try:
        desired_active = get_scheduler_desired_state()
    except Exception as exc:
        return {"jobs": counts, "worker": "running" if _WORKER_STARTED else "stopped", "storageError": str(exc)}
    return {
        "jobs": counts,
        "worker": "running" if _WORKER_STARTED else "stopped",
        "desiredActive": desired_active,
    }


def _send_chat_message(job):
    token = _acquire_access_token()
    chat_id = quote(job["chatId"], safe="")
    endpoint = f"{GRAPH}/chats/{chat_id}/messages"
    safe_name = html.escape(job["sessionName"])
    safe_url = html.escape(job["feedbackUrl"], quote=True)
    payload = {
        "body": {
            "contentType": "html",
            "content": (
                '<p><at id="0">Everyone</at></p>'
                f"<p>Feedback form for <b>{safe_name}</b> is now available.</p>"
                f'<p><a href="{safe_url}">Submit session feedback</a></p>'
            ),
        },
        "mentions": [
            {
                "id": 0,
                "mentionText": "Everyone",
                "mentioned": {
                    "conversation": {
                        "id": job["chatId"],
                        "displayName": "Everyone",
                        "conversationIdentityType": "chat",
                    }
                },
            }
        ],
    }
    response = requests.post(endpoint, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"}, json=payload, timeout=30)
    if response.status_code != 201:
        raise RuntimeError(f"Microsoft Graph chat message failed ({response.status_code}): {response.text[:1200]}")


def _process_due_jobs():
    now = datetime.now(timezone.utc).isoformat()
    due = []
    for snapshot in _db().collection(JOBS_COLLECTION).where("status", "==", "scheduled").stream():
        job = snapshot.to_dict() or {}
        if (job.get("sendAtUtc") or "") <= now:
            due.append((snapshot.reference, job))
        if len(due) >= 20:
            break
    for ref, job in due:
        current = ref.get().to_dict() or {}
        if current.get("status") != "scheduled":
            continue
        attempts = int(current.get("attempts", 0)) + 1
        ref.update({"status": "processing", "attempts": attempts})
        job.update(current)
        try:
            _send_chat_message(job)
            sent_at = datetime.now(timezone.utc).isoformat()
            ref.update({"status": "sent", "sentAtUtc": sent_at, "lastError": None})
            _db().collection(SESSIONS_COLLECTION).document(job["sessionId"]).set({
                "feedbackDeliveryStatus": "sent",
                "feedbackSentAt": sent_at,
                "feedbackDeliveryError": None,
            }, merge=True)
            print(f"[Feedback Scheduler] Sent feedback link for {job.get('sessionName')} ({job.get('sessionId')})")
        except Exception as exc:
            status = "failed" if attempts >= 3 else "scheduled"
            retry_at = (datetime.now(timezone.utc) + timedelta(minutes=2)).isoformat()
            error_text = str(exc)[:2000]
            ref.update({"status": status, "sendAtUtc": retry_at, "lastError": error_text})
            _db().collection(SESSIONS_COLLECTION).document(job["sessionId"]).set({
                "feedbackDeliveryStatus": status,
                "feedbackDeliveryError": error_text,
            }, merge=True)
            print(f"[Feedback Scheduler] Delivery error for {job.get('sessionId')}: {exc}")


def _worker_loop():
    global _WORKER_STARTED
    try:
        while not _WORKER_STOP.is_set():
            try:
                _process_due_jobs()
            except Exception as exc:
                print("[Feedback Scheduler] Worker loop error:", exc)
            _WORKER_STOP.wait(15)
    finally:
        with _WORKER_LOCK:
            _WORKER_STARTED = False
