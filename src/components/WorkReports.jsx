import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, Plus, RotateCcw, Trash2 } from "lucide-react";
import { api, jsonBody, openApiFilePreview } from "../api.mjs";
import {
  HOURS_TOLERANCE,
  clampActivityRows,
  createDefaultActivities,
  distributeActivitiesByWeights,
  getActivityHoursStatus,
  sumActivityHours,
} from "../activityUtils.mjs";
import { recalculateAllReportActivities } from "../reportRecalc.mjs";
import { calculateRoleMetrics, getHolidaysCountForMonth } from "../workReportRules.mjs";
import { downloadWorkReports } from "../workReportDownload.mjs";
import { printWorkReports } from "../workReportPrint.mjs";
import { canEditWorkReport, readWorkReportDraft, reportDraftRevision, workReportDraftStatus } from "../reportDraft.mjs";
import { reportPeriodLabel } from "../reportPeriod.mjs";
import { Button, Card, Field, Input, StatusBadge, Textarea, useTimedNotice } from "./Common.jsx";
import ReportPeriodFields from "./ReportPeriodFields.jsx";

const formatHours = (value) => `${Number(value || 0).toLocaleString("cs-CZ", { maximumFractionDigits: 2 })} h`;
const monthKey = (year, month) => `${year}-${String(month).padStart(2, "0")}`;
const initialAbsences = { vacation: 0, sickLeave: 0, otherObstacles: 0, otherObstaclesUnit: "days", doctorVisitHours: 0, holiday: 0 };

function expandAssignments(employee, positions) {
  return (employee.assignments || []).map((assignment) => {
    const position = positions.find((item) => item.id === assignment.positionId);
    return position ? {
      ...position, ...assignment, id: assignment.id, positionId: position.id, positionName: position.name,
      fte: assignment.fte ?? position.fte ?? 0,
      monthlyHours: assignment.monthlyHours ?? position.monthlyHours ?? 0,
      activities: assignment.activities || position.activities || [],
    } : null;
  }).filter((item) => item?.active !== false && item?.reportRequired);
}

export default function WorkReports({ employee, positions, project, reports, period, onPeriodChange, onRefresh, selfManaged = false, topLevel = false, canDelete = false }) {
  const draftKey = `mosty-work-report-${employee.id}-${monthKey(period.year, period.month)}`;
  const [absences, setAbsences] = useState(initialAbsences);
  const [activitiesByRole, setActivitiesByRole] = useState({});
  const [hydratedKey, setHydratedKey] = useState("");
  const [draftConflict, setDraftConflict] = useState(null);
  const [hasDraftEdits, setHasDraftEdits] = useState(false);
  const [draftStored, setDraftStored] = useState(false);
  const [expanded, setExpanded] = useState([]);
  const [expandedKey, setExpandedKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useTimedNotice();
  const roles = useMemo(() => expandAssignments(employee, positions), [employee, positions]);
  const totalFte = useMemo(() => Number(employee.globalFte || 0) || roles.filter((role) => role.allocationType === "fte").reduce((sum, role) => sum + Number(role.fte || 0), 0), [employee.globalFte, roles]);
  const reportViewKey = `${draftKey}:${roles.map((role) => role.id).join(",")}`;
  const reportsForPeriod = useMemo(() => reports.filter((item) => item.month === period.month && item.year === period.year), [reports, period.month, period.year]);
  const revision = reportDraftRevision(roles, reportsForPeriod);
  const hydrationKey = `${draftKey}:${revision}`;
  const periodLabel = reportPeriodLabel(period);
  const recipient = selfManaged ? "Vedoucí služby/programu" : "Odborný garant";

  useEffect(() => {
    if (expandedKey === reportViewKey) return;
    setExpanded(roles.map((role) => role.id));
    setExpandedKey(reportViewKey);
  }, [expandedKey, reportViewKey, roles]);

  useEffect(() => {
    if (hydratedKey === hydrationKey) return;
    const byAssignment = new Map();
    for (const report of reportsForPeriod) {
      if (!byAssignment.has(report.assignmentId)) byAssignment.set(report.assignmentId, report);
    }
    const editableRoles = roles.filter((role) => canEditWorkReport(byAssignment.get(role.id), topLevel));
    const saved = editableRoles.length ? readWorkReportDraft(window.localStorage, draftKey) : null;
    const draftStatus = workReportDraftStatus(saved, revision, reportsForPeriod.length > 0);
    const restored = draftStatus === "restore" ? saved : null;
    const serverAbsences = reportsForPeriod.find((report) => canEditWorkReport(report, topLevel))?.absences || reportsForPeriod[0]?.absences;
    const loadedAbsences = { ...initialAbsences, ...(restored?.absences || serverAbsences), holiday: getHolidaysCountForMonth(period.month, period.year) };
    const loadedActivities = {};
    for (const role of editableRoles) {
      const existingActivities = byAssignment.get(role.id)?.activities;
      const savedActivities = restored?.activitiesByRole[role.id];
      if (Array.isArray(savedActivities) || Array.isArray(existingActivities)) {
        loadedActivities[role.id] = Array.isArray(savedActivities) ? savedActivities : existingActivities;
        continue;
      }
      const metrics = calculateRoleMetrics({ role, positionDef: role, ...period, absences: loadedAbsences, totalFte });
      const defaults = createDefaultActivities(role);
      loadedActivities[role.id] = role.allocationType === "hours"
        ? defaults
        : distributeActivitiesByWeights(defaults, Math.max(0, metrics.maxHoursForRole - metrics.totalAbsenceHours));
    }
    setAbsences(loadedAbsences);
    setActivitiesByRole(loadedActivities);
    setDraftConflict(draftStatus === "conflict" ? saved : null);
    setHasDraftEdits(Boolean(restored));
    setDraftStored(Boolean(restored));
    setHydratedKey(hydrationKey);
  }, [draftKey, hydratedKey, hydrationKey, period, reportsForPeriod, revision, roles, totalFte, topLevel]);

  useEffect(() => {
    if (hydratedKey !== hydrationKey || !hasDraftEdits || draftConflict) return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify({ revision, absences, activitiesByRole }));
      setDraftStored(true);
    } catch {
      setDraftStored(false);
    }
  }, [draftKey, hydratedKey, hydrationKey, revision, absences, activitiesByRole, hasDraftEdits, draftConflict]);

  const roleReports = useMemo(() => roles.map((role) => {
    const existingReport = reportsForPeriod.find((item) => item.assignmentId === role.id);
    const locked = !canEditWorkReport(existingReport, topLevel);
    const roleAbsences = locked ? (existingReport.absences || {}) : absences;
    const metrics = calculateRoleMetrics({ role, positionDef: role, month: period.month, year: period.year, absences: roleAbsences, totalFte });
    const target = Math.max(0, metrics.maxHoursForRole - metrics.totalAbsenceHours);
    let activities = clampActivityRows(locked ? (existingReport.activities || []) : (activitiesByRole[role.id] || createDefaultActivities(role)));
    if (!locked && !activitiesByRole[role.id] && role.allocationType !== "hours") activities = distributeActivitiesByWeights(activities, target);
    const status = getActivityHoursStatus(activities, target, { maxOnly: role.allocationType === "hours" });
    return { role, metrics, target, activities, status, existingReport, locked, reportAbsences: roleAbsences };
  }), [roles, period, absences, activitiesByRole, totalFte, reportsForPeriod, topLevel]);

  const editableReports = roleReports.filter((item) => !item.locked);
  const allLocked = roleReports.length > 0 && editableReports.length === 0;
  const editingBlocked = hydratedKey !== hydrationKey || Boolean(draftConflict) || busy;
  const ready = editableReports.length > 0 && editableReports.every((item) => item.status.isBalanced);
  const positionNames = editableReports.map(({ role }) => role.positionName).join(", ");
  const count = editableReports.length;
  const reportCountLabel = count <= 1 ? "výkaz" : `${count} ${count <= 4 ? "výkazy" : "výkazů"}`;
  const summary = `${periodLabel} · ${positionNames}${topLevel ? "" : ` · ${recipient}`}`;

  const clearDraft = () => {
    try { window.localStorage.removeItem(draftKey); } catch { /* Local storage may be unavailable. */ }
    setHasDraftEdits(false);
    setDraftStored(false);
    setDraftConflict(null);
  };

  const restoreDraft = () => {
    setAbsences((current) => ({ ...current, ...draftConflict.absences, holiday: current.holiday }));
    setActivitiesByRole((current) => ({
      ...current,
      ...Object.fromEntries(editableReports
        .filter(({ role }) => Array.isArray(draftConflict.activitiesByRole[role.id]))
        .map(({ role }) => [role.id, draftConflict.activitiesByRole[role.id]])),
    }));
    setHasDraftEdits(true);
    setDraftConflict(null);
  };

  const updateActivities = (roleId, updater) => {
    setHasDraftEdits(true);
    setActivitiesByRole((previous) => {
      const role = roles.find((item) => item.id === roleId);
      const current = clampActivityRows(previous[roleId] || createDefaultActivities(role));
      return { ...previous, [roleId]: updater(current) };
    });
  };

  const updateAbsence = (field, value) => {
    const nextAbsences = { ...absences, [field]: Number(value) };
    setHasDraftEdits(true);
    setAbsences(nextAbsences);
    setActivitiesByRole((current) => recalculateAllReportActivities({
      roles,
      period,
      absences: nextAbsences,
      totalFte,
      activitiesByRole: current,
    }));
  };

  const submit = async () => {
    if (editingBlocked || !ready) return;
    if (!topLevel && editableReports.length > 1 && !window.confirm(`Předat ${reportCountLabel} ke kontrole?\n${summary}`)) return;
    setBusy(true); setNotice(null);
    try {
      await api("/api/work-reports/submit", { method: "POST", body: jsonBody({
        month: period.month, year: period.year, absences,
        reports: editableReports.map((report) => ({
          assignmentId: report.role.id, activities: report.activities,
          workedHours: sumActivityHours(report.activities), absenceHours: report.metrics.totalAbsenceHours,
        })),
      }) });
      clearDraft();
      setExpanded([]);
      setNotice({ type: "success", text: topLevel ? `Připraveno k podpisu · ${periodLabel}` : `Předáno ke kontrole · ${reportCountLabel} · ${periodLabel}` });
      await onRefresh();
    } catch (error) { setNotice({ type: "error", text: error.message }); }
    finally { setBusy(false); }
  };

  const printCurrentReports = async () => {
    setBusy(true); setNotice(null);
    try {
      const printable = roleReports.map((report) => report.locked ? report.existingReport : {
        ...(report.existingReport || {}),
        employeeId: employee.id,
        employeeName: employee.name,
        assignmentId: report.role.id,
        positionId: report.role.positionId,
        positionName: report.role.positionName,
        budgetCode: report.role.budgetCode,
        contractType: report.role.contractType,
        allocationType: report.role.allocationType,
        allocationLabel: report.role.allocationType === "hours" ? `${report.role.monthlyHours} h/měsíc` : `${report.role.fte} úv.`,
        fte: report.role.fte,
        monthlyHours: report.role.monthlyHours,
        month: period.month,
        year: period.year,
        absences: report.reportAbsences,
        activities: report.activities,
        workedHours: report.status.sumActivitiesHours,
        absenceHours: report.metrics.totalAbsenceHours,
        status: report.existingReport?.status || "draft",
      });
      if (topLevel) {
        await printWorkReports(printable, project, [employee], positions);
        setNotice({ type: "ok", text: "Výkaz byl otevřen k přímému tisku." });
      } else {
        await downloadWorkReports(printable, [employee], positions, project);
        setNotice({ type: "ok", text: "Výkazy byly připraveny ke stažení a tisku." });
      }
    } catch (error) { setNotice({ type: "error", text: error.message }); }
    finally { setBusy(false); }
  };

  const deleteExistingReport = async (report) => {
    if (!window.confirm(`Opravdu smazat výkaz ${report.employeeName} · ${report.positionName} · ${reportPeriodLabel(report)}?${report.driveFileId ? " Podepsané PDF na Disku Google se přesune do koše." : ""}`)) return;
    setBusy(true); setNotice(null);
    try {
      await api(`/api/work-reports/${report.id}`, { method: "DELETE" });
      setNotice({ type: "success", text: "Výkaz byl smazán." });
      await onRefresh();
    } catch (error) { setNotice({ type: "error", text: error.message }); } finally { setBusy(false); }
  };

  const withdrawReport = async (report) => {
    if (!window.confirm(`Zrušit předání výkazu ${report.positionName} za ${reportPeriodLabel(report)}?`)) return;
    setBusy(true); setNotice(null);
    try {
      await api(`/api/work-reports/${report.id}/withdraw`, {
        method: "PATCH", body: jsonBody({ expectedSubmission: report.submissionId || report.submittedAt || "" }),
      });
      setExpanded((current) => [...new Set([...current, report.assignmentId])]);
      setNotice({ type: "success", text: `Předání zrušeno · ${report.positionName} · ${reportPeriodLabel(report)}` });
      await onRefresh();
    } catch (error) {
      if (error.status === 409) await onRefresh();
      setNotice({ type: "error", text: error.message });
    } finally { setBusy(false); }
  };

  const previewSignedReport = async (report) => {
    setBusy(true); setNotice(null);
    try {
      await openApiFilePreview(`/api/work-reports/${report.id}/signed-file`);
    } catch (error) { setNotice({ type: "error", text: error.message }); } finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-5xl space-y-3">
    <Card title={`Moje výkazy · ${periodLabel}`} subtitle="Po změně dovolené nebo nemoci se hodiny přepočítají automaticky.">
      {notice && <div role={notice.type === "error" ? "alert" : "status"} className={`mb-3 flex gap-2 rounded-lg p-3 text-sm font-semibold ${notice.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{notice.type === "error" ? <AlertCircle size={18}/> : <CheckCircle2 size={18}/>} {notice.text}</div>}
      <div className="grid gap-2 md:grid-cols-2">
        <ReportPeriodFields period={period} onChange={onPeriodChange} project={project}/>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Dovolená (dny)"><Input type="number" min="0" step="0.5" value={absences.vacation} disabled={allLocked || editingBlocked} onChange={(event) => updateAbsence("vacation", event.target.value)}/></Field>
          <Field label="Nemoc (dny)"><Input type="number" min="0" step="0.5" value={absences.sickLeave} disabled={allLocked || editingBlocked} onChange={(event) => updateAbsence("sickLeave", event.target.value)}/></Field>
        </div>
      </div>
      {draftConflict && <div role="alert" className="mt-3 space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
        <p>V tomto prohlížeči máte rozepsané změny. Vyberte, kterou verzi chcete upravovat.</p>
        <div className="flex flex-wrap gap-2"><Button onClick={restoreDraft}>Obnovit rozepsané změny</Button><Button variant="secondary" onClick={clearDraft}>Použít uložený výkaz</Button></div>
      </div>}
      {hasDraftEdits && <p role="status" className="mt-2 text-xs text-slate-600">{draftStored ? "Koncept uložen v tomto prohlížeči." : "Koncept se nepodařilo uložit v prohlížeči."}</p>}
    </Card>

    <section className="space-y-2">
      <h2 className="px-1 text-base font-bold text-slate-950">Vykázané činnosti</h2>
    {roleReports.map((report) => <section key={report.role.id} className="rounded-xl border border-blue-300 bg-white p-3 shadow-sm">
      <div className="-mx-3 -mt-3 flex flex-col gap-2 rounded-t-xl border-b border-blue-200 bg-blue-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div><h3 className="text-base font-bold text-slate-950">{report.role.positionName}</h3><p className="text-xs text-slate-500">{report.role.allocationType === "hours" ? `${report.role.monthlyHours} h/měsíc` : `${report.role.fte} úvazku`}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          {report.existingReport && <StatusBadge status={report.existingReport.status} label={{ submitted: "Čeká na schválení", returned: "Vráceno k úpravě" }[report.existingReport.status]}/>}
          <Button compact variant="secondary" aria-expanded={expanded.includes(report.role.id)} onClick={() => setExpanded((ids) => ids.includes(report.role.id) ? ids.filter((id) => id !== report.role.id) : [...ids, report.role.id])}>{expanded.includes(report.role.id) ? "Skrýt činnosti" : "Zobrazit činnosti"}</Button>
          {report.existingReport?.status === "submitted" && <Button compact variant="secondary" className="!min-h-11 sm:!min-h-9" disabled={busy} onClick={() => withdrawReport(report.existingReport)}><RotateCcw className="mr-1 inline" size={14}/>Zrušit předání</Button>}
          {(report.existingReport?.driveFileId || report.existingReport?.localFilePath) && <Button compact variant="secondary" disabled={busy} onClick={() => previewSignedReport(report.existingReport)}><Eye className="mr-1 inline" size={14}/>Zobrazit podepsané PDF</Button>}
          {canDelete && report.existingReport && <details className="relative">
            <summary className="flex min-h-10 cursor-pointer items-center rounded-md px-2 text-xs font-bold text-slate-700">Další akce</summary>
            <div className="absolute right-0 z-10 rounded-md border bg-white p-2 shadow-lg">
              <Button compact variant="danger" className="whitespace-nowrap" disabled={busy} onClick={() => deleteExistingReport(report.existingReport)}><Trash2 className="mr-1 inline" size={14}/>Smazat výkaz</Button>
            </div>
          </details>}
        </div>
      </div>
      {report.existingReport?.status === "returned" && report.existingReport.managerComment && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><strong>{report.existingReport.reviewedByRole === "director" ? "Poznámka Vedoucí služby/programu:" : "Poznámka Odborného garanta:"}</strong> {report.existingReport.managerComment}</div>}
      <div className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${report.status.isBalanced ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"}`}><span>Zapsáno <strong>{formatHours(report.status.sumActivitiesHours)}</strong> {report.role.allocationType === "hours" ? `z max. ${formatHours(report.target)}` : `z ${formatHours(report.target)}`}</span><strong>{report.role.allocationType === "hours" ? report.status.isBalanced ? "V limitu" : report.status.sumActivitiesHours <= HOURS_TOLERANCE ? "Zadejte hodiny" : `Překročeno o ${formatHours(report.status.exceededHours)}` : report.status.isBalanced ? "Hodiny sedí" : `Rozdíl ${formatHours(Math.abs(report.status.diff))}`}</strong></div>
      {expanded.includes(report.role.id) && <div className="mt-3">
        <div className="hidden grid-cols-[1fr_100px_36px] gap-2 px-1 pb-1 text-xs font-semibold text-slate-500 md:grid"><span>Činnost</span><span>Hodiny</span><span></span></div>
        {report.activities.map((activity, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_76px_36px] gap-2 border-t border-slate-100 py-1.5 first:border-t-0 md:grid-cols-[1fr_100px_36px]">
          <Textarea aria-label={`Činnost ${index + 1}`} compact rows="1" value={activity.desc} disabled={report.locked || editingBlocked} onChange={(event) => updateActivities(report.role.id, (items) => items.map((item, i) => i === index ? { ...item, desc: event.target.value } : item))}/>
          <Input aria-label={`Hodiny pro činnost ${index + 1}`} type="number" min="0" step="0.01" value={activity.hours || ""} disabled={report.locked || editingBlocked} onChange={(event) => updateActivities(report.role.id, (items) => items.map((item, i) => i === index ? { ...item, hours: Number(event.target.value) } : item))}/>
          <button aria-label="Odstranit činnost" disabled={report.locked || editingBlocked || report.activities.length <= 1} onClick={() => updateActivities(report.role.id, (items) => items.filter((_, i) => i !== index))} className="min-h-9 rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"><Trash2 size={17}/></button>
        </div>)}
        <div className="mt-2 flex flex-wrap gap-2"><Button variant="secondary" disabled={report.locked || editingBlocked || report.activities.length >= 10} onClick={() => updateActivities(report.role.id, (items) => [...items, { desc: "", hours: 0 }])}><Plus className="mr-1 inline" size={16}/>Přidat činnost</Button>{report.role.allocationType !== "hours" && <Button variant="secondary" disabled={report.locked || editingBlocked} onClick={() => updateActivities(report.role.id, (items) => distributeActivitiesByWeights(items, report.target))}>Přepočítat hodiny</Button>}</div>
      </div>}
    </section>)}</section>

    <Card tone="blue" title={topLevel ? "Uložení k podpisu" : "Předání ke kontrole"}>
      {editableReports.length > 0 && <p className="mb-2 text-sm text-slate-700">{summary}</p>}
      {allLocked && <p className="mb-2 text-sm text-slate-700">Pro toto období jsou všechny výkazy již předané nebo zpracované.</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button className="!min-h-11 w-full sm:!min-h-9 sm:w-auto" disabled={!ready || editingBlocked} onClick={submit}>{topLevel ? `Uložit ${reportCountLabel} k podpisu` : `Předat ${reportCountLabel} ke kontrole`}</Button>
        <Button variant="secondary" disabled={editingBlocked || !roleReports.length} onClick={printCurrentReports}>{topLevel ? "Vytisknout výkazy" : "Stáhnout Excel (ZIP)"}</Button>
      </div>
      {!roles.length && <p className="mt-3 text-sm text-red-700">Nemáte přiřazenou pozici, pro kterou se vytváří výkaz.</p>}
      {editableReports.some((item) => !item.status.isBalanced) && <p className="mt-3 text-sm text-red-700">Před předáním doplňte nebo opravte hodiny v nevyhovujících výkazech. U DPP/DPČ stačí libovolný kladný rozsah do přiřazeného maxima.</p>}
    </Card>
  </div>;
}
