import React, { useState } from "react";
import { ExternalLink, Eye, UploadCloud } from "lucide-react";
import { api, jsonBody, openApiFilePreview } from "../api.mjs";
import { reportPeriodLabel } from "../reportPeriod.mjs";
import { useGuardedState } from "../unsavedChanges.jsx";
import { Button, Card, Field, Input, Notice, Select } from "./Common.jsx";
import DriveAccessCheck from "./DriveAccessCheck.jsx";
import ReportPeriodFields from "./ReportPeriodFields.jsx";

const periodMatches = (report, period) => Number(report?.month) === period.month && Number(report?.year) === period.year;
const reportLabel = (report) => `${report.employeeName} · ${report.positionName} · ${reportPeriodLabel(report)}`;

export default function SignedReportUpload({ onRefresh, period, project, driveConfigured, driveFolderUrl = "", canOpenDrive = false, subtitle }) {
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [bundles, setBundles, resetBundles] = useGuardedState([]);
  const [inputKey, setInputKey] = useState(0);
  const [analysis, setAnalysis] = useState(null);
  const [mappings, setMappings, resetMappings] = useGuardedState({});
  const [archivePeriod, setArchivePeriod] = useState(null);
  const [allowOtherPeriods, setAllowOtherPeriods] = useState(false);
  const [outcomes, setOutcomes] = useState([]);

  const targetPeriod = archivePeriod || analysis?.period || period;
  const targets = new Map((analysis?.expectedReports || []).map((report) => [report.id, report]));
  const savedIds = new Set(outcomes.filter(({ status }) => status === "saved").map(({ reportId }) => reportId));
  const options = [...targets.values()].filter((report) => !savedIds.has(report.id) && (allowOtherPeriods || periodMatches(report, targetPeriod)));
  const optionIds = new Set(options.map(({ id }) => id));
  const selected = Object.entries(mappings)
    .filter(([, reportId]) => optionIds.has(reportId))
    .map(([candidateId, reportId]) => ({ candidateId, reportId }));
  const selectedCount = new Set(selected.map(({ reportId }) => reportId)).size;
  const failed = outcomes.filter(({ status }) => status === "failed");
  const saveLabel = selectedCount === 1 ? "Uložit 1 podepsané PDF"
    : selectedCount >= 2 && selectedCount <= 4 ? `Uložit ${selectedCount} podepsaná PDF`
    : `Uložit ${selectedCount || ""} podepsaných PDF`.replace("  ", " ");
  const destination = driveConfigured ? " na Disk Google" : "";

  const analyze = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const body = new FormData();
      for (const bundle of bundles) body.append("bundles", bundle);
      body.append("month", targetPeriod.month);
      body.append("year", targetPeriod.year);
      const result = await api("/api/signed-reports/analyze", { method: "POST", body });
      setAnalysis({ ...result, period: targetPeriod });
      setOutcomes([]);
      setMappings(Object.fromEntries(result.candidates.map((item) => [item.id, item.reportId || ""])));
      setNotice({ type: "info", text: "Zkontrolujte pracovníka, pozici a období u každé stránky, kterou chcete archivovat." });
    } catch (error) {
      setNotice({ type: "error", text: error.message });
    } finally { setBusy(false); }
  };

  const commit = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await api("/api/signed-reports/commit", {
        method: "POST", body: jsonBody({ importId: analysis.importId, mappings: selected, ...targetPeriod, allowOtherPeriods }),
      });
      const newOutcomes = result.outcomes.map((item) => ({ ...item, target: targets.get(item.reportId) }));
      setOutcomes((previous) => [...new Map([...previous, ...newOutcomes].map((item) => [item.reportId, item])).values()]);
      const completed = new Set(newOutcomes.filter(({ status }) => status === "saved").map(({ reportId }) => reportId));
      if (newOutcomes.every(({ status }) => status === "saved")) {
        setAnalysis(null);
        setArchivePeriod(null);
        setAllowOtherPeriods(false);
        resetBundles([]);
        resetMappings({});
        setInputKey((value) => value + 1);
      } else {
        const savedPages = new Set(selected.filter(({ reportId }) => completed.has(reportId)).map(({ candidateId }) => candidateId));
        setAnalysis((current) => ({ ...current, candidates: current.candidates.filter(({ id }) => !savedPages.has(id)) }));
        setMappings((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !savedPages.has(id))));
        setNotice({ type: "warn", text: "Archivace části výkazů nebyla dokončena. Zkontrolujte výsledky a zkuste zpracovat zbývající výkazy." });
      }
      if (completed.size) await onRefresh();
    } catch (error) {
      if (error.status === 410) {
        setAnalysis(null);
        resetMappings({});
      }
      setNotice({ type: "error", text: error.message });
    } finally { setBusy(false); }
  };

  const selectBundles = (event) => {
    setBundles(Array.from(event.target.files || []));
    setAnalysis(null);
    resetMappings({});
    setOutcomes([]);
    setNotice(null);
  };

  const preview = async (report) => {
    try {
      await openApiFilePreview(`/api/work-reports/${report.id}/signed-file`);
    } catch (error) { setNotice({ type: "error", text: error.message }); }
  };

  const driveAction = canOpenDrive && driveFolderUrl
    ? <a className="inline-flex min-h-10 items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-50" href={driveFolderUrl} target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 shrink-0" size={16}/>Otevřít archiv výkazů</a>
    : null;

  return <Card title="Archivace podepsaných výkazů" subtitle={subtitle} actions={driveAction} collapsible>
    <div className="space-y-3">
      <Notice notice={notice}/>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold">Období archivace · {reportPeriodLabel(targetPeriod)}</p>
          <details className="mt-1">
            <summary className="min-h-9 cursor-pointer py-2 text-sm font-semibold text-blue-800">Změnit období archivace</summary>
            <ReportPeriodFields period={targetPeriod} onChange={(next) => {
              setArchivePeriod(next);
              if (!allowOtherPeriods) setMappings((current) => Object.fromEntries(Object.entries(current)
                .filter(([, reportId]) => periodMatches(targets.get(reportId), next))));
            }} project={project} label="Období archivace" disabled={busy}/>
            {archivePeriod && !analysis && <Button compact variant="secondary" className="mt-1" disabled={busy} onClick={() => setArchivePeriod(null)}>Použít období z přehledu výkazů</Button>}
          </details>
        </div>
        <DriveAccessCheck/>
      </div>
      <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Field label="Podepsané PDF nebo ZIP">
          <Input key={inputKey} type="file" multiple disabled={busy} accept=".pdf,.zip,application/pdf,application/zip" onChange={selectBundles}/>
        </Field>
        <Button className="!min-h-11 sm:!min-h-9" disabled={busy || !bundles.length} onClick={analyze}><UploadCloud className="mr-1 inline" size={16}/>Připravit kontrolu přiřazení</Button>
      </div>
      {analysis && <section className="space-y-2" aria-label="Kontrola přiřazení">
        <h3 className="font-bold">Kontrola přiřazení · {analysis.candidates.length} stran</h3>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" checked={allowOtherPeriods} disabled={busy} onChange={(event) => {
            const checked = event.target.checked;
            setAllowOtherPeriods(checked);
            if (!checked) setMappings((current) => Object.fromEntries(Object.entries(current)
              .filter(([, reportId]) => periodMatches(targets.get(reportId), targetPeriod))));
          }}/>
          Nabídnout výkazy i z jiných období
        </label>
        {!options.length && <p className="text-sm text-slate-600">Pro zvolené období nejsou dostupné výkazy k archivaci.</p>}
        {analysis.candidates.map((candidate) => <div key={candidate.id} className="grid min-w-0 gap-2 rounded-lg border border-slate-200 p-2.5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="min-w-0 break-words"><strong>{candidate.sourceName}</strong>
            <div className="text-xs text-slate-500">Strana {candidate.pageNumber} · {candidate.reportId ? candidate.method === "gemini" ? "Navrženo pomocí AI" : "Navrženo podle názvu" : "Bez návrhu"}</div>
          </div>
          <Select aria-label={`Výkaz pro ${candidate.sourceName}, strana ${candidate.pageNumber}`}
            disabled={busy} value={optionIds.has(mappings[candidate.id]) ? mappings[candidate.id] : ""}
            onChange={(event) => setMappings((current) => ({ ...current, [candidate.id]: event.target.value }))}>
            <option value="">Tuto stranu neukládat</option>
            {options.map((report) => <option key={report.id} value={report.id}>{reportLabel(report)}</option>)}
          </Select>
        </div>)}
        <Button className="!min-h-11 sm:!min-h-9" variant="success" disabled={busy || !selectedCount} onClick={commit}>
          {selectedCount ? saveLabel + destination : "Vyberte výkazy k uložení"}
        </Button>
        {failed.length > 0 && <p className="text-xs text-slate-600">Znovu se zpracují jen stránky, které jsou stále přiřazené v seznamu.</p>}
      </section>}
      {outcomes.length > 0 && <section aria-label="Výsledek archivace" className="space-y-2">
        <h3 className="font-bold">Výsledek archivace</h3>
        {outcomes.map(({ reportId, status, report, target, error }) => <div key={reportId} className={`rounded-lg border p-2.5 text-sm ${status === "saved" ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
          <p className="font-semibold">{report || target ? reportLabel(report || target) : "Výkaz"}</p>
          {status === "saved" ? <div className="mt-1 flex flex-wrap items-center gap-2">
            <span>{report.driveFileId ? "Uloženo na Disk Google" : "Uloženo v aplikaci"}</span>
            <Button compact variant="secondary" onClick={() => preview(report)}><Eye className="mr-1 inline" size={15}/>Zobrazit podepsané PDF</Button>
          </div> : <p className="mt-1 text-red-800">Archivace nedokončena. {error}</p>}
        </div>)}
      </section>}
    </div>
  </Card>;
}
