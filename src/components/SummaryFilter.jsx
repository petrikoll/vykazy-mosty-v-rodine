import React from "react";
import { formatDashboardDate } from "../dashboardRange.mjs";
import { Button } from "./Common.jsx";

export default function SummaryFilter({ filter, employee, onClear, period = "" }) {
  if (!filter) return null;
  const range = period || (filter.dateFrom && filter.dateTo ? `${formatDashboardDate(filter.dateFrom)} – ${formatDashboardDate(filter.dateTo)}` : "");
  return <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-1.5 text-sm text-blue-900">
    <p>{["Filtr ze souhrnu", employee?.name, range].filter(Boolean).join(" · ")}</p>
    <Button compact variant="secondary" onClick={onClear}>Zrušit filtr</Button>
  </div>;
}
