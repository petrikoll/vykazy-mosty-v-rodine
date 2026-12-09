import React from "react";
import { projectReportYears, REPORT_MONTHS } from "../reportPeriod.mjs";
import { Field, Select } from "./Common.jsx";

export default function ReportPeriodFields({ period, onChange, project, label = "Období výkazu", disabled = false }) {
  return <div role="group" aria-label={label} className="grid min-w-0 grid-cols-2 gap-2">
    <Field label="Měsíc"><Select className="!min-h-11 sm:!min-h-9" disabled={disabled} value={period.month} onChange={(event) => onChange({ ...period, month: Number(event.target.value) })}>
      {REPORT_MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
    </Select></Field>
    <Field label="Rok"><Select className="!min-h-11 sm:!min-h-9" disabled={disabled} value={period.year} onChange={(event) => onChange({ ...period, year: Number(event.target.value) })}>
      {projectReportYears(project).map((year) => <option key={year} value={year}>{year}</option>)}
    </Select></Field>
  </div>;
}
