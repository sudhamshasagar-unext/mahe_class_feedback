
const API_BASE_URL = (
  import.meta.env.VITE_TEAMS_ATTENDANCE_API_URL ||
  "https://mahe-class-feedback.onrender.com"
).replace(/\/+$/, "");

// -----------------------------------------------------
// HELPERS
// -----------------------------------------------------

function getSessionSubject(session) {
  return (
    session?.Subject ||
    session?.["Session Name"] ||
    session?.Session ||
    session?.Course ||
    session?.["Course Name"] ||
    ""
  );
}

function getResponseMessage(data, fallback) {
  if (typeof data?.detail === "string") return data.detail;
  if (typeof data?.message === "string") return data.message;

  if (Array.isArray(data?.detail)) {
    return data.detail
      .map((item) => item.msg || JSON.stringify(item))
      .join("; ");
  }

  return fallback;
}

function normalizeCoOrganizerEmails(value) {
  if (Array.isArray(value)) {
    return value.join(", ");
  }

  return typeof value === "string" ? value : "";
}

// -----------------------------------------------------
// UPDATE ONE MAHE MEETING
// -----------------------------------------------------

async function updateSingleMaheMeeting(
  accessToken,
  session,
  sessionIndex,
  totalSessions
) {
  const subject = getSessionSubject(session);

  try {
    const response = await fetch(
      `${API_BASE_URL}/api/mahe/teams-meeting-settings`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ session }),
      }
    );

    const responseText = await response.text();

    let data = {};

    if (responseText) {
      try {
        data = JSON.parse(responseText);
      } catch {
        data = { detail: responseText };
      }
    }

    if (!response.ok) {
      throw new Error(
        getResponseMessage(
          data,
          `MAHE backend returned HTTP ${response.status}.`
        )
      );
    }

    // Accommodate either camelCase or snake_case backend response keys.
    const coOrganizerEmails = normalizeCoOrganizerEmails(
      data.coOrganizerEmails ?? data.co_organizer_emails
    );

    const coOrganizerStatus =
      data.coOrganizerStatus ??
      data.co_organizer_status ??
      "";

    const annotationStatus =
      data.annotationStatus ??
      data.annotation_status ??
      "";

    return {
      success: data.success !== false,
      sessionIndex,
      totalSessions,
      subject:
        data.subject || subject || `Session ${sessionIndex}`,
      meetingId: data.meetingId ?? data.meeting_id ?? "",
      chatThreadId: data.chatThreadId ?? data.chat_thread_id ?? "",
      settings: data.settings || {},
      verification: data.verification || {},
      requestedCoOrganizers: data.requestedCoOrganizers || [],
      assignedCoOrganizers: data.assignedCoOrganizers || [],
      missingCoOrganizers: data.missingCoOrganizers || [],
      lobbyStatus: data.lobbyStatus || "",
      invitationStatus: data.invitationStatus || "",
      coOrganizerEmails,
      coOrganizerStatus,
      annotationStatus,
      session,
      error:
        data.success === false
          ? getResponseMessage(
              data,
              "The backend reported that this meeting was not updated."
            )
          : null,
    };
  } catch (error) {
    console.error(
      `[MAHE Meeting Settings] Session ${sessionIndex} failed:`,
      error
    );

    let message = error?.message || "Unknown error.";

    if (
      error instanceof TypeError &&
      error.message === "Failed to fetch"
    ) {
      message =
        `Cannot connect to the MAHE Teams Attendance backend at ${API_BASE_URL}. ` +
        "Check that the backend is running and that its CORS settings allow the frontend origin.";
    }

    return {
      success: false,
      sessionIndex,
      totalSessions,
      subject: subject || `Session ${sessionIndex}`,
      meetingId: "",
      chatThreadId: "",
      settings: {},
      verification: {},
      requestedCoOrganizers: [],
      assignedCoOrganizers: [],
      missingCoOrganizers: [],
      lobbyStatus: "",
      invitationStatus: "",
      coOrganizerEmails: "",
      coOrganizerStatus: "",
      annotationStatus: "",
      session,
      error: message,
    };
  }
}

// -----------------------------------------------------
// UPDATE MAHE MEETINGS SEQUENTIALLY
// -----------------------------------------------------

export async function updateMaheMeetingSettings(
  accessToken,
  sessions,
  onProgress,
  onSessionComplete
) {
  if (!accessToken) {
    throw new Error("A MAHE Microsoft access token is required.");
  }

  if (!Array.isArray(sessions)) {
    throw new Error("Sessions must be provided as an array.");
  }

  if (sessions.length === 0) {
    throw new Error("The uploaded spreadsheet contains no sessions.");
  }

  const results = [];

  for (let index = 0; index < sessions.length; index++) {
    const session = sessions[index];
    const sessionIndex = index + 1;

    onProgress?.(
      sessionIndex,
      sessions.length,
      getSessionSubject(session)
    );

    const result = await updateSingleMaheMeeting(
      accessToken,
      session,
      sessionIndex,
      sessions.length
    );

    results.push(result);
    onSessionComplete?.(result);

    // Allow React to render progress before processing the next session.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  return {
    totalSessions: results.length,
    successfulSessions: results.filter((item) => item.success).length,
    failedSessions: results.filter((item) => !item.success).length,
    results,
  };
}

