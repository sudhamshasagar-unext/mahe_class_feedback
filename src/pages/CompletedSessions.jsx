import React from "react";
import { CalendarCheck2, Clock3 } from "lucide-react";

export default function CompletedSessions() {
  return (
    <div className="flex h-full min-h-[60vh] flex-col p-4 sm:p-6">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Completed Sessions</h1>
        <p className="mt-1 text-xs text-slate-500">
          Sessions that have completed their feedback lifecycle will be managed here.
        </p>
      </div>

      <div className="flex flex-1 items-center justify-center">
        <div className="max-w-md rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <CalendarCheck2 size={24} />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-slate-800">
            Completed Sessions
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            This page is ready. Its listing, filters, and actions will be added
            once the completed-session requirements are finalized.
          </p>
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[10px] font-semibold text-slate-500">
            <Clock3 size={12} /> Awaiting requirements
          </div>
        </div>
      </div>
    </div>
  );
}
