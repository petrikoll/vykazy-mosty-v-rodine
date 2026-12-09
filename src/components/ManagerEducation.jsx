import { confirmUnsavedChanges } from "../unsavedChanges.jsx";
import { dateRangesOverlap } from "../dashboardRange.mjs";
import { isEducationEligible } from "../educationEligibility.mjs";
import React, { useMemo, useState } from "react";
import { ClipboardCheck, Eye, Trash2 } from "lucide-react";
import { api, jsonBody, openApiFilePreview } from "../api.mjs";
import Education from "./Education.jsx";
import EmployeeEvaluation from "./EmployeeEvaluation.jsx";
import SummaryFilter from "./SummaryFilter.jsx";
import { Button, Card, Empty, Field, Modal, Notice, Select, SectionTabs, StatusBadge, useTimedNotice } from "./Common.jsx";

const educationYears = [2026, 2027, 2028, 2029];
const formatHours = (value) => Number(value || 0).toLocaleString("cs-CZ", { maximumFractionDigits: 2 });
const formatMoney = (value) => `${Number(value || 0).toLocaleString("cs-CZ")} Kč`;

export default function ManagerEducation({ portal, positions, project, context, onRefresh }) {
  const isDirector = portal.employee.appRole === "director";
  const isProjectManager = portal.employee.appRole === "project_manager";
  const isAdmin = isDirector || isProjectManager;
  const canDelete = ["director", "project_manager", "manager"].includes(portal.employee.appRole);
  const [summaryFilter, setSummaryFilter] = useState(context);
  const [tab, setTab] = useState(context?.tab || "evaluations");
  const [year, setYear] = useState(context?.year || (context?.dateTo ? Number(context.dateTo.slice(0, 4)) : new Date().getFullYear()));
  const filterEmployeeId = summaryFilter?.employeeId;
  const filterByDates = tab === "records" && Boolean(summaryFilter?.dateFrom && summaryFilter?.dateTo);
  const [notice, setNotice] = useTimedNotice();
  const [busy, setBusy] = useState(false);
  const accessibleEmployees = useMemo(() => portal.employees
    .filter((employee) => employee.active !== false
      && employee.appRole !== "project_manager"
      && (isAdmin || employee.appRole === "worker" || employee.id === portal.employee.id))
    .sort((a, b) => a.name.localeCompare(b.name, "cs")), [portal.employee.id, portal.employees, isAdmin]);
  const [dialog, setDialog] = useState(null);
  const educationEmployees = useMemo(() => accessibleEmployees.filter(employee => isEducationEligible(employee, positions)), [accessibleEmployees, positions]);
  const [recordEmployeeId, setRecordEmployeeId] = useState(() => context?.employeeId || accessibleEmployees.find((employee) => employee.appRole === "worker")?.id || accessibleEmployees[0]?.id || "");
  const evaluationEmployees = useMemo(() => accessibleEmployees.filter((employee) => employee.appRole !== "director"), [accessibleEmployees]);

  const rows = useMemo(() => educationEmployees
    .filter((employee) => !filterEmployeeId || employee.id === filterEmployeeId).map((employee) => {
    const plan = portal.educationPlans.find((item) => item.employeeId === employee.id && item.year === year);
    const plannedHours = (plan?.plannedActivities || []).reduce((sum, activity) => sum + Number(activity.hours || 0), 0);
    const plannedCost = (plan?.plannedActivities || []).reduce((sum, activity) => sum + Number(activity.estimatedCost || 0), 0);
    return { employee, plan, plannedHours, plannedCost };
  }), [educationEmployees, filterEmployeeId, portal.educationPlans, year]);
  const evaluationRows = useMemo(() => evaluationEmployees
    .filter((employee) => !filterEmployeeId || employee.id === filterEmployeeId).map((employee) => ({
    employee,
    evaluation: portal.employeeEvaluations.find((item) => item.employeeId === employee.id && item.year === year),
    plan: portal.educationPlans.find((item) => item.employeeId === employee.id && item.year === year),
  })), [evaluationEmployees, filterEmployeeId, portal.educationPlans, portal.employeeEvaluations, year]);

  const yearRecords = useMemo(() => portal.educationRecords
    .filter((record) => educationEmployees.some((employee) => employee.id === record.employeeId)
      && (!filterEmployeeId || record.employeeId === filterEmployeeId)
      && (filterByDates
        ? dateRangesOverlap(record.dateFrom || record.date, record.dateTo || record.dateFrom || record.date, summaryFilter.dateFrom, summaryFilter.dateTo)
        : String(record.dateFrom || record.date || "").startsWith(String(year))))
    .toSorted((a, b) => String(b.dateFrom || b.date).localeCompare(String(a.dateFrom || a.date))),
  [educationEmployees, filterEmployeeId, filterByDates, summaryFilter, portal.educationRecords, year]);
  const totalRecordedHours = yearRecords.reduce((sum, record) => sum + Number(record.hours || 0), 0);
  const approvedCost = rows.filter((row) => row.plan?.status === "approved").reduce((sum, row) => sum + row.plannedCost, 0);
  const selectedEmployee = accessibleEmployees.find((employee) => employee.id === dialog?.employeeId);
  const recordEmployee = educationEmployees.find((employee) => employee.id === recordEmployeeId) || educationEmployees[0];

  const employeePlans = (employee) => portal.educationPlans.filter((item) => item.employeeId === employee.id);
  const employeeRecords = (employee) => portal.educationRecords.filter((item) => item.employeeId === employee.id);
  const employeeEvaluations = (employee) => portal.employeeEvaluations.filter((item) => item.employeeId === employee.id);
  const evaluationFor = (employee, targetYear = year) => portal.employeeEvaluations.find((item) => item.employeeId === employee.id && item.year === targetYear);
  const planFor = (employee, targetYear = year) => portal.educationPlans.find((item) => item.employeeId === employee.id && item.year === targetYear);
  const canEditEvaluation = (employee) => isDirector ? employee.appRole === "manager" : portal.employee.appRole === "manager" && employee.appRole === "worker";
  const canEditPlan = (employee) => isDirector
    || (isProjectManager && !["manager", "project_manager"].includes(employee.appRole))
    || (portal.employee.appRole === "manager" && (employee.appRole === "worker" || employee.id === portal.employee.id));
  const openDialog = (employeeId, view) => setDialog({ employeeId, view });
  const linkRecord = async (recordId, plannedActivityId) => {
    setBusy(true); setNotice(null);
    try {
      await api(`/api/education-records/${recordId}/link`, { method: "PATCH", body: jsonBody({ plannedActivityId }) });
      setNotice({ type: "success", text: plannedActivityId ? "Vzdělávání bylo propojeno s plánem." : "Vzdělávání bylo od plánu odpojeno." });
      await onRefresh();
    } catch (error) { setNotice({ type: "error", text: error.message }); } finally { setBusy(false); }
  };
  const deletePlan = async (plan, employee) => {
    if (!window.confirm(`Opravdu smazat vzdělávací plán pracovníka ${employee.name} pro rok ${plan.year}? Propojená uskutečněná vzdělávání zůstanou zachována, ale od plánu se odpojí.`)) return;
    setBusy(true); setNotice(null);
    try {
      await api(`/api/education-plans/${plan.id}`, { method: "DELETE" });
      if (dialog?.employeeId === employee.id) setDialog(null);
      setNotice({ type: "success", text: "Vzdělávací plán byl smazán." });
      await onRefresh();
    } catch (error) { setNotice({ type: "error", text: error.message }); } finally { setBusy(false); }
  };
  const deleteEducationRecord = async (record) => {
    if (!window.confirm(`Opravdu smazat vzdělávání „${record.title}“ pracovníka ${record.employeeName}?${record.driveFileId ? " Přiložený soubor na Google Disku se přesune do koše." : ""}`)) return;
    setBusy(true); setNotice(null);
    try {
      await api(`/api/education-records/${record.id}`, { method: "DELETE" });
      setNotice({ type: "success", text: "Záznam vzdělávání byl smazán." });
      await onRefresh();
    } catch (error) { setNotice({ type: "error", text: error.message }); } finally { setBusy(false); }
  };
  const deleteEvaluation = async (evaluation, employee) => {
    if (!window.confirm(`Opravdu smazat hodnocení pracovníka ${employee.name} pro rok ${evaluation.year}? Vzdělávací plán zůstane zachován, ale vazba na hodnocení se odstraní.`)) return;
    setBusy(true); setNotice(null);
    try {
      await api(`/api/employee-evaluations/${evaluation.id}`, { method: "DELETE" });
      if (dialog?.employeeId === employee.id) setDialog(null);
      setNotice({ type: "success", text: "Hodnocení zaměstnance bylo smazáno." });
      await onRefresh();
    } catch (error) { setNotice({ type: "error", text: error.message }); } finally { setBusy(false); }
  };
  const previewCertificate = async (record) => {
    setNotice(null);
    try {
      await openApiFilePreview(`/api/education-records/${record.id}/certificate`);
    } catch (error) { setNotice({ type: "error", text: error.message }); }
  };
  const planActivitiesFor = (record) => {
    const recordYear = Number(String(record.dateFrom || record.date).slice(0, 4));
    return portal.educationPlans.find((plan) => plan.employeeId === record.employeeId && plan.year === recordYear)?.plannedActivities || [];
  };

  return <div className="space-y-3">
    <Notice notice={notice}/>
    <SectionTabs label="Hodnocení a vzdělávání" value={tab} onChange={setTab} items={[
      { value: "evaluations", label: "Hodnocení" },
      { value: "plans", label: "Vzdělávací plány" },
      { value: "records", label: "Absolvované vzdělávání" },
    ]}/>
    <SummaryFilter filter={summaryFilter} employee={accessibleEmployees.find((employee) => employee.id === filterEmployeeId)}
      period={filterByDates ? "" : `Rok ${year}`} onClear={() => { if (confirmUnsavedChanges()) setSummaryFilter(null); }}/>

    {tab === "evaluations" ? <Card title="Přehled hodnocení" subtitle="Hodnocení určí profesní cíle a rozvojové potřeby před sestavením vzdělávacího plánu." actions={<Field label="Rok"><Select value={year} onChange={(event) => { if (confirmUnsavedChanges()) setYear(Number(event.target.value)); }}>{educationYears.map((value) => <option key={value}>{value}</option>)}</Select></Field>}>
      {!evaluationRows.length ? <Empty>{summaryFilter ? "Vybraný pracovník zde nemá dostupné hodnocení." : "Nejsou založeni žádní pracovníci k hodnocení."}</Empty> : <div className="overflow-x-auto"><table className="record-table w-full min-w-[860px] text-left text-sm">
        <thead><tr className="border-b text-slate-500"><th className="p-2">Pracovník</th><th className="p-2">Hodnotitel</th><th className="p-2">Datum</th><th className="p-2">Stav</th><th className="p-2">Vzdělávací plán</th><th className="p-2 text-right">Akce</th></tr></thead>
        <tbody>{evaluationRows.map(({ employee, evaluation, plan }) => <tr key={employee.id} className="border-b border-slate-100"><td className="p-2"><strong>{employee.name}</strong>{employee.appRole === "manager" && <div className="text-xs text-slate-500">Odborný garant</div>}</td><td className="p-2">{evaluation?.evaluatorName || (employee.appRole === "manager" ? portal.employees.find((item) => item.appRole === "director")?.name : portal.employees.find((item) => item.appRole === "manager")?.name) || "—"}</td><td className="p-2">{evaluation?.evaluationDate || "—"}</td><td className="p-2"><StatusBadge status={evaluation?.status || "missing_evaluation"}/></td><td className="p-2">{plan ? <StatusBadge status={plan.status}/> : <span className="text-slate-400">Nevytvořen</span>}</td><td className="p-2"><div className="flex min-w-max justify-end gap-1.5"><Button compact variant="secondary" className="whitespace-nowrap" disabled={!evaluation && !canEditEvaluation(employee)} onClick={() => openDialog(employee.id, "employeeEvaluation")}><Eye className="mr-1 inline" size={16}/>{evaluation ? "Otevřít hodnocení" : "Zahájit hodnocení"}</Button>{canDelete && evaluation && <Button compact variant="danger" className="whitespace-nowrap" disabled={busy} onClick={() => deleteEvaluation(evaluation, employee)}><Trash2 className="mr-1 inline" size={16}/>Smazat</Button>}</div></td></tr>)}</tbody>
      </table></div>}
    </Card> : tab === "plans" ? <>
      <Card title="Přehled vzdělávacích plánů" subtitle="Jeden řádek za pracovníka; podrobnosti se otevřou až po výběru." actions={<Field label="Rok"><Select value={year} onChange={(event) => { if (confirmUnsavedChanges()) setYear(Number(event.target.value)); }}>{educationYears.map((value) => <option key={value}>{value}</option>)}</Select></Field>}>
        {!rows.length ? <Empty>{summaryFilter ? "Vybraný pracovník zde nemá dostupný vzdělávací plán." : "Nejsou založeni žádní pracovníci."}</Empty> : <div className="overflow-x-auto"><table className="record-table w-full min-w-[780px] text-left text-sm">
          <thead><tr className="border-b text-slate-500"><th className="p-2">Pracovník</th><th className="p-2">Stav plánu</th><th className="p-2 text-right">Plánované hodiny</th><th className="p-2 text-right">Předpokládané náklady</th><th className="p-2">Roční vyhodnocení</th><th className="p-2 text-right">Akce</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.employee.id} className={`border-b border-slate-100 ${dialog?.employeeId === row.employee.id ? "bg-blue-50/60" : ""}`}><td className="p-2"><strong>{row.employee.name}</strong>{row.employee.appRole === "manager" && <div className="text-xs text-slate-500">Odborný garant</div>}{row.employee.appRole === "director" && <div className="text-xs text-slate-500">Vedoucí služby/programu</div>}</td><td className="p-2"><StatusBadge status={row.plan?.status || "missing_plan"}/></td><td className="p-2 text-right font-semibold">{row.plan ? `${formatHours(row.plannedHours)} h` : "—"}</td><td className="p-2 text-right font-semibold">{row.plan ? formatMoney(row.plannedCost) : "—"}</td><td className="p-2">{row.plan?.evaluation ? <span className="font-semibold text-emerald-700">Vyplněno</span> : <span className="text-slate-500">Nevyplněno</span>}</td><td className="p-2"><div className="flex min-w-max justify-end gap-1.5"><Button compact variant="secondary" className="whitespace-nowrap" onClick={() => openDialog(row.employee.id, "plan")}><Eye className="mr-1 inline" size={16}/>Otevřít plán</Button><Button compact variant="secondary" className="whitespace-nowrap" disabled={!row.plan} onClick={() => openDialog(row.employee.id, "annualEvaluation")}><ClipboardCheck className="mr-1 inline" size={16}/>Roční vyhodnocení</Button>{canDelete && row.plan && <Button compact variant="danger" className="whitespace-nowrap" disabled={busy} onClick={() => deletePlan(row.plan, row.employee)}><Trash2 className="mr-1 inline" size={16}/>Smazat plán</Button>}</div></td></tr>)}</tbody>
          {isAdmin && <tfoot className="border-t-2 bg-violet-50 font-bold text-violet-900"><tr><td className="p-2" colSpan="3">Schválené plány celkem</td><td className="p-2 text-right">{formatMoney(approvedCost)}</td><td colSpan="2"/></tr></tfoot>}
        </table></div>}
      </Card>
    </> : <>
      <Card title="Absolvované vzdělávání" subtitle="Vzdělávání pracovníků v přímé práci na hlavní pracovní poměr." actions={filterByDates ? undefined : <Field label="Rok"><Select value={year} onChange={(event) => { if (confirmUnsavedChanges()) setYear(Number(event.target.value)); }}>{educationYears.map((value) => <option key={value}>{value}</option>)}</Select></Field>}>
        {!yearRecords.length ? <Empty>{summaryFilter ? "Pro vybraného pracovníka a období nejsou žádné záznamy." : `Pro rok ${year} zatím není zapsané žádné absolvované vzdělávání.`}</Empty> : <div className="overflow-x-auto"><table className="record-table w-full min-w-[960px] text-left text-sm"><thead><tr className="border-b text-slate-500"><th className="p-2">Pracovník</th><th className="p-2">Datum a čas</th><th className="p-2">Vzdělávání</th><th className="p-2">Plní položku plánu</th><th className="p-2">Osvědčení</th><th className="p-2 text-right">Hodiny</th>{canDelete && <th className="p-2 text-right">Akce</th>}</tr></thead><tbody>{yearRecords.map((record) => <tr key={record.id} className="border-b border-slate-100"><td className="p-2 font-semibold">{record.employeeName}</td><td className="whitespace-nowrap p-2">{record.dateFrom || record.date}{record.dateTo && record.dateTo !== record.dateFrom ? ` – ${record.dateTo}` : ""}{record.timeFrom && record.timeTo && <span className="block text-xs text-slate-500">{record.timeFrom}–{record.timeTo}</span>}</td><td className="p-2"><strong>{record.title}</strong><span className="mt-0.5 block text-xs text-slate-500">{[record.provider, record.format].filter(Boolean).join(" · ")}</span></td><td className="p-2"><Select aria-label={`Položka plánu pro ${record.employeeName}: ${record.title}`} className="max-w-52" disabled={busy} value={record.plannedActivityId || ""} onChange={(event) => linkRecord(record.id, event.target.value)}><option value="">Nepřiřazeno</option>{planActivitiesFor(record).map((activity) => <option key={activity.id} value={activity.id}>{activity.topic || activity.title}</option>)}</Select></td><td className="p-2">{(record.driveFileId || record.localFilePath) ? <Button variant="secondary" className="min-h-8 whitespace-nowrap px-2 py-1 text-xs" disabled={busy} onClick={() => previewCertificate(record)}><Eye className="mr-1 inline" size={14}/>Zobrazit osvědčení</Button> : <span className="text-slate-400">—</span>}</td><td className="p-2 text-right">{formatHours(record.hours)}</td>{canDelete && <td className="p-2 text-right"><Button variant="danger" className="min-h-8 px-2 py-1 text-xs" disabled={busy} onClick={() => deleteEducationRecord(record)}><Trash2 className="mr-1 inline" size={14}/>Smazat</Button></td>}</tr>)}</tbody><tfoot className="border-t-2 bg-slate-50 font-bold"><tr><td className="p-2" colSpan="5">{filterEmployeeId ? "Celkem za pracovníka" : "Celkem za tým"}</td><td className="p-2 text-right">{formatHours(totalRecordedHours)} h</td>{canDelete && <td/>}</tr></tfoot></table></div>}
      </Card>
      {recordEmployee && <Card title="Zapsat absolvované vzdělávání" tone="blue" collapsible>
        <div className="mb-3 max-w-sm"><Field label="Pracovník"><Select value={recordEmployee.id} onChange={(event) => { if (confirmUnsavedChanges()) setRecordEmployeeId(event.target.value); }}>{educationEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</Select></Field></div>
        <Education key={`records-${recordEmployee.id}-${year}`} employee={recordEmployee} actor={portal.employee} employees={portal.employees} positions={positions} project={project} plans={employeePlans(recordEmployee)} records={employeeRecords(recordEmployee)} onRefresh={onRefresh} initialYear={year} mode="records" showRecordList={false} embedded/>
      </Card>}
    </>}
    {selectedEmployee && dialog && <Modal title={`${dialog.view === "employeeEvaluation" ? "Hodnocení zaměstnance" : dialog.view === "annualEvaluation" ? "Roční vyhodnocení" : "Vzdělávací plán"} · ${selectedEmployee.name}`} subtitle={`Rok ${year}`} onClose={() => setDialog(null)}>
      {dialog.view === "employeeEvaluation" ? <EmployeeEvaluation
        employee={selectedEmployee} actor={portal.employee} year={year} evaluation={evaluationFor(selectedEmployee)}
        previousEvaluation={evaluationFor(selectedEmployee, year - 1)} previousPlan={planFor(selectedEmployee, year - 1)}
        plan={planFor(selectedEmployee)} readOnly={!canEditEvaluation(selectedEmployee)} onRefresh={onRefresh}
        onOpenPlan={isEducationEligible(selectedEmployee, positions) ? () => setDialog({ employeeId: selectedEmployee.id, view: "plan" }) : undefined}
      /> : <Education key={`${selectedEmployee.id}-${year}-${dialog.view}`} employee={selectedEmployee} actor={portal.employee} employees={portal.employees} positions={positions} project={project} plans={employeePlans(selectedEmployee)} records={employeeRecords(selectedEmployee)} evaluations={employeeEvaluations(selectedEmployee)} sourceEvaluation={evaluationFor(selectedEmployee)} onRefresh={onRefresh} initialYear={year} mode={dialog.view === "annualEvaluation" ? "evaluation" : dialog.view} readOnly={!canEditPlan(selectedEmployee)} embedded/>}
    </Modal>}
  </div>;
}
