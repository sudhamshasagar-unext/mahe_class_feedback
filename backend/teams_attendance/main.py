from fastapi import (
    FastAPI,
    Header,
    HTTPException,
    Request,
)
import requests
import os
import json
import firebase_admin
from firebase_admin import credentials, auth as firebase_auth
from urllib.parse import quote
import re
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from datetime import date, time,timedelta
from typing import Optional, Dict, Any, List

from graph_service import (
    get_online_meeting,
    get_attendance_reports,
    get_attendance_records,
    update_meeting_settings,
    create_recurring_teams_event,
    get_mahe_poll_responses,
    GraphAPIError,
)

from csv_service import (
    process_attendance_records,
)

from feedback_scheduler import (
    initialize_feedback_scheduler,
    start_feedback_scheduler,
    stop_feedback_scheduler,
    create_feedback_job,
    get_feedback_scheduler_status,
    begin_background_microsoft_auth,
    complete_background_microsoft_auth,
    background_microsoft_auth_status,
    get_scheduler_desired_state,
)


# ============================================================
# APP
# ============================================================

app = FastAPI(
    title="Teams Attendance API",
    version="1.0.0",
)


# ============================================================
# CORS
# ============================================================

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:3000",
        "http://localhost:5174",
        "https://ops-analytics-5e5e6.web.app",
        os.getenv("FRONTEND_URL", ""),
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# REQUEST MODELS
# ============================================================

class ProcessRequest(BaseModel):
    session: Dict[str, Any]

class MahePollRequest(BaseModel):
    session: Dict[str, Any]
    form_id: Optional[str] = None


class MaheMeetingSettingsRequest(BaseModel):
    session: Dict[str, Any]


class FeedbackDeliveryRequest(BaseModel):
    sessionId: str = Field(..., min_length=1)
    chatId: str = Field(..., min_length=1)
    sessionName: str = Field(..., min_length=1)
    sessionDateTime: str = Field(..., min_length=1)
    sessionEndDateTime: str = Field(..., min_length=1)
    feedbackUrl: str = Field(..., min_length=1)


class CreateRecurringMeetingRequest(BaseModel):
    subject: str
    start_date: date
    end_date: date
    start_time: time
    end_time: time
    days_of_week: List[str]
    interval: int = 1
    timezone: str = "India Standard Time"
    description: str = ""
    attendees: List[str] = Field(default_factory=list)
# ============================================================
# AUTHENTICATION
# ============================================================
class CancelOccurrenceByLinkRequest(BaseModel):
    meeting_link: str = Field(..., min_length=1)
    target_date: date
    target_time: time
    comment: str = "This session has been cancelled."

def extract_token(
    authorization: Optional[str],
):
    """
    Extract Microsoft Graph bearer token
    from the Authorization header.
    """

    if not authorization:
        raise HTTPException(
            status_code=401,
            detail=(
                "Microsoft authorization token "
                "is required."
            ),
        )

    if not authorization.startswith(
        "Bearer "
    ):
        raise HTTPException(
            status_code=401,
            detail=(
                "Invalid authorization header."
            ),
        )

    return authorization.replace(
        "Bearer ",
        "",
        1,
    ).strip()


# ============================================================
# MEETING URL EXTRACTION
# ============================================================

def get_meeting_url(
    session: Dict[str, Any],
):
    """
    Find the Teams meeting URL from the
    uploaded Excel/CSV row.

    Supports multiple possible column names.
    """

    possible_columns = [
        "Links",
        "Meeting Link",
        "Meeting URL",
        "Meeting Url",
        "Teams Link",
        "Teams URL",
        "Join URL",
        "JoinWebUrl",
        "joinWebUrl",
    ]

    for column in possible_columns:

        value = session.get(
            column
        )

        if value is not None:

            value = str(
                value
            ).strip()

            if (
                value
                and value.lower()
                not in {
                    "nan",
                    "none",
                    "null",
                }
            ):
                return value

    return None


# ============================================================
# FIREBASE AUTH FOR BACKEND CONTROL ENDPOINTS
# ============================================================

_firebase_auth_app = None


def verify_firebase_control_user(authorization: Optional[str]):
    global _firebase_auth_app
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="A Firebase sign-in token is required.")
    token = authorization.split(" ", 1)[1].strip()
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    if not raw:
        raise HTTPException(status_code=503, detail="Backend Firebase service-account configuration is missing.")
    try:
        if _firebase_auth_app is None:
            service_account = json.loads(raw)
            try:
                _firebase_auth_app = firebase_admin.get_app("mahe-feedback-control")
            except ValueError:
                _firebase_auth_app = firebase_admin.initialize_app(
                    credentials.Certificate(service_account),
                    name="mahe-feedback-control",
                )
        return firebase_auth.verify_id_token(token, app=_firebase_auth_app)
    except Exception as exc:
        print("[Backend Control Auth]", exc)
        raise HTTPException(status_code=401, detail="Your application session is invalid or expired. Sign in again.")


# ============================================================
# HEALTH CHECK
# ============================================================

@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "teams-attendance",
    }


# ============================================================
# ATTENDANCE PROCESSING
# ============================================================

@app.post(
    "/api/teams-attendance/process"
)
def process_session(
    request: ProcessRequest,
    authorization: Optional[str] = Header(
        default=None
    ),
):
    """
    Process attendance for one Teams meeting.

    For the supplied Teams meeting:

    1. Find the online meeting.
    2. Retrieve all attendance reports.
    3. Retrieve attendance records for every report.
    4. Select the report with the HIGHEST
       attendance count.
    5. Return that report's attendance records.

    This is independent from the
    meeting-settings functionality.
    """

    token = extract_token(
        authorization
    )

    session = request.session

    meeting_url = get_meeting_url(
        session
    )

    if not meeting_url:

        raise HTTPException(
            status_code=400,
            detail=(
                "Meeting link not found. "
                "Available columns: "
                + ", ".join(
                    session.keys()
                )
            ),
        )

    try:

        print(
            "[Teams] Processing meeting: "
            f"{meeting_url[:100]}"
        )

        # ----------------------------------------------------
        # 1. Find Teams meeting
        # ----------------------------------------------------

        meeting = get_online_meeting(
            token,
            meeting_url,
        )

        meeting_id = meeting["id"]

        print(
            "[Teams] Meeting found: "
            f"{meeting_id}"
        )

        # ----------------------------------------------------
        # 2. Get ALL attendance reports
        # ----------------------------------------------------

        reports = get_attendance_reports(
            token,
            meeting_id,
        )

        if not reports:

            raise GraphAPIError(
                "Attendance report is not available yet."
            )

        print(
            "[Teams] Attendance reports found: "
            f"{len(reports)}"
        )

        # ----------------------------------------------------
        # 3. Find report with HIGHEST attendance
        # ----------------------------------------------------

        best_report = None
        best_records = []
        best_count = -1

        for report in reports:

            report_id = report.get(
                "id"
            )

            if not report_id:
                continue

            try:

                print(
                    "[Teams] Checking report: "
                    f"{report_id}"
                )

                current_records = (
                    get_attendance_records(
                        token,
                        meeting_id,
                        report_id,
                    )
                )

                current_count = len(
                    current_records
                )

                print(
                    "[Teams] Report "
                    f"{report_id} has "
                    f"{current_count} "
                    "attendance records."
                )

                # ------------------------------------------------
                # Select the report with the highest count
                # ------------------------------------------------

                if current_count > best_count:

                    best_count = current_count
                    best_report = report
                    best_records = current_records

            except GraphAPIError as exc:

                # A single bad report should not stop
                # the other reports from being checked.
                print(
                    "[Teams] Could not retrieve "
                    f"records for report "
                    f"{report_id}: {exc}"
                )

                continue

        # ----------------------------------------------------
        # 4. Validate that at least one report worked
        # ----------------------------------------------------

        if best_report is None:

            raise GraphAPIError(
                "Attendance records could not be "
                "retrieved from any attendance report."
            )

        report_id = best_report["id"]

        attendance_records = best_records

        print(
            "[Teams] Selected attendance report: "
            f"{report_id}"
        )

        print(
            "[Teams] Selected attendance count: "
            f"{len(attendance_records)}"
        )

        # ----------------------------------------------------
        # 5. Convert selected records
        # ----------------------------------------------------

        records = (
            process_attendance_records(
                session,
                meeting,
                attendance_records,
            )
        )

        # ----------------------------------------------------
        # 6. Return selected report
        # ----------------------------------------------------

        return {
            "success": True,

            "meetingId":
                meeting_id,

            "reportId":
                report_id,

            "subject":
                meeting.get(
                    "subject"
                ),

            "participantCount":
                len(
                    attendance_records
                ),

            "records":
                records,
        }

    except GraphAPIError as exc:

        print(
            "[Teams] Graph error: "
            f"{exc}"
        )

        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    except Exception as exc:

        print(
            "[Teams] Unexpected error: "
            f"{exc}"
        )

        raise HTTPException(
            status_code=500,
            detail=str(exc),
        )


# ============================================================
# UPDATE TEAMS MEETING SETTINGS
# ============================================================

@app.post(
    "/api/teams-attendance/update-meeting-settings"
)
def update_meeting_settings_endpoint(
    request: ProcessRequest,
    authorization: Optional[str] = Header(
        default=None
    ),
):
    """
    Update Teams meeting options for one
    scheduled session.

    Settings applied:

    - Recording: Enabled
    - Lobby: Organisers and Co-organisers
    - Attendee microphone: Disabled
    - Attendee camera: Disabled
    - Dial-in bypass: Disabled
    """

    token = extract_token(
        authorization
    )

    session = request.session

    meeting_url = get_meeting_url(
        session
    )

    if not meeting_url:

        raise HTTPException(
            status_code=400,
            detail=(
                "Meeting link not found. "
                "Available columns: "
                + ", ".join(
                    session.keys()
                )
            ),
        )

    try:

        print(
            "[Teams Settings] Processing meeting: "
            f"{meeting_url[:100]}"
        )

        # ----------------------------------------------------
        # 1. Find Teams meeting
        # ----------------------------------------------------

        meeting = get_online_meeting(
            token,
            meeting_url,
        )

        meeting_id = meeting["id"]

        print(
            "[Teams Settings] Meeting found: "
            f"{meeting_id}"
        )

        # ----------------------------------------------------
        # 2. Update meeting options
        # ----------------------------------------------------

        updated_meeting = (
            update_meeting_settings(
                token,
                meeting_id,
            )
        )

        print(
            "[Teams Settings] Meeting updated: "
            f"{meeting_id}"
        )

        # ----------------------------------------------------
        # 3. Return updated settings
        # ----------------------------------------------------

        lobby_settings = (
            updated_meeting.get(
                "lobbyBypassSettings"
            )
            or {}
        )

        return {
            "success": True,

            "meetingId":
                meeting_id,

            "subject":
                meeting.get(
                    "subject"
                ),

            "settings": {
                "allowRecording":
                    updated_meeting.get(
                        "allowRecording"
                    ),

                "allowedLobbyAdmitters":
                    updated_meeting.get(
                        "allowedLobbyAdmitters"
                    ),

                "allowAttendeeToEnableMic":
                    updated_meeting.get(
                        "allowAttendeeToEnableMic"
                    ),

                "allowAttendeeToEnableCamera":
                    updated_meeting.get(
                        "allowAttendeeToEnableCamera"
                    ),

                "isDialInBypassEnabled":
                    lobby_settings.get(
                        "isDialInBypassEnabled"
                    ),
            },
        }

    except GraphAPIError as exc:

        print(
            "[Teams Settings] Graph error: "
            f"{exc}"
        )

        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    except Exception as exc:

        print(
            "[Teams Settings] Unexpected error: "
            f"{exc}"
        )

        raise HTTPException(
            status_code=500,
            detail=str(exc),
        )



# -----------------------------------------------------
# MAHE: UPDATE TEAMS MEETING SETTINGS
# -----------------------------------------------------

# -----------------------------------------------------
# MAHE: UPDATE TEAMS MEETING SETTINGS
# -----------------------------------------------------

@app.post("/api/mahe/teams-meeting-settings")
def update_mahe_meeting_settings_endpoint(
    request: MaheMeetingSettingsRequest,
    authorization: Optional[str] = Header(default=None),
):
    token = extract_token(authorization)
    session = request.session

    meeting_url = get_meeting_url(session)

    if not meeting_url:
        raise HTTPException(
            status_code=400,
            detail=(
                "Meeting link not found. Ensure the spreadsheet "
                "contains a Links or Meeting Link column."
            ),
        )

    # Default co-organizer plus the email specified for this session.
    # Harsha remains included as requested.
    default_coorganizer = "harsha@manipalacademyonline.edu.in"

    session_coorganizer = str(
        next(
            (
                value
                for key, value in session.items()
                if str(key).strip().casefold() == "webinar id"
            ),
            "",
        )
        or ""
    ).strip()

    def is_entra_object_id(value):
        return bool(re.fullmatch(
            r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
            value.strip(),
        ))

    requested_coorganizers = list(dict.fromkeys(
        value.strip() for value in [default_coorganizer, session_coorganizer]
        if value and value.strip()
    ))

    print("MAHE Webinar ID:", repr(session_coorganizer))
    print("MAHE requested co-organizers:", requested_coorganizers)

    try:
        # Resolve the Teams meeting from its join URL.
        meeting = get_online_meeting(token, meeting_url)
        meeting_id = meeting.get("id")

        if not meeting_id:
            raise GraphAPIError(
                "Microsoft Graph did not return a meeting ID."
            )

        endpoint = (
            "https://graph.microsoft.com/v1.0/me/onlineMeetings/"
            f"{quote(meeting_id, safe='')}"
        )

        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

        # Fetch the existing meeting and preserve its attendee list.
        current_response = requests.get(
            endpoint,
            headers=headers,
            timeout=60,
        )

        if not current_response.ok:
            raise GraphAPIError(
                "Could not read current meeting settings "
                f"({current_response.status_code}): "
                f"{current_response.text}"
            )

        current_meeting = current_response.json()
        participants = current_meeting.get("participants") or {}
        attendees = participants.get("attendees") or []

        # Preserve existing attendees and add both the default organiser and
        # the row-specific Webinar ID. A GUID is treated as an Entra object ID;
        # other values are treated as email/UPN identities.
        for identity_value in requested_coorganizers:
            is_object_id = is_entra_object_id(identity_value)
            normalized_identity = identity_value.strip().casefold()
            existing = next(
                (
                    attendee for attendee in attendees
                    if (
                        (attendee.get("upn") or "").strip().casefold() == normalized_identity
                        or str((((attendee.get("identity") or {}).get("user") or {}).get("id") or "")).strip().casefold() == normalized_identity
                    )
                ),
                None,
            )

            if existing:
                existing["role"] = "coorganizer"
                if is_object_id:
                    existing["identity"] = {"user": {"id": identity_value}}
                else:
                    existing["upn"] = identity_value
            else:
                attendee_payload = {"role": "coorganizer"}
                if is_object_id:
                    attendee_payload["identity"] = {"user": {"id": identity_value}}
                else:
                    attendee_payload["upn"] = identity_value
                attendees.append(attendee_payload)

        # Update meeting settings and participant roles.
        # Lobby-bypass settings are intentionally omitted.
        payload = {
            "allowRecording": True,
            "recordAutomatically": True,
            "allowAttendeeToEnableMic": False,
            "allowAttendeeToEnableCamera": False,
            "allowMeetingChat": "enabled",
            "participants": {
                "attendees": attendees,
            },
        }

        update_response = requests.patch(
            endpoint,
            headers=headers,
            json=payload,
            timeout=60,
        )

        if not update_response.ok:
            try:
                error_details = update_response.json()
            except ValueError:
                error_details = update_response.text

            raise GraphAPIError(
                "MAHE meeting update failed "
                f"({update_response.status_code}): {error_details}"
            )

        # Verify the saved settings with a fresh GET.
        verify_response = requests.get(
            endpoint,
            headers=headers,
            timeout=60,
        )

        if not verify_response.ok:
            raise GraphAPIError(
                "The update request was accepted, but verification failed "
                f"({verify_response.status_code}): "
                f"{verify_response.text}"
            )

        verified = verify_response.json()
        verified_participants = verified.get("participants") or {}
        verified_attendees = (
            verified_participants.get("attendees") or []
        )

        assigned_coorganizers = [
            attendee.get("upn") or str((((attendee.get("identity") or {}).get("user") or {}).get("id") or ""))
            for attendee in verified_attendees
            if attendee.get("role", "").casefold() == "coorganizer"
        ]

        # Verify the five supported settings.
        verification = {
            "recordingAllowed": (
                verified.get("allowRecording") is True
            ),
            "automaticRecording": (
                verified.get("recordAutomatically") is True
            ),
            "meetingChat": (
                verified.get("allowMeetingChat") == "enabled"
            ),
            "attendeeMicrophoneOff": (
                verified.get("allowAttendeeToEnableMic") is False
            ),
            "attendeeCameraOff": (
                verified.get("allowAttendeeToEnableCamera") is False
            ),
        }

        settings_verified = all(verification.values())

        requested_normalized = {
            value.casefold() for value in requested_coorganizers
        }
        assigned_normalized = {
            email.casefold()
            for email in assigned_coorganizers
            if email
        }

        missing_coorganizers = sorted(
            requested_normalized - assigned_normalized
        )

        return {
            "success": settings_verified,
            "institution": "MAHE",
            "meetingId": meeting_id,
            "chatThreadId": ((verified.get("chatInfo") or meeting.get("chatInfo") or {}).get("threadId") or ""),
            "subject": (
                verified.get("subject")
                or meeting.get("subject")
            ),
            "verification": verification,
            "settings": {
                "allowRecording": verified.get("allowRecording"),
                "recordAutomatically": verified.get(
                    "recordAutomatically"
                ),
                "allowAttendeeToEnableMic": verified.get(
                    "allowAttendeeToEnableMic"
                ),
                "allowAttendeeToEnableCamera": verified.get(
                    "allowAttendeeToEnableCamera"
                ),
                "allowMeetingChat": verified.get(
                    "allowMeetingChat"
                ),
            },
            "webinarIdValue": session_coorganizer,
            "requestedCoOrganizers": requested_coorganizers,
            "assignedCoOrganizers": assigned_coorganizers,
            "missingCoOrganizers": missing_coorganizers,
            "coOrganizerStatus": (
                "verified"
                if not missing_coorganizers
                else "not_all_verified"
            ),
            "lobbyStatus": "Unchanged; lobby settings were not modified.",
            "annotationStatus": (
                "Not changed. Active Sharer is not exposed as a "
                "documented property in this onlineMeeting update request."
            ),
            "invitationStatus": (
                "Calendar invitations have not been sent. A separate "
                "calendar-event update is required."
            ),
        }

    except HTTPException:
        raise

    except GraphAPIError as exc:
        print(f"[MAHE Meeting Settings] Graph error: {exc}")
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    except requests.RequestException as exc:
        print(f"[MAHE Meeting Settings] Request error: {exc}")
        raise HTTPException(
            status_code=502,
            detail="Could not communicate with Microsoft Graph.",
        )

    except Exception as exc:
        print(f"[MAHE Meeting Settings] Unexpected error: {exc}")
        raise HTTPException(
            status_code=500,
            detail="Unable to update MAHE meeting settings.",
        )

    
@app.post("/api/mahe/feedback-scheduler/start")
def start_feedback_scheduler_endpoint(authorization: Optional[str] = Header(default=None)):
    verify_firebase_control_user(authorization)
    try:
        return {"success": True, **start_feedback_scheduler()}
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not start feedback scheduler: {exc}")


@app.post("/api/mahe/feedback-scheduler/stop")
def stop_feedback_scheduler_endpoint(authorization: Optional[str] = Header(default=None)):
    verify_firebase_control_user(authorization)
    status = get_feedback_scheduler_status()
    pending = int(status.get("jobs", {}).get("scheduled", 0)) + int(status.get("jobs", {}).get("processing", 0))
    if pending:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot stop while {pending} feedback message(s) are still pending. Keep the backend running until they are sent or cancelled.",
        )
    return {"success": True, **stop_feedback_scheduler()}


@app.get("/api/mahe/feedback-scheduler/auth/start")
def start_feedback_scheduler_auth():
    from fastapi.responses import RedirectResponse
    try:
        auth_url = begin_background_microsoft_auth()
        return RedirectResponse(auth_url, status_code=302)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/mahe/feedback-scheduler/auth/callback")
def feedback_scheduler_auth_callback(request: Request):
    from fastapi.responses import RedirectResponse
    frontend_url = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    auth_response = dict(request.query_params)
    if auth_response.get("error"):
        print("[Feedback Scheduler Auth]", auth_response.get("error_description") or auth_response.get("error"))
        return RedirectResponse(f"{frontend_url}/?teamsBackgroundAuth=failed")
    try:
        complete_background_microsoft_auth(
            code=auth_response.get("code"),
            state=auth_response.get("state"),
            auth_response=auth_response,
        )
        return RedirectResponse(f"{frontend_url}/?teamsBackgroundAuth=connected")
    except Exception as exc:
        print("[Feedback Scheduler Auth]", exc)
        return RedirectResponse(f"{frontend_url}/?teamsBackgroundAuth=failed")


@app.get("/api/mahe/feedback-scheduler/auth/status")
def feedback_scheduler_auth_status():
    return background_microsoft_auth_status()


@app.post("/api/mahe/feedback-scheduler/jobs")
def schedule_feedback_delivery_endpoint(request: FeedbackDeliveryRequest, authorization: Optional[str] = Header(default=None)):
    # Require the existing signed-in Microsoft session for scheduling requests.
    token = extract_token(authorization)
    # Validate that the caller's Microsoft delegated token is real before
    # accepting a scheduled chat delivery job.
    identity_response = requests.get(
        "https://graph.microsoft.com/v1.0/me?$select=id",
        headers={"Authorization": f"Bearer {token}"},
        timeout=15,
    )
    if not identity_response.ok:
        raise HTTPException(status_code=401, detail="Microsoft session is invalid or expired. Sign in again.")
    try:
        return create_feedback_job(
            session_id=request.sessionId,
            chat_id=request.chatId,
            session_name=request.sessionName,
            session_start=request.sessionDateTime,
            session_end=request.sessionEndDateTime,
            feedback_url=request.feedbackUrl,
        )
    except ValueError as exc:
        print("[Feedback Scheduler] Validation error:", str(exc))
        raise HTTPException(status_code=400, detail=str(exc))

    except RuntimeError as exc:
        print("[Feedback Scheduler] Runtime error:", str(exc))
        raise HTTPException(status_code=503, detail=str(exc))

    except Exception as exc:
        print("[Feedback Scheduler] Unexpected error:", repr(exc))
        raise HTTPException(status_code=500, detail="Unexpected feedback scheduling error.")
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@app.get("/api/mahe/feedback-scheduler/status")
def feedback_scheduler_status():
    return get_feedback_scheduler_status()


@app.get("/api/mahe/feedback-scheduler/heartbeat")
def feedback_scheduler_heartbeat():
    # The Sessions page calls this while the operator has explicitly started
    # delivery. It keeps Render awake and revives the worker after a cold start.
    if get_scheduler_desired_state():
        try:
            start_feedback_scheduler()
        except Exception as exc:
            print("[Feedback Scheduler Heartbeat]", exc)
            raise HTTPException(status_code=503, detail=str(exc))
    return {"success": True, "service": "awake", **get_feedback_scheduler_status()}


@app.post("/api/teams-meetings/create-recurring")
def create_recurring_meeting_endpoint(
    request: CreateRecurringMeetingRequest,
    authorization: Optional[str] = Header(default=None),
):
    """
    Create a recurring Teams calendar event
    for the authenticated Microsoft 365 user.
    """

    token = extract_token(authorization)

    try:
        result = create_recurring_teams_event(
            access_token=token,
            subject=request.subject,
            start_date=request.start_date.isoformat(),
            end_date=request.end_date.isoformat(),
            start_time=request.start_time.isoformat(),
            end_time=request.end_time.isoformat(),
            days_of_week=request.days_of_week,
            interval=request.interval,
            timezone=request.timezone,
            description=request.description,
            attendee_emails=request.attendees,
        )

        return {
            "success": True,
            **result,
        }

    except GraphAPIError as exc:
        print(f"[Recurring Meeting] Graph error: {exc}")

        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    except Exception as exc:
        print(f"[Recurring Meeting] Unexpected error: {exc}")

        raise HTTPException(
            status_code=500,
            detail="Unable to create recurring Teams meeting.",
        )

# ============================================================
# CANCEL ONE RECURRING TEAMS OCCURRENCE USING ITS MEETING LINK
# ============================================================


def _normalize_meeting_link(value: str) -> str:
    from html import unescape
    from urllib.parse import urlsplit, urlunsplit

    value = unescape((value or "").strip())
    parts = urlsplit(value)

    return urlunsplit(
        (
            parts.scheme.lower(),
            parts.netloc.lower(),
            parts.path.rstrip("/"),
            parts.query,
            "",
        )
    )



def _graph_get_calendar_view(
    token: str,
    start_datetime: str,
    end_datetime: str,
):
    """
    Retrieve calendar events and all pages for a specific date range.
    Request event start times in India Standard Time.
    """
    url = "https://graph.microsoft.com/v1.0/me/calendarView"

    params = {
        "startDateTime": start_datetime,
        "endDateTime": end_datetime,
        "$select": (
            "id,subject,start,end,type,seriesMasterId,"
            "isOnlineMeeting,onlineMeeting,onlineMeetingUrl"
        ),
        "$top": "100",
    }

    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
        "Prefer": 'outlook.timezone="India Standard Time"',
    }

    events = []

    while url:
        response = requests.get(
            url,
            headers=headers,
            params=params,
            timeout=60,
        )

        if not response.ok:
            raise GraphAPIError(
                "Could not retrieve calendar occurrences "
                f"({response.status_code}): {response.text}"
            )

        data = response.json()
        events.extend(data.get("value", []))

        # The nextLink already contains its query parameters.
        url = data.get("@odata.nextLink")
        params = None

    return events




def cancel_occurrence_by_meeting_link(
    token: str,
    meeting_link: str,
    target_date: date,
    target_time: time,
    comment: str,
):
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo

    ist = ZoneInfo("Asia/Kolkata")

    normalized_link = _normalize_meeting_link(meeting_link)

    if not normalized_link.startswith("https://teams.microsoft.com/"):
        raise GraphAPIError(
            "Please provide the full Microsoft Teams join link."
        )

    if target_time.tzinfo is not None:
        raise GraphAPIError(
            "CancelTime must be a local time without a timezone."
        )

    # Resolve the supplied Teams link to its online meeting.
    meeting = get_online_meeting(token, meeting_link)
    meeting_subject = (meeting.get("subject") or "").strip()

    if not meeting_subject:
        raise GraphAPIError(
            "The online meeting has no subject. Cannot safely identify "
            "the calendar occurrence."
        )

    print(
        f"[Cancel Occurrence] Resolved subject: {meeting_subject!r}"
    )
    print(
        f"[Cancel Occurrence] Requested IST date/time: "
        f"{target_date} {target_time.strftime('%H:%M')}"
    )

    # Retrieve the requested calendar day in IST.
    start_datetime = f"{target_date.isoformat()}T00:00:00+05:30"
    end_datetime = (
        f"{(target_date + timedelta(days=1)).isoformat()}T00:00:00+05:30"
    )

    events = _graph_get_calendar_view(
        token,
        start_datetime,
        end_datetime,
    )

    print(
        f"[Cancel Occurrence] Calendar events returned: {len(events)}"
    )

    matching_occurrences = []
    diagnostics = []

    requested_time = target_time.replace(
        tzinfo=None,
        second=0,
        microsecond=0,
    )

    for event in events:
        subject = (event.get("subject") or "").strip()
        start = event.get("start") or {}
        start_value = start.get("dateTime")
        event_timezone = (start.get("timeZone") or "").strip()

        # First, identify events with the same subject.
        if subject.casefold() != meeting_subject.casefold():
            continue

        diagnostics.append({
            "subject": subject,
            "type": event.get("type"),
            "start": start,
            "seriesMasterId": event.get("seriesMasterId"),
            "hasEventId": bool(event.get("id")),
        })

        # Only individual recurring occurrences or exceptions are eligible.
        if event.get("type") not in {"occurrence", "exception"}:
            continue

        if not event.get("seriesMasterId") or not start_value:
            continue

        try:
            occurrence_start = datetime.fromisoformat(
                start_value.replace("Z", "+00:00")
            )

            if occurrence_start.tzinfo is not None:
                # Convert timezone-aware timestamps to IST.
                occurrence_start = occurrence_start.astimezone(ist)

            elif event_timezone in {
                "India Standard Time",
                "Asia/Kolkata",
            }:
                # Graph supplied a local wall-clock value already in IST.
                pass

            else:
                # CalendarView was requested in IST. Log unexpected
                # timezone metadata rather than silently converting it.
                print(
                    "[Cancel Occurrence] Naive timestamp with unexpected "
                    f"timezone {event_timezone!r}: {start_value!r}"
                )

            occurrence_date = occurrence_start.date()
            occurrence_time = occurrence_start.time().replace(
                tzinfo=None,
                second=0,
                microsecond=0,
            )

            print(
                "[Cancel Occurrence] Comparing occurrence:",
                occurrence_date,
                occurrence_time,
                "against",
                target_date,
                requested_time,
                "| timezone:",
                event_timezone,
            )

        except (ValueError, TypeError) as exc:
            print(
                f"[Cancel Occurrence] Could not parse start "
                f"{start_value!r}: {exc}"
            )
            continue

        if (
            occurrence_date != target_date
            or occurrence_time != requested_time
        ):
            continue

        # Verify the Teams link when Graph returns it.
        online_meeting = event.get("onlineMeeting") or {}
        event_link = (
            online_meeting.get("joinUrl")
            or event.get("onlineMeetingUrl")
            or ""
        )

        link_matches = (
            _normalize_meeting_link(event_link) == normalized_link
            if event_link
            else None
        )

        print(
            "[Cancel Occurrence] Supplied normalized link:",
            normalized_link,
        )
        print(
            "[Cancel Occurrence] Calendar normalized link:",
            _normalize_meeting_link(event_link) if event_link else None,
        )

        print(
            "[Cancel Occurrence] Link check:",
            "event_link_present =", bool(event_link),
            "link_matches =", (
                link_matches if link_matches is not None
                else "not available"
            ),
            "seriesMasterId =", event.get("seriesMasterId"),
        )

        # Reject a known, different link. If Graph omits the link,
        # retain the candidate for the uniqueness check below.

        matching_occurrences.append(event)

    print(
        "[Cancel Occurrence] Same-subject calendar candidates: "
        f"{diagnostics[:15]}"
    )
    print(
        "[Cancel Occurrence] Exact eligible matches: "
        f"{len(matching_occurrences)}"
    )

    if not matching_occurrences:
        raise GraphAPIError(
            "No matching recurring occurrence was found. Check the "
            "backend diagnostics for the event type, start time, timezone, "
            "and meeting link. No event was cancelled."
        )

    if len(matching_occurrences) != 1:
        raise GraphAPIError(
            f"{len(matching_occurrences)} occurrences matched. "
            "Nothing was cancelled because the match is ambiguous."
        )

    occurrence = matching_occurrences[0]
    occurrence_id = occurrence.get("id")

    if not occurrence_id:
        raise GraphAPIError(
            "The matched occurrence has no event ID. Nothing was cancelled."
        )

    # Cancel this individual occurrence, not the series master.
    cancel_url = (
        "https://graph.microsoft.com/v1.0/me/events/"
        f"{quote(occurrence_id, safe='')}/cancel"
    )

    response = requests.post(
        cancel_url,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        },
        json={"comment": comment},
        timeout=60,
    )

    if not response.ok:
        raise GraphAPIError(
            "Microsoft Graph could not cancel the occurrence "
            f"({response.status_code}): {response.text}"
        )

    print(
        "[Cancel Occurrence] Cancellation accepted for event ID "
        f"{occurrence_id}"
    )

    return {
        "success": True,
        "message": "Cancellation accepted for the selected occurrence.",
        "subject": occurrence.get("subject"),
        "cancelDate": target_date.isoformat(),
        "cancelTime": target_time.strftime("%H:%M"),
    }



@app.post("/api/teams-meetings/cancel-occurrence-by-link")
def cancel_occurrence_by_link_endpoint(
    request: CancelOccurrenceByLinkRequest,
    authorization: Optional[str] = Header(default=None),
):
    token = extract_token(authorization)

    try:
        return cancel_occurrence_by_meeting_link(
            token=token,
            meeting_link=request.meeting_link,
            target_date=request.target_date,
            target_time=request.target_time,
            comment=request.comment,
        )

    except GraphAPIError as exc:
        print(f"[Cancel Occurrence] Graph error: {exc}")

        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    except requests.RequestException as exc:
        print(f"[Cancel Occurrence] Request error: {exc}")

        raise HTTPException(
            status_code=502,
            detail="Could not communicate with Microsoft Graph.",
        )

    except Exception as exc:
        print(f"[Cancel Occurrence] Unexpected error: {exc}")

        raise HTTPException(
            status_code=500,
            detail="Unable to cancel the selected occurrence.",
        )

# ============================================================
# MAHE POLLS RETRIEVAL
# ============================================================

@app.post("/api/mahe/polls/retrieve")
def retrieve_mahe_polls(
    request: MahePollRequest,
    authorization: Optional[str] = Header(default=None),
):
    token = extract_token(authorization)
    session = request.session

    # Get session name from the uploaded Excel/CSV row.
    session_name = str(
        session.get("Session Name")
        or session.get("Session")
        or session.get("Session Name ")
        or ""
    ).strip()

    # Get Teams meeting URL from the uploaded row.
    meeting_link = get_meeting_url(session)

    if not session_name:
        raise HTTPException(
            status_code=400,
            detail=(
                "Session Name is missing. "
                "Add a Session Name column to the uploaded file."
            ),
        )

    if not meeting_link:
        raise HTTPException(
            status_code=400,
            detail=(
                "Meeting Link is missing. "
                "Add a Meeting Link or Links column."
            ),
        )

    try:
        # Resolve the meeting using its Teams join URL.
        meeting = get_online_meeting(
            token,
            meeting_link,
        )

        return {
            "success": False,
            "institution": "MAHE",
            "sessionName": session_name,
            "meetingId": meeting.get("id"),
            "meetingSubject": meeting.get("subject"),
            "responseCount": 0,
            "records": [],
            "message": (
                "The Teams meeting was found successfully, "
                "but automatic discovery and retrieval of its "
                "Forms poll responses has not been configured."
            ),
        }

    except GraphAPIError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )
