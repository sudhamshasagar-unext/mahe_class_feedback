import requests
from datetime import datetime, timedelta, timezone
from urllib.parse import quote


GRAPH_BASE_URL = "https://graph.microsoft.com/v1.0"


class GraphAPIError(Exception):
    pass


# ============================================================
# Common GET
# ============================================================

def graph_get(
    access_token: str,
    endpoint: str,
    params=None,
):
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
    }

    response = requests.get(
        f"{GRAPH_BASE_URL}{endpoint}",
        headers=headers,
        params=params,
        timeout=60,
    )

    if not response.ok:
        try:
            error_data = response.json()
        except Exception:
            error_data = response.text

        raise GraphAPIError(
            f"Microsoft Graph error "
            f"{response.status_code}: "
            f"{error_data}"
        )

    return response.json()


# ============================================================
# Find Teams Online Meeting
# ============================================================


# ============================================================
# Find Teams Online Meeting
# ============================================================





def get_online_meeting(
    access_token: str,
    meeting_url: str,
):
    """Find a Teams online meeting by its exact join URL."""

    if not isinstance(meeting_url, str) or not meeting_url.strip():
        raise GraphAPIError("Teams meeting URL is empty.")

    meeting_url = meeting_url.strip()

    if not meeting_url.startswith("https://"):
        raise GraphAPIError(
            "The meeting link must be a complete HTTPS URL."
        )

    # Escape apostrophes for the OData string literal.
    escaped_url = meeting_url.replace("'", "''")

    # Pass the raw OData filter to requests.
    # requests handles HTTP query-parameter encoding.
    data = graph_get(
        access_token,
        "/me/onlineMeetings",
        params={
            "$filter": f"JoinWebUrl eq '{escaped_url}'"
        },
    )

    meetings = data.get("value", [])

    if not meetings:
        raise GraphAPIError(
            "No matching Teams meeting was found. "
            "Verify the join URL and the signed-in account's access."
        )

    return meetings[0]


def get_attendance_reports(
    access_token: str,
    meeting_id: str,
):
    endpoint = (
        f"/me/onlineMeetings/"
        f"{meeting_id}/attendanceReports"
    )

    data = graph_get(
        access_token,
        endpoint,
    )

    return data.get(
        "value",
        [],
    )


# ============================================================
# Attendance Records
# ============================================================

def get_attendance_records(
    access_token: str,
    meeting_id: str,
    report_id: str,
):
    endpoint = (
        f"/me/onlineMeetings/"
        f"{meeting_id}/attendanceReports/"
        f"{report_id}/attendanceRecords"
    )

    records = []

    data = graph_get(
        access_token,
        endpoint,
    )

    records.extend(
        data.get(
            "value",
            [],
        )
    )

    # --------------------------------------------------------
    # Handle pagination
    # --------------------------------------------------------

    while data.get(
        "@odata.nextLink"
    ):
        next_url = data[
            "@odata.nextLink"
        ]

        headers = {
            "Authorization":
                f"Bearer {access_token}",

            "Accept":
                "application/json",
        }

        response = requests.get(
            next_url,
            headers=headers,
            timeout=60,
        )

        if not response.ok:
            raise GraphAPIError(
                "Failed to retrieve "
                "paginated attendance records: "
                f"{response.status_code} "
                f"{response.text}"
            )

        data = response.json()

        records.extend(
            data.get(
                "value",
                []
            )
        )

    return records


# ============================================================
# UPDATE TEAMS MEETING SETTINGS
# ============================================================

# ============================================================
# UPDATE TEAMS MEETING SETTINGS
# ============================================================

def update_meeting_settings(
    access_token: str,
    meeting_id: str,
):
    """
    Updates Teams online meeting options.

    Applied settings:

    - Recording: Enabled
    - Transcription: Enabled
    - Automatic recording: Enabled
    - Who can admit from lobby:
        Organizers and Co-organizers
    - Who can bypass lobby:
        Organizer (Graph-supported value)
    - Attendee microphone: Disabled
    - Attendee camera: Disabled
    - Dial-in bypass: Disabled
    """

    if not meeting_id:
        raise GraphAPIError(
            "Meeting ID is required."
        )

    endpoint = (
        f"{GRAPH_BASE_URL}"
        f"/me/onlineMeetings/"
        f"{meeting_id}"
    )

    headers = {
        "Authorization":
            f"Bearer {access_token}",

        "Accept":
            "application/json",

        "Content-Type":
            "application/json",
    }

    payload = {

        # ----------------------------------------------------
        # Recording & Transcription
        # ----------------------------------------------------

        "allowRecording": True,

        "allowTranscription": True,

        "recordAutomatically": True,


        # ----------------------------------------------------
        # WHO CAN ADMIT FROM LOBBY
        # ----------------------------------------------------
        #
        # This is NOT the same as who can bypass.
        #
        # Organizers + Co-organizers can admit
        # people who are waiting in the lobby.
        #

        "allowedLobbyAdmitters":
            "organizerAndCoOrganizers",


        # ----------------------------------------------------
        # WHO CAN BYPASS LOBBY
        # ----------------------------------------------------
        #
        # Graph currently supports "organizer"
        # but does not expose an
        # "organizerAndCoOrganizers" enum.
        #

        "lobbyBypassSettings": {

            "scope":
                "organizer",

            # Dial-in callers cannot bypass lobby
            "isDialInBypassEnabled":
                False,
        },


        # ----------------------------------------------------
        # ATTENDEE MICROPHONE
        # ----------------------------------------------------

        "allowAttendeeToEnableMic":
            False,


        # ----------------------------------------------------
        # ATTENDEE CAMERA
        # ----------------------------------------------------

        "allowAttendeeToEnableCamera":
            False,
    }

    print(
        "[Teams Settings] PATCH payload:"
    )

    print(payload)

    response = requests.patch(
        endpoint,
        headers=headers,
        json=payload,
        timeout=60,
    )

    if not response.ok:

        try:
            error_data = response.json()

        except Exception:
            error_data = response.text

        raise GraphAPIError(
            "Microsoft Graph meeting update "
            f"failed {response.status_code}: "
            f"{error_data}"
        )

    return response.json()



# ============================================================
# CREATE RECURRING TEAMS CALENDAR EVENT
# ============================================================

def create_recurring_teams_event(
    access_token: str,
    subject: str,
    start_date: str,
    end_date: str,
    start_time: str,
    end_time: str,
    days_of_week: list,
    interval: int = 1,
    timezone: str = "India Standard Time",
    description: str = "",
    attendee_emails: list = None,
):
    """
    Creates one recurring Outlook calendar event
    with Microsoft Teams online meeting enabled.

    The recurring series is represented by one
    calendar event with a recurrence rule.
    """

    if not subject.strip():
        raise GraphAPIError("Meeting subject is required.")

    if not days_of_week:
        raise GraphAPIError(
            "Select at least one recurrence day."
        )

    if interval < 1:
        raise GraphAPIError(
            "Recurrence interval must be at least 1."
        )

    valid_days = {
        "monday": "Monday",
        "tuesday": "Tuesday",
        "wednesday": "Wednesday",
        "thursday": "Thursday",
        "friday": "Friday",
        "saturday": "Saturday",
        "sunday": "Sunday",
    }

    normalized_days = []

    for day in days_of_week:
        normalized = valid_days.get(
            str(day).strip().lower()
        )

        if not normalized:
            raise GraphAPIError(
                f"Invalid recurrence day: {day}"
            )

        if normalized not in normalized_days:
            normalized_days.append(normalized)

    # Validate dates and times before creating anything.
    from datetime import date, time

    try:
        parsed_start_date = date.fromisoformat(start_date)
        parsed_end_date = date.fromisoformat(end_date)
        parsed_start_time = time.fromisoformat(start_time)
        parsed_end_time = time.fromisoformat(end_time)
    except ValueError as exc:
        raise GraphAPIError(
            f"Invalid date or time: {exc}"
        )

    if parsed_end_date < parsed_start_date:
        raise GraphAPIError(
            "End date cannot be earlier than start date."
        )

    if parsed_end_time <= parsed_start_time:
        raise GraphAPIError(
            "End time must be later than start time."
        )

    if parsed_start_date < date.today():
        raise GraphAPIError(
            "Start date must not be in the past."
        )
    
    attendee_emails = attendee_emails or []

    cleaned_emails = list(
        dict.fromkeys(
            email.strip()
            for email in attendee_emails
            if isinstance(email, str) and email.strip()
        )
    )

    attendees_payload = [
        {
            "emailAddress": {
                "address": email,
            },
            "type": "required",
        }
        for email in cleaned_emails
    ]

    payload = {
        "subject": subject.strip(),

        "body": {
            "contentType": "text",
            "content": description,
        },
        "attendees": attendees_payload,

        "start": {
            "dateTime": (
                f"{start_date}T{start_time}"
            ),
            "timeZone": timezone,
        },

        "end": {
            "dateTime": (
                f"{start_date}T{end_time}"
            ),
            "timeZone": timezone,
        },

        "isOnlineMeeting": True,
        "onlineMeetingProvider": "teamsForBusiness",

        "recurrence": {
            "pattern": {
                "type": "weekly",
                "interval": interval,
                "daysOfWeek": normalized_days,
                "firstDayOfWeek": "Monday",
            },

            "range": {
                "type": "endDate",
                "startDate": start_date,
                "endDate": end_date,
                "recurrenceTimeZone": timezone,
            },
        },
    }

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }

    response = requests.post(
        f"{GRAPH_BASE_URL}/me/events",
        headers=headers,
        json=payload,
        timeout=60,
    )

    if not response.ok:
        try:
            error_data = response.json()
        except Exception:
            error_data = response.text

        raise GraphAPIError(
            "Failed to create recurring Teams event "
            f"({response.status_code}): {error_data}"
        )

    event = response.json()

    # Retrieve online meeting details if they were
    # not included in the creation response.
    online_meeting = event.get("onlineMeeting") or {}

    if not online_meeting.get("joinUrl") and event.get("id"):
        try:
            details = graph_get(
                access_token,
                f"/me/events/{event['id']}",
                params={
                    "$select": (
                        "id,subject,webLink,start,end,"
                        "isOnlineMeeting,onlineMeetingProvider,"
                        "onlineMeeting,recurrence"
                    )
                },
            )

            event.update(details)
            online_meeting = event.get("onlineMeeting") or {}

        except GraphAPIError:
            # The event may have been created even if
            # the follow-up lookup fails.
            pass

    return {
        "eventId": event.get("id"),
        "subject": event.get("subject"),
        "joinUrl": online_meeting.get("joinUrl"),
        "calendarUrl": event.get("webLink"),
        "start": event.get("start"),
        "end": event.get("end"),
        "recurrence": event.get("recurrence"),
        "isOnlineMeeting": event.get("isOnlineMeeting"),
    }


def cancel_recurring_occurrence(
    access_token: str,
    series_event_id: str,
    target_date: str,
    target_time: str,
    comment: str = "This session has been cancelled.",
):
    """
    Cancel one occurrence of a recurring Teams calendar event.
    The other occurrences in the series remain scheduled.
    """

    if not series_event_id:
        raise GraphAPIError("Recurring series event ID is required.")

    try:
        requested_date = datetime.strptime(
            target_date, "%Y-%m-%d"
        ).date()

        requested_time = datetime.strptime(
            target_time, "%H:%M"
        ).time()

    except ValueError:
        raise GraphAPIError(
            "Use date format YYYY-MM-DD and time format HH:MM (24-hour)."
        )

    # Build a one-day window in India Standard Time (UTC+05:30).
    ist = timezone(timedelta(hours=5, minutes=30))

    window_start = datetime.combine(
        requested_date, datetime.min.time(), tzinfo=ist
    )
    window_end = window_start + timedelta(days=1)

    instances = graph_get(
        access_token,
        f"/me/events/{series_event_id}/instances",
        params={
            "startDateTime": window_start.isoformat(),
            "endDateTime": window_end.isoformat(),
            "$select": "id,subject,start,end,type,seriesMasterId",
            "$top": 100,
        },
    ).get("value", [])

    target_start = (
        f"{requested_date.isoformat()}T"
        f"{requested_time.strftime('%H:%M')}"
    )

    matches = []

    for occurrence in instances:
        start = occurrence.get("start") or {}
        occurrence_start = str(start.get("dateTime", ""))

        # Match the exact local calendar date and start time.
        if occurrence_start[:16] == target_start:
            matches.append(occurrence)

    if not matches:
        raise GraphAPIError(
            "No occurrence was found at that date and time. "
            "Check the date, time, and recurring series event ID."
        )

    if len(matches) > 1:
        raise GraphAPIError(
            "More than one occurrence matched. "
            "Cancellation stopped to prevent deleting the wrong session."
        )

    occurrence = matches[0]
    occurrence_id = occurrence.get("id")

    if not occurrence_id:
        raise GraphAPIError(
            "Microsoft Graph did not return an occurrence ID."
        )

    response = requests.post(
        f"{GRAPH_BASE_URL}/me/events/{occurrence_id}/cancel",
        headers={
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        },
        json={"comment": comment},
        timeout=60,
    )

    if response.status_code != 202 and not response.ok:
        try:
            error_data = response.json()
        except Exception:
            error_data = response.text

        raise GraphAPIError(
            f"Occurrence cancellation failed "
            f"({response.status_code}): {error_data}"
        )

    return {
        "success": True,
        "seriesEventId": series_event_id,
        "occurrenceEventId": occurrence_id,
        "subject": occurrence.get("subject"),
        "date": requested_date.isoformat(),
        "startTime": requested_time.strftime("%H:%M"),
        "message": "The selected occurrence cancellation was accepted.",
    }



# ============================================================
# MAHE POLLS RETRIEVAL
# ============================================================

def get_mahe_poll_responses(
    access_token: str,
    form_id: str,
):
    """
    Retrieve responses for a Microsoft Form.

    IMPORTANT:
    form_id must identify the actual Microsoft Form.
    A Teams meeting URL or onlineMeeting ID is NOT a form ID.

    Microsoft Graph does not provide a generally available
    Forms response-list endpoint for this workflow.

    Connect an approved Forms response provider here before
    enabling actual response retrieval.
    """

    if not form_id or not form_id.strip():
        raise GraphAPIError(
            "A Microsoft Forms ID is required."
        )

    raise GraphAPIError(
        "Forms response retrieval is not configured. "
        "Configure an authorized Microsoft Forms response "
        "provider before retrieving poll submissions."
    )