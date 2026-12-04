import React, { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { auth, db } from "../firebase";
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FileSpreadsheet,
  Link2,
  Loader2,
  Search,
  Trash2,
  Upload,
  X,
  XCircle,
  ShieldCheck,
  ShieldAlert,
  UserRound,
  Power,
  Play,
  Square,
} from "lucide-react";
import {
  getMaheMicrosoftAccount,
  signInMaheMicrosoft,
} from "../modules/teamsAttendance/maheMicrosoftAuth";
import {
  updateMaheMeetingSettings,
} from "../modules/teamsAttendance/maheTeamsMeetingSettingsService";

const BATCHES = "maheFeedbackBatches";
const SESSIONS = "maheFeedbackSessions";
const PUBLIC_SESSIONS = "mahePublicFeedbackSessions";

const REQUIRED_COLUMNS = [
  "Date",
  "Time",
  "End Time",
  "Course",
  "Batch",
  "Sem",
  "Faculty",
  "Links",
  "Webinar ID",
];

const BASE_URL = (
  import.meta.env.VITE_APP_BASE_URL || window.location.origin
).replace(/\/+$/, "");

const API_BASE_URL = (
  import.meta.env.VITE_TEAMS_ATTENDANCE_API_URL ||
  "https://mahe-class-feedback.onrender.com"
).replace(/\/+$/, "");

function parseDatePart(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() };
  }
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return { year: parsed.y, month: parsed.m, day: parsed.d };
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();

  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };

  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    if (first > 12) return { year: Number(match[3]), month: second, day: first };
    if (second > 12) return { year: Number(match[3]), month: first, day: second };
    return { year: Number(match[3]), month: second, day: first };
  }

  const namedDate = new Date(text);
  if (!Number.isNaN(namedDate.getTime())) {
    return { year: namedDate.getFullYear(), month: namedDate.getMonth() + 1, day: namedDate.getDate() };
  }
  return null;
}

function parseTimePart(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { hour: value.getHours(), minute: value.getMinutes(), second: value.getSeconds() };
  }
  if (typeof value === "number") {
    const fraction = ((value % 1) + 1) % 1;
    const totalSeconds = Math.round(fraction * 86400) % 86400;
    return {
      hour: Math.floor(totalSeconds / 3600),
      minute: Math.floor((totalSeconds % 3600) / 60),
      second: totalSeconds % 60,
    };
  }
  if (typeof value !== "string" || !value.trim()) return null;

  const text = value.trim().toUpperCase().replace(/\u00A0/g, " ").replace(/\s+/g, " ");
  const timeRegex = /(\d{1,2})(?:\s*[.:]\s*(\d{1,2}))?(?:\s*[.:]\s*(\d{1,2}))?\s*(A\.?\s*M\.?|P\.?\s*M\.?)?/gi;
  const matches = [...text.matchAll(timeRegex)];
  if (!matches.length) return null;

  const first = matches[0];
  const second = matches[1];
  let hour = Number(first[1]);
  const minute = Number(first[2] || 0);
  const secondValue = Number(first[3] || 0);
  const meridiemText = first[4] || second?.[4] || "";
  const meridiem = meridiemText.replace(/[^APM]/g, "").replace(/\s/g, "");

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === "AM") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
  }

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute, second: secondValue };
}

function parseSessionDateTime(dateValue, timeValue) {
  const date = parseDatePart(dateValue);
  const time = parseTimePart(timeValue);
  if (!date || !time) return null;
  const { year, month, day } = date;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return new Date(Date.UTC(year, month - 1, day, time.hour, time.minute, time.second) - (5 * 60 + 30) * 60000);
}

function getSessionExpiryDate(sessionDateTime) {
  if (!sessionDateTime) return null;
  const date = new Date(sessionDateTime);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + 1) - 330 * 60 * 1000);
}

function createToken() {
  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function downloadTemplate() {
  const worksheet = XLSX.utils.aoa_to_sheet([
    REQUIRED_COLUMNS,
    ["15-12-2026", "7:00 PM", "9:00 PM", "Machine Learning Methods", "8", "2", "Dr. Faculty Name", "https://teams.microsoft.com/l/meetup-join/REPLACE_WITH_REAL_MEETING_LINK", "webinar-owner@university.edu"],
  ]);
  worksheet["!cols"] = [{ wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 38 }, { wch: 14 }, { wch: 12 }, { wch: 28 }, { wch: 65 }, { wch: 36 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Sessions");
  XLSX.writeFile(workbook, "MAHE_Feedback_Session_Template.xlsx");
}

function StatusBadge({ status }) {
  const styles = {
    pending: "bg-slate-100 text-slate-600 border-slate-200",
    generating: "bg-blue-50 text-blue-700 border-blue-200 animate-pulse",
    generated: "bg-emerald-50 text-emerald-700 border-emerald-200",
    failed: "bg-red-50 text-red-700 border-red-200",
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${styles[status] || styles.pending}`}>
      {status || "pending"}
    </span>
  );
}

export default function Sessions() {
  const fileRef = useRef(null);
  const [activeTab, setActiveTab] = useState("upload");
  const [selectedFile, setSelectedFile] = useState("");
  const [previewRows, setPreviewRows] = useState([]);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [currentBatchId, setCurrentBatchId] = useState("");
  const [batches, setBatches] = useState([]);
  const [responseCounts, setResponseCounts] = useState({});

  const [generating, setGenerating] = useState(false);
  const [msAccount, setMsAccount] = useState(null);
  const [msAuthLoading, setMsAuthLoading] = useState(true);
  const [msSigningIn, setMsSigningIn] = useState(false);
  const [backendState, setBackendState] = useState({ worker: "stopped", desiredActive: false, jobs: {} });
  const [backendBusy, setBackendBusy] = useState(false);
  const [backgroundAuth, setBackgroundAuth] = useState({ connected: false, username: "", reason: "" });
  const [settingsProgress, setSettingsProgress] = useState({
    completed: 0, total: 0, currentSubject: "",
  });
  const [workflowStage, setWorkflowStage] = useState("settings");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [historySearch, setHistorySearch] = useState("");
  const [expandedBatchIds, setExpandedBatchIds] = useState({});
  const [historyByBatch, setHistoryByBatch] = useState({});
  const [loadingBatchId, setLoadingBatchId] = useState("");
  const [selectedBatchIds, setSelectedBatchIds] = useState([]);

  const validRows = useMemo(() => previewRows.filter((row) => row.valid), [previewRows]);
  const generatedRows = useMemo(() => validRows.filter((row) => row.generationStatus === "generated"), [validRows]);
  const allGenerated = validRows.length > 0 && generatedRows.length === validRows.length;

  const filteredPreviewRows = useMemo(() => {
    return previewRows.filter((row) => {
      const matches = row.sessionName.toLowerCase().includes(searchTerm.toLowerCase()) || row.facultyName.toLowerCase().includes(searchTerm.toLowerCase());
      if (statusFilter === "all") return matches;
      if (statusFilter === "valid") return matches && row.valid;
      if (statusFilter === "invalid") return matches && !row.valid;
      if (statusFilter === "generated") return matches && row.generationStatus === "generated";
      if (statusFilter === "failed") return matches && row.generationStatus === "failed";
      return matches;
    });
  }, [previewRows, searchTerm, statusFilter]);

  useEffect(() => {
    let mounted = true;
    getMaheMicrosoftAccount()
      .then((account) => { if (mounted) setMsAccount(account); })
      .catch((authError) => console.warn("[MAHE Microsoft Auth]", authError))
      .finally(() => { if (mounted) setMsAuthLoading(false); });
    return () => { mounted = false; };
  }, []);

  async function refreshBackendStatus() {
    const [statusResponse, authResponse] = await Promise.all([
      fetch(`${API_BASE_URL}/api/mahe/feedback-scheduler/status`),
      fetch(`${API_BASE_URL}/api/mahe/feedback-scheduler/auth/status`),
    ]);
    if (statusResponse.ok) setBackendState(await statusResponse.json());
    if (authResponse.ok) setBackgroundAuth(await authResponse.json());
  }

  async function backendControlRequest(action) {
    const user = auth.currentUser;
    if (!user) throw new Error("Your application session has expired. Sign in again.");
    const firebaseToken = await user.getIdToken();
    const response = await fetch(`${API_BASE_URL}/api/mahe/feedback-scheduler/${action}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${firebaseToken}` },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `Backend ${action} failed (${response.status}).`);
    return data;
  }

  useEffect(() => {
    refreshBackendStatus().catch((err) => console.warn("[Feedback backend status]", err));
  }, []);

  // Keep Render Free awake only while the operator has explicitly armed delivery.
  // If Render cold-starts, this endpoint revives the worker from its Firestore flag.
  useEffect(() => {
    if (!backendState.desiredActive) return undefined;
    let stopped = false;
    const heartbeat = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/mahe/feedback-scheduler/heartbeat`);
        if (!response.ok) throw new Error(`Heartbeat failed (${response.status})`);
        const data = await response.json();
        if (!stopped) setBackendState(data);
      } catch (err) {
        console.warn("[Feedback backend heartbeat]", err);
      }
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 5 * 60 * 1000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [backendState.desiredActive]);

  async function handleStartBackend() {
    setBackendBusy(true);
    resetMessages();
    try {
      if (!backgroundAuth.connected) {
        throw new Error("Connect background Microsoft Teams delivery first.");
      }
      const result = await backendControlRequest("start");
      setBackendState(result);
      setMessage("Feedback backend started. Keep this Sessions page open until all scheduled messages are sent.");
    } catch (err) {
      setError(err.message || "Could not start the feedback backend.");
    } finally {
      setBackendBusy(false);
    }
  }

  async function handleStopBackend() {
    setBackendBusy(true);
    resetMessages();
    try {
      const result = await backendControlRequest("stop");
      setBackendState(result);
      setMessage("Feedback backend stopped.");
    } catch (err) {
      setError(err.message || "Could not stop the feedback backend.");
      refreshBackendStatus().catch(() => {});
    } finally {
      setBackendBusy(false);
    }
  }

  function handleBackgroundTeamsConnect() {
    const popup = window.open(
      `${API_BASE_URL}/api/mahe/feedback-scheduler/auth/start`,
      "maheTeamsBackgroundAuth",
      "width=600,height=750"
    );
    if (!popup) {
      setError("Allow pop-ups for this site to connect background Teams delivery.");
      return;
    }
    const poll = window.setInterval(async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/mahe/feedback-scheduler/auth/status`);
        if (!response.ok) return;
        const status = await response.json();
        setBackgroundAuth(status);
        if (status.connected) {
          window.clearInterval(poll);
          setMessage(`Background Teams delivery connected${status.username ? `: ${status.username}` : "."}`);
          try { popup.close(); } catch { /* popup may already be closed */ }
        }
      } catch { /* retry while the OAuth window is completing */ }
    }, 3000);
    window.setTimeout(() => window.clearInterval(poll), 2 * 60 * 1000);
  }

  async function handleMicrosoftSignIn() {
  resetMessages();
  setMsSigningIn(true);

  try {
    setMessage("Redirecting to Microsoft sign-in...");
    await signInMaheMicrosoft();
  } catch (authError) {
    console.error("[MAHE Microsoft Sign-in]", authError);
    setError(authError?.message || "Microsoft sign-in failed.");
    setMsSigningIn(false);
  }
}

  useEffect(() => {
    return onSnapshot(collection(db, "maheFeedbackResponses"), (snapshot) => {
      const counts = {};
      snapshot.docs.forEach((item) => {
        const token = item.data()?.token;
        if (token) counts[token] = (counts[token] || 0) + 1;
      });
      setResponseCounts(counts);
    });
  }, []);

  useEffect(() => {
    const q = query(collection(db, BATCHES), orderBy("uploadedAt", "desc"));
    return onSnapshot(q, (snapshot) => {
      setBatches(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
    });
  }, []);

  function resetMessages() {
    setMessage("");
    setError("");
  }

  async function handleFile(event) {
    resetMessages();
    if (!msAccount) {
      setError("Sign in to your Microsoft 365 account before uploading sessions.");
      event.target.value = "";
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;

    setSelectedFile(file.name);
    setPreviewRows([]);
    setCurrentBatchId("");

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) throw new Error("The Excel file has no worksheet.");

      const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: true });
      if (!rawRows.length) throw new Error("The Excel sheet is empty.");

      const normalizeHeader = (value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
      const headerMap = new Map(Object.keys(rawRows[0]).map((h) => [normalizeHeader(h), h]));
      const getCell = (row, ...names) => {
        for (const name of names) {
          const actual = headerMap.get(normalizeHeader(name));
          if (actual !== undefined) return row[actual];
        }
        return "";
      };

      const parsedRows = rawRows.map((row, index) => {
        const date = parseSessionDateTime(getCell(row, "Date"), getCell(row, "Time", "Start Time"));
        const endDate = parseSessionDateTime(getCell(row, "Date"), getCell(row, "End Time", "Session End Time"));
        const sessionName = String(getCell(row, "Course", "Course Name") || "").trim();
        const program = String(getCell(row, "Program", "Program Name") || "").trim();
        const batch = String(getCell(row, "Batch") ?? "").trim();
        const semester = String(getCell(row, "Sem", "Semester") ?? "").trim();
        const teamsLink = String(getCell(row, "Links", "Link", "Session Link") || "").trim();
        const facultyName = String(getCell(row, "Faculty", "Faculty Name") || "").trim();
        const webinarId = String(getCell(row, "Webinar ID", "Co-organizer Email") || "").trim();

        const rowErrors = [];
        if (!date) rowErrors.push("Invalid Date/Start Time");
        if (!endDate) rowErrors.push("Invalid End Time");
        if (date && endDate && endDate.getTime() <= date.getTime()) {
          rowErrors.push("End Time must be later than Start Time");
        }
        if (!sessionName) rowErrors.push("Missing Course");
        if (!batch) rowErrors.push("Missing Batch");
        if (!semester) rowErrors.push("Missing Sem");
        if (!facultyName) rowErrors.push("Missing Faculty");

        try {
          const parsedUrl = new URL(teamsLink);
          if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.toLowerCase().endsWith("teams.microsoft.com")) {
            rowErrors.push("Invalid URL");
          }
        } catch {
          rowErrors.push("Invalid URL");
        }

        return {
          rowNumber: index + 2,
          sessionDateTime: date ? date.toISOString() : "",
          sessionEndDateTime: endDate ? endDate.toISOString() : "",
          sessionName,
          program,
          batch,
          semester,
          teamsLink,
          facultyName,
          webinarId,
          valid: rowErrors.length === 0,
          errors: rowErrors,
          generationStatus: rowErrors.length ? "failed" : "pending",
          meetingSettingsStatus: "pending",
          meetingSettingsResult: null,
          feedbackToken: "",
          feedbackUrl: "",
        };
      });

      setPreviewRows(parsedRows);
      setIsUploadModalOpen(false);
      setMessage(`Loaded ${parsedRows.length} records (${parsedRows.filter(r => r.valid).length} valid).`);
    } catch (err) {
      setError(err.message || "Failed to parse file.");
    }
    event.target.value = "";
  }

  async function generateLinks() {
    resetMessages();
    const user = auth.currentUser;

    if (!user) {
      setError("Your administrator session has expired. Sign in again.");
      return;
    }
    if (!msAccount) {
      setError("Connect your Microsoft 365 account before processing sessions.");
      return;
    }
    if (!validRows.length || allGenerated || generating) return;

    setGenerating(true);
    setWorkflowStage("settings");
    setSettingsProgress({ completed: 0, total: validRows.length, currentSubject: "" });

    try {
      const { getMaheMicrosoftAccessToken } = await import(
        "../modules/teamsAttendance/maheMicrosoftAuth"
      );
      const accessToken = await getMaheMicrosoftAccessToken();
      let workingRows = [...previewRows];

      // Apply settings sequentially so each session has visible progress.
      for (let index = 0; index < validRows.length; index += 1) {
        const row = validRows[index];

        setSettingsProgress({
          completed: index,
          total: validRows.length,
          currentSubject: row.sessionName,
        });

        setPreviewRows((current) => current.map((item) =>
          item.rowNumber === row.rowNumber
            ? { ...item, meetingSettingsStatus: "processing" }
            : item
        ));

        const backendSession = {
          Date: row.sessionDateTime,
          "End Time": row.sessionEndDateTime,
          sessionDateTime: row.sessionDateTime,
          sessionEndDateTime: row.sessionEndDateTime,
          Course: row.sessionName,
          Batch: row.batch,
          Sem: row.semester,
          Faculty: row.facultyName,
          Links: row.teamsLink,
          ...(row.webinarId ? { "Webinar ID": row.webinarId } : {}),
        };

        const response = await updateMaheMeetingSettings(accessToken, [backendSession]);
        const meetingResult = response.results?.[0] || {
          success: false,
          error: "The backend did not return a meeting-settings result.",
        };

        workingRows = workingRows.map((item) => item.rowNumber === row.rowNumber
          ? {
              ...item,
              meetingSettingsStatus: meetingResult.success ? "success" : "failed",
              meetingSettingsResult: meetingResult,
            }
          : item
        );

        setPreviewRows(workingRows);
        setSettingsProgress({
          completed: index + 1,
          total: validRows.length,
          currentSubject: validRows[index + 1]?.sessionName || row.sessionName,
        });
      }

      // Generate feedback links even if an individual Teams settings update failed.
      setWorkflowStage("links");
      setSettingsProgress({ completed: validRows.length, total: validRows.length, currentSubject: "" });
      const rowsToGenerate = workingRows.filter(
        (row) => row.valid && row.generationStatus !== "generated"
      );

      let batchId = currentBatchId;
      if (!batchId) {
        const newBatchRef = doc(collection(db, BATCHES));
        batchId = newBatchRef.id;
        await setDoc(newBatchRef, {
          uploadedAt: Timestamp.now(),
          uploadedBy: user.uid,
          sourceFileName: selectedFile,
          totalRecords: validRows.length,
          generatedCount: 0,
          status: "generating",
        });
        setCurrentBatchId(batchId);
      }

      const questionConfigSnap = await getDoc(doc(db, "maheFeedbackQuestions", "current"));
      const questionSnapshot = questionConfigSnap.exists()
        ? questionConfigSnap.data()?.questions || []
        : [];

      const generatedMap = new Map();

      // Two Firestore writes per session; keep each commit comfortably below 500 writes.
      for (let offset = 0; offset < rowsToGenerate.length; offset += 200) {
        const chunk = rowsToGenerate.slice(offset, offset + 200);
        const firestoreBatch = writeBatch(db);

        chunk.forEach((row) => {
          const token = createToken();
          const sessionRef = doc(collection(db, SESSIONS));
          const publicRef = doc(db, PUBLIC_SESSIONS, token);
          const feedbackUrl = `${BASE_URL}/feedback/${token}`;
          const expiryDate = getSessionExpiryDate(row.sessionDateTime);
          const expiresAt = Timestamp.fromDate(expiryDate);

          generatedMap.set(row.rowNumber, {
            generationStatus: "generated",
            feedbackToken: token,
            feedbackUrl,
            sessionId: sessionRef.id,
            feedbackDeliveryStatus: "pending",
          });

          firestoreBatch.set(sessionRef, {
            batchId,
            sessionDateTime: row.sessionDateTime,
            sessionEndDateTime: row.sessionEndDateTime,
            expiresAt,
            sessionName: row.sessionName,
            program: row.program,
            batch: row.batch,
            semester: row.semester,
            teamsLink: row.teamsLink,
            facultyName: row.facultyName,
            status: "generated",
            feedbackToken: token,
            feedbackUrl,
            responseCount: 0,
            uploadedBy: user.uid,
            createdAt: Timestamp.now(),
            meetingSettingsStatus: row.meetingSettingsStatus || "pending",
            meetingSettingsResult: row.meetingSettingsResult || null,
            meetingChatId: row.meetingSettingsResult?.chatThreadId || "",
            feedbackDeliveryStatus: "pending",
          });

          firestoreBatch.set(publicRef, {
            sessionName: row.sessionName,
            program: row.program,
            batch: row.batch,
            semester: row.semester,
            facultyName: row.facultyName,
            sessionDateTime: row.sessionDateTime,
            sessionEndDateTime: row.sessionEndDateTime,
            expiresAt,
            status: "active",
            questionSnapshot,
            responseCount: 0,
            createdAt: Timestamp.now(),
          });
        });

        await firestoreBatch.commit();

        // Queue the chat message after both feedback documents are safely committed.
        // The backend persists this job in Firestore and sends it at session end - 10 min.
        for (const row of chunk) {
          const generated = generatedMap.get(row.rowNumber);
          const chatId = row.meetingSettingsResult?.chatThreadId || "";
          if (!generated?.sessionId || !chatId) {
            generatedMap.set(row.rowNumber, {
              ...generated,
              feedbackDeliveryStatus: "not_scheduled",
              feedbackDeliveryError: "The Teams meeting did not return a chat thread ID.",
            });
            continue;
          }
          try {
            const deliveryResponse = await fetch(`${API_BASE_URL}/api/mahe/feedback-scheduler/jobs`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({
                sessionId: generated.sessionId,
                chatId,
                sessionName: row.sessionName,
                sessionDateTime: row.sessionDateTime,
                sessionEndDateTime: row.sessionEndDateTime,
                feedbackUrl: generated.feedbackUrl,
              }),
            });
            const deliveryData = await deliveryResponse.json().catch(() => ({}));
            if (!deliveryResponse.ok) throw new Error(deliveryData.detail || `HTTP ${deliveryResponse.status}`);
            generatedMap.set(row.rowNumber, {
              ...generated,
              feedbackDeliveryStatus: deliveryData.status || "scheduled",
              feedbackSendAt: deliveryData.sendAt || "",
            });
            await updateDoc(doc(db, SESSIONS, generated.sessionId), {
              feedbackDeliveryStatus: deliveryData.status || "scheduled",
              feedbackSendAt: deliveryData.sendAt || "",
            });
          } catch (deliveryError) {
            generatedMap.set(row.rowNumber, {
              ...generated,
              feedbackDeliveryStatus: "failed",
              feedbackDeliveryError: deliveryError.message || "Could not schedule Teams message.",
            });
            await updateDoc(doc(db, SESSIONS, generated.sessionId), {
              feedbackDeliveryStatus: "failed",
              feedbackDeliveryError: deliveryError.message || "Could not schedule Teams message.",
            });
          }
        }

        const committedRowNumbers = new Set(chunk.map((row) => row.rowNumber));
        workingRows = workingRows.map((row) => committedRowNumbers.has(row.rowNumber)
          ? { ...row, ...(generatedMap.get(row.rowNumber) || {}) }
          : row
        );
        setPreviewRows(workingRows);
      }

      setPreviewRows(workingRows);

      const successfulSettings = workingRows.filter(
        (row) => row.valid && row.meetingSettingsStatus === "success"
      ).length;
      const failedSettings = workingRows.filter(
        (row) => row.valid && row.meetingSettingsStatus === "failed"
      ).length;

      await updateDoc(doc(db, BATCHES, batchId), {
        generatedCount: workingRows.filter((row) => row.generationStatus === "generated").length,
        status: "generated",
        meetingSettingsSuccessfulCount: successfulSettings,
        meetingSettingsFailedCount: failedSettings,
        completedAt: Timestamp.now(),
      });

      const queuedMessages = [...generatedMap.values()].filter((item) => item.feedbackDeliveryStatus === "scheduled" || item.feedbackDeliveryStatus === "sent").length;
      const unqueuedMessages = [...generatedMap.values()].filter((item) => item.feedbackDeliveryStatus === "failed" || item.feedbackDeliveryStatus === "not_scheduled").length;
      setMessage(
        `Completed: ${generatedMap.size} feedback links generated; ${queuedMessages} Teams chat message(s) scheduled${unqueuedMessages ? `; ${unqueuedMessages} message(s) could not be scheduled` : ""}. Meeting settings verified for ${successfulSettings} of ${validRows.length} sessions${failedSettings ? `; ${failedSettings} meeting(s) need attention` : ""}.`
      );
    } catch (err) {
      console.error("[MAHE Session Workflow]", err);
      setError(`Processing stopped: ${err.message || "Unknown error."}`);
    } finally {
      setGenerating(false);
      setSettingsProgress((current) => ({ ...current, currentSubject: "" }));
    }
  }

  async function deleteBatch(batchId) {
    if (!window.confirm("Are you sure you want to delete this batch and its associated sessions?")) return;
    try {
      // Delete child sessions first
      const q = query(collection(db, SESSIONS), where("batchId", "==", batchId));
      const snap = await getDocs(q);
      
      const deleteChunks = [];
      let batchOp = writeBatch(db);
      let count = 0;

      snap.docs.forEach((d) => {
        batchOp.delete(d.ref);
        count++;
        if (count >= 400) {
          deleteChunks.push(batchOp.commit());
          batchOp = writeBatch(db);
          count = 0;
        }
      });
      if (count > 0) {
        deleteChunks.push(batchOp.commit());
      }
      await Promise.all(deleteChunks);

      // Finally delete the parent batch document
      await deleteDoc(doc(db, BATCHES, batchId));
      setMessage("Batch and sessions deleted successfully.");
    } catch (err) {
      console.error("Delete error:", err);
      setError(`Failed to delete batch: ${err.message}`);
    }
  }

  async function deleteSelectedBatches() {
    if (!selectedBatchIds.length || !window.confirm(`Delete ${selectedBatchIds.length} selected batches?`)) return;
    try {
      for (const id of selectedBatchIds) {
        await deleteBatchWithoutPrompt(id);
      }
      setSelectedBatchIds([]);
      setMessage("Selected batches deleted successfully.");
    } catch (err) {
      setError("Bulk delete failed.");
    }
  }

  async function deleteBatchWithoutPrompt(batchId) {
    const q = query(collection(db, SESSIONS), where("batchId", "==", batchId));
    const snap = await getDocs(q);
    const batchOp = writeBatch(db);
    snap.docs.forEach((d) => batchOp.delete(d.ref));
    await batchOp.commit();
    await deleteDoc(doc(db, BATCHES, batchId));
  }

  function toggleBatchExpansion(batchId) {
    const willExpand = !expandedBatchIds[batchId];
    setExpandedBatchIds((p) => ({ ...p, [batchId]: willExpand }));
    if (willExpand && !historyByBatch[batchId]) {
      setLoadingBatchId(batchId);
      getDocs(query(collection(db, SESSIONS), where("batchId", "==", batchId))).then((snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setHistoryByBatch((p) => ({ ...p, [batchId]: rows }));
        setLoadingBatchId("");
      });
    }
  }

  return (
    <div className="flex h-full w-full flex-col p-3 sm:p-4">
      
      {/* COMPACT TOP BAR & TABS */}
      <div className="shrink-0 space-y-2.5 pb-2 border-b border-slate-200">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-base font-bold text-slate-900 sm:text-lg">MAHE Sessions</h1>
            <p className="text-[11px] text-slate-500">Compact internal session manager</p>
          </div>

          <div className="flex items-center gap-2">
            {activeTab === "upload" && previewRows.length > 0 && (
              <button
                onClick={generateLinks}
                disabled={!msAccount || generating || allGenerated || !validRows.length}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
              >
                {generating ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                {allGenerated ? "Completed" : "Apply Meeting Settings & Generate Links"}
              </button>
            )}

            <button
              onClick={() => {
                if (!msAccount) {
                  setError("Sign in to Microsoft 365 before uploading sessions.");
                  return;
                }
                setIsUploadModalOpen(true);
              }}
              disabled={!msAccount || msAuthLoading || msSigningIn}
              className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-40"
            >
              <Upload size={13} /> Upload File
            </button>

            <button
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download size={13} />
            </button>
          </div>
        </div>

        <div className="flex gap-4 text-xs font-semibold">
          <button
            onClick={() => { resetMessages(); setActiveTab("upload"); }}
            className={`pb-1 border-b-2 transition ${activeTab === "upload" ? "border-blue-600 text-blue-600" : "border-transparent text-slate-500"}`}
          >
            Upload & Generate
          </button>
          <button
            onClick={() => {
              if (!msAccount) {
                setError("Sign in to Microsoft 365 before accessing session history.");
                return;
              }
              resetMessages();
              setActiveTab("history");
            }}
            disabled={!msAccount}
            className={`pb-1 border-b-2 transition disabled:cursor-not-allowed disabled:opacity-40 ${activeTab === "history" ? "border-blue-600 text-blue-600" : "border-transparent text-slate-500"}`}
          >
            Export History ({batches.length})
          </button>
        </div>
      </div>

      {/* MICROSOFT ACCOUNT GATE */}
      <div className={`mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
        msAccount ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"
      }`}>
        <div className="flex min-w-0 items-center gap-2">
          {msAccount ? <ShieldCheck size={16} className="shrink-0 text-emerald-700" /> : <ShieldAlert size={16} className="shrink-0 text-amber-700" />}
          <div className="min-w-0">
            <p className={`text-[11px] font-semibold ${msAccount ? "text-emerald-800" : "text-amber-800"}`}>
              {msAuthLoading ? "Checking Microsoft sign-in..." : msAccount ? "Microsoft 365 connected" : "Microsoft 365 sign-in required"}
            </p>
            <p className="truncate text-[10px] text-slate-600">
              {msAccount ? (msAccount.username || msAccount.name || "Connected account") : "Connect the account that owns or manages the Teams meetings before uploading."}
            </p>
          </div>
        </div>
        {!msAccount && (
          <button
            onClick={handleMicrosoftSignIn}
            disabled={msAuthLoading || msSigningIn}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#102B50] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#183d6b] disabled:opacity-50"
          >
            {msSigningIn ? <Loader2 size={12} className="animate-spin" /> : <UserRound size={12} />}
            {msSigningIn ? "Signing in..." : "Sign in with Microsoft"}
          </button>
        )}
      </div>

      {/* ON-DEMAND FEEDBACK BACKEND */}
      <div className="mt-2 shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Power size={15} className={backendState.worker === "running" ? "text-emerald-600" : "text-slate-400"} />
              <p className="text-[11px] font-bold text-slate-800">Feedback delivery backend</p>
              <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${backendState.worker === "running" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                {backendState.worker === "running" ? "RUNNING" : backendState.desiredActive ? "RECONNECTING" : "STOPPED"}
              </span>
            </div>
            <p className="mt-0.5 text-[10px] text-slate-500">
              {backgroundAuth.connected ? `Teams delivery connected${backgroundAuth.username ? ` · ${backgroundAuth.username}` : ""}` : "Background Teams account not connected"}
              {` · Pending: ${(backendState.jobs?.scheduled || 0) + (backendState.jobs?.processing || 0)} · Sent: ${backendState.jobs?.sent || 0}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {!backgroundAuth.connected && (
              <button onClick={handleBackgroundTeamsConnect} className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100">
                Connect Teams delivery
              </button>
            )}
            {backendState.desiredActive ? (
              <button onClick={handleStopBackend} disabled={backendBusy || (backendState.jobs?.scheduled || 0) + (backendState.jobs?.processing || 0) > 0} title="All pending feedback messages must be sent before stopping" className="inline-flex items-center gap-1 rounded-md bg-red-600 px-3 py-1.5 text-[10px] font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40">
                {backendBusy ? <Loader2 size={11} className="animate-spin" /> : <Square size={11} />} Stop backend
              </button>
            ) : (
              <button onClick={handleStartBackend} disabled={backendBusy || !backgroundAuth.connected} className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-[10px] font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">
                {backendBusy ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />} Start backend
              </button>
            )}
          </div>
        </div>
        <p className="mt-1.5 text-[9px] leading-4 text-slate-400">Keep this page open while delivery is active. Stop is disabled while feedback messages are pending.</p>
      </div>

      {generating && (
        <div className="mt-2 shrink-0 rounded-md border border-blue-200 bg-blue-50 px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-blue-800">
            <span className="flex min-w-0 items-center gap-1.5"><Loader2 size={13} className="animate-spin shrink-0" /> {workflowStage === "settings" ? "Applying meeting settings" : "Generating feedback links"}</span>
            <span>{settingsProgress.completed}/{settingsProgress.total}</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-blue-100">
            <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${settingsProgress.total ? (settingsProgress.completed / settingsProgress.total) * 100 : 0}%` }} />
          </div>
          {settingsProgress.currentSubject && <p className="mt-1 truncate text-[10px] text-blue-700">Current: {settingsProgress.currentSubject}</p>}
        </div>
      )}

      {/* ALERTS */}
      {message && (
        <div className="mt-2 shrink-0 flex items-center gap-1.5 rounded-md bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 border border-emerald-200">
          <CheckCircle2 size={14} className="shrink-0 text-emerald-600" /> <span>{message}</span>
        </div>
      )}
      {error && (
        <div className="mt-2 shrink-0 flex items-center gap-1.5 rounded-md bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200">
          <XCircle size={14} className="shrink-0 text-red-600" /> <span>{error}</span>
        </div>
      )}

      {/* UPLOAD MODAL */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 backdrop-blur-xs">
          <div className="relative w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <button onClick={() => setIsUploadModalOpen(false)} className="absolute top-3 right-3 text-slate-400 hover:text-slate-600">
              <X size={16} />
            </button>
            <h3 className="text-sm font-bold text-slate-900">Upload Session Timetable</h3>
            <p className="mt-1 text-[11px] text-slate-500">Select an Excel file (.xlsx) containing session attributes.</p>
            
            <div onClick={() => fileRef.current?.click()} className="mt-4 cursor-pointer rounded-lg border-2 border-dashed border-slate-200 bg-slate-50 p-5 text-center hover:bg-blue-50/30">
              <Upload size={20} className="mx-auto text-blue-600 mb-1" />
              <span className="text-xs font-semibold text-slate-700">{selectedFile || "Click to browse file"}</span>
            </div>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleFile} className="hidden" />
          </div>
        </div>
      )}

      {/* TAB CONTENT: UPLOAD & GENERATE */}
      {activeTab === "upload" && (
        <div className="flex min-h-0 flex-1 flex-col pt-3">
          {previewRows.length > 0 ? (
            <div className="flex min-h-0 flex-1 flex-col space-y-2">
              <div className="flex shrink-0 items-center justify-between bg-white px-1">
                <div className="flex gap-2 text-[11px]">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-600">Total: {previewRows.length}</span>
                  <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">Valid: {validRows.length}</span>
                  <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700">Generated: {generatedRows.length}</span>
                </div>
                
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
                    <input
                      placeholder="Search session..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="rounded border border-slate-200 py-1 pl-7 pr-2 text-[11px] outline-none focus:border-blue-500"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="rounded border border-slate-200 bg-white py-1 px-2 text-[11px]"
                  >
                    <option value="all">All</option>
                    <option value="valid">Valid</option>
                    <option value="generated">Generated</option>
                  </select>
                </div>
              </div>

              {/* Internal Scrollable Table / Responsive Cards Container */}
              <div className="flex-1 min-h-0 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-2xs">
                <table className="w-full text-left text-xs hidden sm:table">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">Date & Time</th>
                      <th className="p-2.5">Course</th>
                      <th className="p-2.5">Batch/Sem</th>
                      <th className="p-2.5">Faculty</th>
                      <th className="p-2.5">Link Status</th>
                      <th className="p-2.5">Meeting Settings</th>
                      <th className="p-2.5">Chat Delivery</th>
                      <th className="p-2.5 text-right">Feedback Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {filteredPreviewRows.map((row) => (
                      <tr key={row.rowNumber} className="hover:bg-slate-50/50">
                        <td className="p-2.5 text-slate-400">{row.rowNumber}</td>
                        <td className="p-2.5 text-slate-600 whitespace-nowrap">
                          {row.sessionDateTime ? `${new Date(row.sessionDateTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} – ${row.sessionEndDateTime ? new Date(row.sessionEndDateTime).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "End time missing"}` : "—"}
                        </td>
                        <td className="p-2.5 font-medium text-slate-900">{row.sessionName}</td>
                        <td className="p-2.5 text-slate-600">{row.batch} (Sem {row.semester})</td>
                        <td className="p-2.5 text-slate-600">{row.facultyName}</td>
                        <td className="p-2.5"><StatusBadge status={row.generationStatus} /></td>
                        <td className="p-2.5 min-w-[190px]">
                          {row.meetingSettingsStatus === "success" ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700"><CheckCircle2 size={12} /> Applied</span>
                          ) : row.meetingSettingsStatus === "failed" ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700"><XCircle size={12} /> Failed</span>
                          ) : row.meetingSettingsStatus === "processing" ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700"><Loader2 size={12} className="animate-spin" /> Updating...</span>
                          ) : <span className="text-[10px] text-slate-400">Not started</span>}
                          {row.meetingSettingsResult && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-[10px] font-medium text-blue-600">View setting details</summary>
                              <div className="mt-1 max-w-[260px] space-y-1 rounded border border-slate-200 bg-slate-50 p-2 text-[10px] text-slate-600">
                                {Object.entries({
                                  "Recording enabled": row.meetingSettingsResult.verification?.recordingAllowed,
                                  "Automatic recording": row.meetingSettingsResult.verification?.automaticRecording,
                                  "Meeting chat enabled": row.meetingSettingsResult.verification?.meetingChat,
                                  "Attendee microphone disabled": row.meetingSettingsResult.verification?.attendeeMicrophoneOff,
                                  "Attendee camera disabled": row.meetingSettingsResult.verification?.attendeeCameraOff,
                                }).map(([label, passed]) => (
                                  <div key={label} className="flex items-center justify-between gap-2">
                                    <span>{label}</span>
                                    <span className={passed ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>{passed ? "Verified" : "Not verified"}</span>
                                  </div>
                                ))}
                                <div className="border-t border-slate-200 pt-1">
                                  <p>Co-organizers: {row.meetingSettingsResult.coOrganizerStatus || "Not reported"}</p>
                                  {row.meetingSettingsResult.assignedCoOrganizers?.length > 0 && (
                                    <p>Assigned: {row.meetingSettingsResult.assignedCoOrganizers.join(", ")}</p>
                                  )}
                                  {row.meetingSettingsResult.lobbyStatus && <p>Lobby: {row.meetingSettingsResult.lobbyStatus}</p>}
                                  {row.meetingSettingsResult.invitationStatus && <p>Invitations: {row.meetingSettingsResult.invitationStatus}</p>}
                                  {row.meetingSettingsResult.error && <p className="mt-1 text-red-600">{row.meetingSettingsResult.error}</p>}
                                  {row.meetingSettingsResult.annotationStatus && <p className="mt-1">{row.meetingSettingsResult.annotationStatus}</p>}
                                </div>
                              </div>
                            </details>
                          )}
                        </td>
                        <td className="p-2.5 min-w-[130px]">
                          {row.feedbackDeliveryStatus === "scheduled" || row.feedbackDeliveryStatus === "sent" ? (
                            <span className="font-semibold text-emerald-700">{row.feedbackDeliveryStatus === "sent" ? "Sent" : "Scheduled"}</span>
                          ) : row.feedbackDeliveryStatus === "failed" || row.feedbackDeliveryStatus === "not_scheduled" ? (
                            <span title={row.feedbackDeliveryError || "Chat delivery not scheduled"} className="font-semibold text-red-600">Not scheduled</span>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="p-2.5 text-right">
                          {row.feedbackUrl ? (
                            <div className="flex flex-col items-end gap-1">
                              <a
                                href={row.feedbackUrl}
                                target="_blank"
                                rel="noreferrer"
                                title={row.feedbackUrl}
                                className="max-w-[220px] break-all text-[10px] font-medium text-blue-700 underline decoration-blue-200 underline-offset-2"
                              >
                                {row.feedbackUrl}
                              </a>
                              <button onClick={() => navigator.clipboard.writeText(row.feedbackUrl)} className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-1 font-semibold text-blue-700 hover:bg-blue-100">
                                <Copy size={11} /> Copy link
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-400">{row.valid ? "Pending" : "Invalid"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Mobile & Medium Viewport Stacked Cards */}
                <div className="divide-y divide-slate-100 sm:hidden">
                  {filteredPreviewRows.map((row) => (
                    <div key={row.rowNumber} className="p-3 space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{row.sessionName}</span>
                        <StatusBadge status={row.generationStatus} />
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {row.facultyName} · Batch {row.batch} (Sem {row.semester})
                      </div>
                      <div className="text-[10px]">
                        Chat delivery: <span className="font-semibold text-slate-600">{row.feedbackDeliveryStatus || "Not scheduled"}</span>
                      </div>
                      <div className="text-[10px]">
                        Meeting settings: <span className={`font-semibold ${
                          row.meetingSettingsStatus === "success" ? "text-emerald-700" :
                          row.meetingSettingsStatus === "failed" ? "text-red-600" :
                          row.meetingSettingsStatus === "processing" ? "text-blue-600" : "text-slate-400"
                        }`}>{row.meetingSettingsStatus || "pending"}</span>
                        {row.meetingSettingsResult?.error && <p className="mt-0.5 text-red-600">{row.meetingSettingsResult.error}</p>}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-slate-400">Row #{row.rowNumber}</span>
                        {row.feedbackUrl && (
                          <div className="flex flex-col items-end gap-1">
                            <a href={row.feedbackUrl} target="_blank" rel="noreferrer" className="max-w-[230px] break-all text-[10px] text-blue-700 underline">
                              {row.feedbackUrl}
                            </a>
                            <button onClick={() => navigator.clipboard.writeText(row.feedbackUrl)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600">
                              <Copy size={11} /> Copy Link
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center">
              <FileSpreadsheet size={28} className="text-slate-300 mb-2" />
              <p className="text-xs font-semibold text-slate-700">No session file loaded</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Upload a timetable to populate and review sessions.</p>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT: HISTORY & BULK DELETE */}
      {activeTab === "history" && (
        <div className="flex min-h-0 flex-1 flex-col space-y-2 pt-3">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
              <input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search history by filename..."
                className="w-full rounded border border-slate-200 py-1 pl-7 pr-2 text-xs outline-none focus:border-blue-500"
              />
            </div>
            
            {selectedBatchIds.length > 0 && (
              <button
                onClick={deleteSelectedBatches}
                className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white shadow-xs hover:bg-red-700"
              >
                <Trash2 size={12} /> Delete ({selectedBatchIds.length})
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-2">
            {batches
              .filter((b) => (b.sourceFileName || "").toLowerCase().includes(historySearch.toLowerCase()))
              .map((batch) => {
                const isExpanded = !!expandedBatchIds[batch.id];
                const rows = historyByBatch[batch.id] || [];
                const isSelected = selectedBatchIds.includes(batch.id);

                return (
                  <div key={batch.id} className="rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedBatchIds([...selectedBatchIds, batch.id]);
                            else setSelectedBatchIds(selectedBatchIds.filter((id) => id !== batch.id));
                          }}
                          className="rounded border-slate-300"
                        />
                        <div>
                          <span className="font-semibold text-slate-900">{batch.sourceFileName || "Uploaded batch"}</span>
                          <span className="block text-[10px] text-slate-400">
                            {batch.uploadedAt?.toDate ? batch.uploadedAt.toDate().toLocaleString("en-IN") : "Recent"} · {batch.generatedCount || 0} links
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => toggleBatchExpansion(batch.id)}
                          className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                        >
                          <ChevronDown size={14} className={`transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                        </button>
                        <button
                          onClick={() => deleteBatch(batch.id)}
                          className="rounded border border-red-200 p-1 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 border-t border-slate-100 pt-3 space-y-2">
                        {loadingBatchId === batch.id ? (
                          <div className="text-center py-3 text-slate-400"><Loader2 size={14} className="animate-spin inline mr-1" /> Loading sessions...</div>
                        ) : rows.length > 0 ? (
                          <div className="max-h-48 overflow-y-auto rounded border border-slate-100 bg-slate-50 p-2 space-y-1">
                            {rows.map((r) => (
                              <div key={r.id} className="flex items-center justify-between bg-white p-2 rounded border border-slate-200 text-[11px]">
                                <div>
                                  <span className="font-medium text-slate-800">{r.sessionName}</span>
                                  <span className="text-slate-400 ml-1.5">({r.facultyName})</span>
                                </div>
                                <button
                                  onClick={() => navigator.clipboard.writeText(r.feedbackUrl)}
                                  className="text-blue-600 font-semibold inline-flex items-center gap-0.5 hover:underline"
                                >
                                  <Copy size={11} /> Copy
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-center py-2 text-slate-400">No session details recorded.</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}