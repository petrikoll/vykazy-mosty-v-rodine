import React, { useEffect, useMemo, useRef, useState } from "react";
import { useGuardedState } from "../unsavedChanges.jsx";
import { CheckCircle2, Download, Eye, RotateCcw, Trash2, X } from "lucide-react";
import { api, jsonBody, openApiFilePreview } from "../api.mjs";
import { downloadWorkReports } from "../workReportDownload.mjs";
import { printWorkReports } from "../workReportPrint.mjs";
import { reportPeriodLabel } from "../reportPeriod.mjs";
import WorkReports from "./WorkReports.jsx";
import ReportPeriodFields from "./ReportPeriodFields.jsx";
import { Button, Card, Empty, Field, Notice, Select, SectionTabs, StatusBadge, Textarea, useTimedNotice } from "./Common.jsx";
import SignedReportUpload from "./SignedReportUpload.jsx";

const acceptedStatuses = new Set(["submitted", "ready_for_signature", "approved", "printed", "signed_archived"]);
const formatHours = (value) => Number(value || 0).toLocaleString("cs-CZ", { maximumFractionDigits: 2 });
const formatDateTime = (value) => value
  ? new Intl.DateTimeFormat("cs-CZ", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
  : "—";

function ReportDetail({ report, reviewerRole, busy, error, canReview, onClose, onDelete, onDownload, onPreview, onStatusChange }) {
  const [returnNote, setReturnNote, , noteGuard] = useGuardedState("");
  const dialogRef = useRef(null);
  const close = () => { if (!busy && noteGuard.confirmDiscard()) onClose(); };
  const absences = report.absences || {};
  const canReturn = canReview && report.status === "submitted";
  const statusLabel = { submitted: "Čeká na schválení", returned: "Vráceno k úpravě" }[report.status];

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog ref={dialogRef} aria-labelledby="work-report-detail-title"
    onCancel={(event) => { event.preventDefault(); close(); }}
    className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-4xl overflow-auto rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/60 sm:max-h-[calc(100dvh-4rem)]">
    <div className="min-w-0">
      <header className="flex items-start justify-between gap-4 border-b border-slate-200 p-5">
        <div>
          <div className="mb-2"><StatusBadge status={report.status} label={statusLabel}/></div>
          <h2 id="work-report-detail-title" className="break-words text-xl font-bold text-slate-900">{report.employeeName}</h2>
          <p className="text-sm text-slate-600">{report.positionName} · {reportPeriodLabel(report)}</p>
        </div>
        <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" onClick={close} aria-label="Zavřít detail"><X size={22}/></button>
      </header>

      <div className="space-y-4 p-3 sm:p-5">
        {report.managerComment && <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"><strong>{report.reviewedByName ? `Poznámka · ${report.reviewedByName}:` : reviewerRole === "director" ? "Poznámka Vedoucí služby/programu:" : "Poznámka Odborného garanta:"}</strong><div className="mt-1 whitespace-pre-wrap">{report.managerComment}</div></div>}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Odpracováno</div><div className="mt-1 text-lg font-bold">{formatHours(report.workedHours)} h</div></div>
          <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Nepřítomnost</div><div className="mt-1 text-lg font-bold">{formatHours(report.absenceHours)} h</div></div>
          <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Rozsah pozice</div><div className="mt-1 text-lg font-bold">{report.allocationLabel}</div></div>
          <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs font-semibold uppercase text-slate-500">Předáno</div><div className="mt-1 text-sm font-bold">{formatDateTime(report.submittedAt)}</div></div>
        </div>

        <section>
          <h3 className="mb-2 font-bold text-slate-900">Vykázané činnosti</h3>
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <table className="record-table w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">Činnost</th><th className="w-16 p-3 text-right sm:w-28">Hodiny</th></tr></thead>
              <tbody>{(report.activities || []).map((activity, index) => <tr key={index} className="border-t border-slate-100"><td className="whitespace-pre-wrap break-words p-3 [overflow-wrap:anywhere]">{activity.desc}</td><td className="p-3 text-right font-bold">{formatHours(activity.hours)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>

        <section>
          <h3 className="mb-2 font-bold text-slate-900">Nepřítomnosti</h3>
          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-3">Dovolená: <strong>{formatHours(absences.vacation)} dne</strong></div>
            <div className="rounded-lg border border-slate-200 p-3">Nemoc: <strong>{formatHours(absences.sickLeave)} dne</strong></div>
            <div className="rounded-lg border border-slate-200 p-3">Svátek: <strong>{formatHours(absences.holiday)} dne</strong></div>
            <div className="rounded-lg border border-slate-200 p-3">Jiné překážky: <strong>{formatHours(absences.otherObstacles)} {absences.otherObstaclesUnit === "hours" ? "h" : "dne"}</strong></div>
            <div className="rounded-lg border border-slate-200 p-3">Lékař: <strong>{formatHours(absences.doctorVisitHours)} h</strong></div>
          </div>
        </section>

        {canReturn && <section className="rounded-xl border border-slate-200 p-3 sm:p-4">
          <Field label="Důvod vrácení" hint="Povinný pouze při vrácení. Pracovník jej uvidí u výkazu.">
            <Textarea value={returnNote} disabled={busy} onChange={(event) => setReturnNote(event.target.value)} placeholder="Popište, proč výkaz vracíte."/>
          </Field>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button className="!min-h-11 sm:!min-h-9" disabled={busy} onClick={() => onStatusChange(report, "approved", "")}><CheckCircle2 className="mr-1 inline" size={16}/>Schválit výkaz</Button>
            <Button variant="secondary" className="!min-h-11 sm:!min-h-9" disabled={busy || !returnNote.trim()} onClick={() => onStatusChange(report, "returned", returnNote.trim())}><RotateCcw className="mr-1 inline" size={16}/>Vrátit k úpravě</Button>
          </div>
        </section>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      </div>

      <footer className="flex flex-wrap items-start gap-2 border-t border-slate-200 p-3 sm:p-5">
        <Button variant="secondary" disabled={busy} onClick={() => onDownload(report)}><Download className="mr-1 inline" size={16}/>Stáhnout Excel (ZIP)</Button>
        {(report.driveFileId || report.localFilePath) && <Button variant="secondary" disabled={busy} onClick={() => onPreview(report)}><Eye className="mr-1 inline" size={16}/>Zobrazit podepsané PDF</Button>}
        <details className="rounded-lg border border-slate-200">
          <summary className="min-h-10 cursor-pointer px-3 py-2 text-sm font-bold text-slate-700">Další akce</summary>
          <div className="p-2"><Button variant="danger" disabled={busy} onClick={() => onDelete(report)}><Trash2 className="mr-1 inline" size={16}/>Smazat výkaz</Button></div>
        </details>
      </footer>
    </div>
  </dialog>;
}

function ReportsTable({ rows, busy, onSelect, pending = false }) {
  return <table role="table" className="w-full text-left text-sm">
    <thead className="sr-only xl:not-sr-only xl:table-header-group"><tr className="border-b text-slate-500">
      <th className="p-2">Pracovník</th><th className="p-2">Projektová pozice</th><th className="p-2">Rozsah</th>
      <th className="p-2">Stav</th><th className="p-2">Datum předání</th><th className="p-2 text-right">Akce</th>
    </tr></thead>
    <tbody role="rowgroup" className="block xl:table-row-group">{rows.map((row) => {
      const awaitingReview = row.status === "submitted";
      const reviewer = row.employee.appRole === "manager" ? "Vedoucí služby/programu" : row.employee.appRole === "worker" ? "Odborný garant" : "";
      const actionLabel = pending ? "Zkontrolovat výkaz" : "Zobrazit výkaz";
      return <tr role="row" key={row.report?.id || `${row.employee.id}-${row.assignment.id}`} className="grid grid-cols-2 items-center gap-x-3 gap-y-1 border-b border-slate-200 px-2 py-2.5 last:border-b-0 xl:table-row xl:p-0">
        <td role="cell" className="col-span-2 break-words font-bold text-slate-900 xl:p-2">{row.employee.name}</td>
        <td role="cell" className="min-w-0 break-words xl:p-2">{row.position.name}</td>
        <td role="cell" className="text-right text-slate-600 xl:p-2 xl:text-left">{row.position.allocationType === "hours" ? `${row.assignment.monthlyHours ?? row.position.monthlyHours ?? row.report?.monthlyHours ?? 0} h/měsíc` : `${row.assignment.fte ?? row.position.fte ?? row.report?.fte ?? 0} úv.`}</td>
        <td role="cell" className="min-w-0 xl:p-2">
          <StatusBadge status={row.status} label={awaitingReview ? "Čeká na schválení" : row.status === "returned" ? "Vráceno k úpravě" : undefined}/>
          {awaitingReview && reviewer && <div className="mt-0.5 text-xs text-slate-600">{reviewer}</div>}
        </td>
        <td role="cell" className="order-last col-span-2 text-xs text-slate-600 xl:p-2 xl:text-sm">{row.report?.submittedAt && <span className="xl:hidden">Předáno </span>}{row.report?.submittedAt ? formatDateTime(row.report.submittedAt) : <span className="hidden xl:inline">—</span>}</td>
        <td role="cell" className="text-right xl:p-2">{row.report && <Button variant={pending ? "primary" : "secondary"} className="!min-h-11 text-xs sm:text-sm" disabled={busy} onClick={() => onSelect(row.report)}><Eye className="mr-1 hidden align-text-bottom sm:inline" size={16}/>{actionLabel}</Button>}</td>
      </tr>;
    })}</tbody>
  </table>;
}

export default function ManagerReports({ portal, positions, project, period, onPeriodChange, view, onViewChange, employeeFilter, onEmployeeFilterChange, onRefresh }) {
  const isDirector = portal.employee.appRole === "director";
  const isProjectManager = portal.employee.appRole === "project_manager";
  const isAdmin = ["manager", "director", "project_manager"].includes(portal.employee.appRole);
  const [selectedReport, setSelectedReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useTimedNotice();

  const rows = useMemo(() => {
    const visibleEmployees = portal.employees.filter((employee) => employee.id !== portal.employee.id
      && employee.active !== false
      && (isAdmin || employee.appRole === "worker"));
    const expectedRows = visibleEmployees.flatMap((employee) => (employee.assignments || []).map((assignment) => {
      const position = positions.find((item) => item.id === assignment.positionId);
      if (!position || position.active === false || !position.reportRequired) return null;
      const report = portal.workReports.find((item) => item.employeeId === employee.id
        && item.assignmentId === assignment.id && item.month === period.month && item.year === period.year);
      return { employee, assignment, position, report, status: report?.status || "missing" };
    }).filter(Boolean));

    if (!isAdmin) {
      return expectedRows.sort((a, b) => a.employee.name.localeCompare(b.employee.name, "cs") || a.position.name.localeCompare(b.position.name, "cs"));
    }

    const representedReportIds = new Set(expectedRows.map((row) => row.report?.id).filter(Boolean));
    const storedRows = portal.workReports
      .filter((report) => report.employeeId !== portal.employee.id
        && report.month === period.month
        && report.year === period.year
        && !representedReportIds.has(report.id))
      .map((report) => {
        const employee = portal.employees.find((item) => item.id === report.employeeId) || {
          id: report.employeeId,
          name: report.employeeName,
          appRole: "worker",
        };
        const position = positions.find((item) => item.id === report.positionId) || {
          id: report.positionId,
          name: report.positionName,
          allocationType: report.allocationType,
          monthlyHours: report.monthlyHours,
          fte: report.fte,
        };
        return {
          employee,
          assignment: {
            id: report.assignmentId || report.id,
            monthlyHours: report.monthlyHours,
            fte: report.fte,
          },
          position,
          report,
          status: report.status,
        };
      });

    return [...expectedRows, ...storedRows]
      .sort((a, b) => a.employee.name.localeCompare(b.employee.name, "cs") || a.position.name.localeCompare(b.position.name, "cs"));
  }, [portal.employee.id, portal.employees, portal.workReports, positions, period, isAdmin]);

  const employeeOptions = [...new Map(rows.map(({ employee }) => [employee.id, employee.name]))];
  const selectedEmployee = employeeFilter && portal.employees.find((employee) => employee.id === employeeFilter);
  if (selectedEmployee && !employeeOptions.some(([id]) => id === selectedEmployee.id)) {
    employeeOptions.unshift([selectedEmployee.id, selectedEmployee.name]);
  }
  const visibleRows = employeeFilter ? rows.filter((row) => row.employee.id === employeeFilter) : rows;
  const receivedCount = visibleRows.filter((row) => acceptedStatuses.has(row.status)).length;
  const approvedReports = visibleRows
    .filter((row) => row.report && ["approved", "printed", "signed_archived"].includes(row.status))
    .map((row) => row.report);
  const canReviewReport = (report) => {
    const owner = portal.employees.find((employee) => employee.id === report?.employeeId);
    return Boolean(report && (isDirector ? owner?.appRole === "manager" : !isProjectManager && owner?.appRole === "worker"));
  };
  const pendingRows = visibleRows.filter((row) => row.report?.status === "submitted" && canReviewReport(row.report));
  const pendingReportIds = new Set(pendingRows.map((row) => row.report.id));
  const otherRows = visibleRows.filter((row) => !row.report || !pendingReportIds.has(row.report.id));
  const openReport = (report) => { setMessage(""); setSelectedReport(report); };

  const changeStatus = async (report, status, comment) => {
    setBusy(true); setMessage("");
    try {
      const result = await api(`/api/work-reports/${report.id}/status`, {
        method: "PATCH", body: jsonBody({ status, comment, expectedSubmission: report.submissionId || report.submittedAt || "" }),
      });
      setSelectedReport(null);
      setNotice({ type: "success", text: `${status === "returned" ? "Vráceno k úpravě" : "Výkaz schválen"} · ${result.report.positionName} · ${reportPeriodLabel(result.report)}` });
      await onRefresh();
    } catch (error) {
      if (error.status === 409) {
        setSelectedReport(null);
        await onRefresh();
      }
      setMessage(error.message);
    } finally { setBusy(false); }
  };

  const download = async (report) => {
    setBusy(true); setMessage("");
    try {
      await downloadWorkReports([report], portal.employees, positions, project);
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };

  const printApproved = async () => {
    setBusy(true); setMessage("");
    try {
      await printWorkReports(approvedReports, project, portal.employees, positions);
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };

  const previewSignedReport = async (report) => {
    setBusy(true); setMessage("");
    try {
      await openApiFilePreview(`/api/work-reports/${report.id}/signed-file`);
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };

  const deleteReport = async (report) => {
    if (!window.confirm(`Opravdu smazat výkaz ${report.employeeName} · ${report.positionName} · ${reportPeriodLabel(report)}?${report.driveFileId ? " Podepsané PDF na Disku Google se přesune do koše." : ""}`)) return;
    setBusy(true); setMessage(""); setNotice(null);
    try {
      await api(`/api/work-reports/${report.id}`, { method: "DELETE" });
      setSelectedReport(null);
      setNotice({ type: "success", text: "Výkaz byl smazán." });
      await onRefresh();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  };

  const viewSwitch = isProjectManager ? null : <SectionTabs label="Výkazy práce" value={view} onChange={onViewChange} items={[
    { value: "team", label: "Výkazy týmu" },
    { value: "own", label: "Moje výkazy" },
  ]}/>;

  if (!isProjectManager && view === "own") {
    return <div className="space-y-3">
      {viewSwitch}
      <WorkReports
        employee={portal.employee}
        positions={positions}
        project={project}
        reports={portal.workReports.filter((item) => item.employeeId === portal.employee.id)}
        period={period}
        onPeriodChange={onPeriodChange}
        onRefresh={onRefresh}
        selfManaged={!isDirector}
        topLevel={isDirector}
        canDelete={true}
      />
    </div>;
  }

  return <div className="space-y-3">
    {viewSwitch}
    <Notice notice={notice}/>
    {message && !selectedReport && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{message}</div>}
    <Card title={`Výkazy týmu · ${reportPeriodLabel(period)}`} subtitle={`${receivedCount} z ${visibleRows.length} očekávaných výkazů je předáno nebo zpracováno.`}>
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <ReportPeriodFields period={period} onChange={onPeriodChange} project={project}/>
        <Field label="Pracovník"><Select value={employeeFilter} onChange={(event) => onEmployeeFilterChange(event.target.value)}>
          <option value="">Všichni pracovníci</option>
          {employeeOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Select></Field>
      </div>
      {!visibleRows.length ? <Empty>Pro vybraný měsíc a pracovníka nejsou žádné výkazy.</Empty> : <div className="space-y-3">
        {pendingRows.length > 0 && <section className="overflow-hidden rounded-xl border border-amber-300 bg-amber-50/60">
          <div className="border-b border-amber-200 px-3 py-2">
            <h3 className="text-sm font-bold text-slate-900">Čeká na vaše schválení ({pendingRows.length})</h3>
          </div>
          <div className="bg-white px-2"><ReportsTable rows={pendingRows} busy={busy} onSelect={openReport} pending/></div>
        </section>}
        <section>
          {pendingRows.length > 0 && <h3 className="mb-2 text-sm font-bold text-slate-900">Ostatní výkazy v měsíci ({otherRows.length})</h3>}
          {otherRows.length ? <ReportsTable rows={otherRows} busy={busy} onSelect={openReport}/> : <Empty>Všechny výkazy nyní čekají na vaše schválení.</Empty>}
        </section>
      </div>}
      <div className="mt-4 flex justify-end"><Button disabled={busy || !approvedReports.length} onClick={printApproved}><Download className="mr-1 inline" size={16}/>Vytisknout schválené výkazy ({approvedReports.length})</Button></div>
    </Card>

    <SignedReportUpload
      onRefresh={onRefresh}
      canOpenDrive={isDirector || isProjectManager}
      driveFolderUrl={portal.google.driveFolderUrl}
      driveConfigured={portal.google.driveConfigured}
      period={period}
      project={project}
      subtitle={isDirector
        ? "Vedoucí služby/programu může nahrát společný PDF, několik samostatných PDF nebo ZIP. Nabídnou se schválené výkazy Odborného garanta i její vlastní výkaz připravený k podpisu."
        : isProjectManager
          ? "Projektový manažer může nahrát podepsané, již schválené výkazy Odborného garanta. Vlastní výkaz nemá."
        : "Odborný garant může nahrát společný PDF, několik samostatných PDF nebo ZIP. Nabídnou se schválené výkazy pracovníků a vlastní schválený výkaz."}
    />
    {selectedReport && <ReportDetail report={selectedReport} reviewerRole={portal.employee.appRole} busy={busy} error={message} canReview={canReviewReport(selectedReport)} onClose={() => { setMessage(""); setSelectedReport(null); }} onDelete={deleteReport} onDownload={download} onPreview={previewSignedReport} onStatusChange={changeStatus}/>}
  </div>;
}
