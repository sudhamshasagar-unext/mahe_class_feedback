from datetime import datetime, timezone
import csv
import io


def parse_datetime(value):
    if not value:
        return None

    try:
        return datetime.fromisoformat(
            value.replace("Z", "+00:00")
        )
    except Exception:
        return None


def calculate_duration_minutes(intervals):
    total_seconds = 0

    for interval in intervals or []:
        duration = interval.get(
            "durationInSeconds"
        )

        if duration is not None:
            total_seconds += duration

    return round(total_seconds / 60, 2)



def process_attendance_records(
    session,
    meeting,
    attendance_records,
):
    output = []

    session_date = (
        session.get("Session Date")
        or session.get("Date")
        or session.get("sessionDate")
        or ""
    )

    session_name = (
        session.get("Session Name")
        or session.get("Subject")
        or session.get("Session")
        or meeting.get("subject")
        or ""
    )

    meeting_id = meeting.get("id", "")

    for record in attendance_records:

        identity = record.get("identity") or {}
        user = identity.get("user") or {}

        display_name = (
            user.get("displayName")
            or record.get("emailAddress")
            or ""
        )

        email = (
            record.get("emailAddress")
            or user.get("userPrincipalName")
            or ""
        )

        intervals = record.get(
            "attendanceIntervals",
            []
        ) or []

        # Calculate combined attendance duration.
        total_seconds = sum(
            interval.get("durationInSeconds") or 0
            for interval in intervals
        )

        duration_minutes = round(
            total_seconds / 60,
            2
        )

        # Find the earliest join and latest leave.
        join_times = [
            parse_datetime(interval.get("joinDateTime"))
            for interval in intervals
            if interval.get("joinDateTime")
        ]

        leave_times = [
            parse_datetime(interval.get("leaveDateTime"))
            for interval in intervals
            if interval.get("leaveDateTime")
        ]

        join_times = [
            value for value in join_times if value
        ]

        leave_times = [
            value for value in leave_times if value
        ]

        first_join = (
            min(join_times).isoformat()
            if join_times
            else ""
        )

        last_leave = (
            max(leave_times).isoformat()
            if leave_times
            else ""
        )

        # Exactly ONE output row per participant record.
        output.append({
            "Session Date": session_date,
            "Session Name": session_name,
            "Meeting ID": meeting_id,
            "Participant Name": display_name,
            "Email": email,
            "Join Time": first_join,
            "Leave Time": last_leave,
            "Duration (Minutes)": duration_minutes,
            "Attendance Status": (
                "Present"
                if duration_minutes > 0
                else "Absent"
            ),
        })

    return output


def records_to_csv(records):
    headers = [
        "Session Date",
        "Session Name",
        "Meeting ID",
        "Participant Name",
        "Email",
        "Join Time",
        "Leave Time",
        "Duration (Minutes)",
        "Attendance Status",
    ]

    output = io.StringIO()

    writer = csv.DictWriter(
        output,
        fieldnames=headers,
        extrasaction="ignore",
    )

    writer.writeheader()
    writer.writerows(records)

    return output.getvalue()