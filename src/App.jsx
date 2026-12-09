import React, { useEffect, useState } from "react";
import { isEducationEligible } from "./educationEligibility.mjs";
import { confirmUnsavedChanges, useGuardedState } from "./unsavedChanges.jsx";
import { BarChart3, BookOpenCheck, ClipboardList, GraduationCap, KeyRound, LayoutDashboard, LogOut, Settings2, ShieldCheck, X } from "lucide-react";
import { defaultReportPeriod, reportPeriodForRange } from "./reportPeriod.mjs";
import { api, jsonBody, getToken, setToken } from "./api.mjs";
import { Button, Card, Field, Input, Select, useTimedNotice } from "./components/Common.jsx";
import Education from "./components/Education.jsx";
import Settings from "./components/Settings.jsx";
import ManagerEducation from "./components/ManagerEducation.jsx";
import ManagerReports from "./components/ManagerReports.jsx";
import Meetings from "./components/Meetings.jsx";
import Supervisions from "./components/Supervisions.jsx";
import WorkReports from "./components/WorkReports.jsx";
import PortalDashboard from "./components/PortalDashboard.jsx";
import TeamDashboard from "./components/TeamDashboard.jsx";
import PushNotificationButton from "./components/PushNotificationButton.jsx";
import InstallAppButton from "./components/InstallAppButton.jsx";
import MethodologySaver from "./components/MethodologySaver.jsx";

const NAV_GROUPS = [
  { label: "Přehled", items: [
    { id: "dashboard", label: "Úkoly a připomenutí", icon: LayoutDashboard },
    { id: "teamDashboard", label: "Souhrn týmu", icon: BarChart3 },
  ] },
  { label: "Projekt", items: [{ id: "reports", label: "Výkazy práce", icon: ClipboardList }] },
  { label: "Lidé a rozvoj", items: [
    { id: "education", label: "Hodnocení a vzdělávání", icon: GraduationCap },
    { id: "supervisions", label: "Supervize", icon: ShieldCheck },
  ] },
  { label: "Spolupráce", items: [{ id: "meetings", label: "Porady", icon: BookOpenCheck }] },
];

function AuthScreen({ setup, setupCodeRequired, options, onAuthenticated }) {
  const [form, setForm] = useState({ name: "", employeeId: options[0]?.id || "", pin: "", globalFte: 0.2, setupCode: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!form.employeeId && options[0]?.id) setForm((value) => ({ ...value, employeeId: options[0].id })); }, [options, form.employeeId]);

  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = setup
        ? await api("/api/setup/bootstrap", { method: "POST", body: jsonBody({ name: form.name, globalFte: Number(form.globalFte), setupCode: form.setupCode }) })
        : await api("/api/auth/login", { method: "POST", body: jsonBody({ employeeId: form.employeeId, pin: form.pin }) });
      setToken(result.token); await onAuthenticated();
    } catch (requestError) { setError(requestError.message); } finally { setBusy(false); }
  };

  return <div className="app-shell-background flex min-h-screen items-center justify-center p-4">
    <main className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xl">
      <div className="mb-6 flex items-center gap-3"><img className="h-12 w-12 rounded-xl border border-slate-200 object-cover shadow-sm" src="/pwa-icon-192.png" alt=""/><div><h1 className="text-xl font-bold text-slate-900">Mosty v rodině</h1><p className="text-sm text-slate-500">Personální a projektový portál</p></div></div>
      <h2 className="text-lg font-bold">{setup ? "První nastavení" : "Přihlášení"}</h2>
      <p className="mb-5 mt-1 text-sm text-slate-500">{setup ? "Založte první osobní účet Odborného garanta. Dočasný PIN bude 1111." : "Vyberte své jméno a zadejte osobní PIN. Projektová pozice se při přihlášení nevybírá."}</p>
      {error && <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</div>}
      <form className="space-y-4" onSubmit={submit}>
        {setup ? <><Field label="Jméno Odborného garanta"><Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}/></Field><Field label="Celkový úvazek u zaměstnavatele"><Input type="number" min="0" step="0.01" value={form.globalFte} onChange={(e) => setForm((f) => ({ ...f, globalFte: e.target.value }))}/></Field>{setupCodeRequired && <Field label="Instalační kód" hint="Tajný kód nastavený při nasazení aplikace"><Input required type="password" value={form.setupCode} onChange={(e) => setForm((f) => ({ ...f, setupCode: e.target.value }))}/></Field>}</> : <><Field label="Jméno pracovníka"><Select required value={form.employeeId} onChange={(e) => setForm((f) => ({ ...f, employeeId: e.target.value }))}>{options.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field><Field label="PIN" hint="Zadejte svůj osobní PIN"><Input required type="password" inputMode="numeric" pattern="[0-9]{4,10}" value={form.pin} onChange={(e) => setForm((f) => ({ ...f, pin: e.target.value }))}/></Field></>}
        <Button className="w-full py-3" disabled={busy}>{busy ? "Ověřuji…" : setup ? "Založit portál" : "Přihlásit"}</Button>
      </form>
      <div className="mt-3 flex justify-center"><InstallAppButton variant="secondary" className="w-full justify-center"/></div>
    </main>
  </div>;
}

function ChangePinDialog({ onClose, onChanged }) {
  const [form, setForm, , pinGuard] = useGuardedState({ currentPin: "", newPin: "", confirmation: "" });
  const close = () => { if (pinGuard.confirmDiscard()) onClose(); };
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault(); setError("");
    if (form.newPin !== form.confirmation) {
      setError("Nový PIN a jeho potvrzení se neshodují.");
      return;
    }
    setBusy(true);
    try {
      await api("/api/auth/change-pin", { method: "POST", body: jsonBody({ currentPin: form.currentPin, newPin: form.newPin }) });
      pinGuard.markSaved();
      await onChanged();
      onClose();
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4" role="dialog" aria-modal="true" aria-labelledby="change-pin-title">
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
      <div className="mb-5 flex items-start justify-between gap-4"><div><h2 id="change-pin-title" className="text-lg font-bold">Změnit osobní PIN</h2><p className="mt-1 text-sm text-slate-500">PIN má 4 až 10 číslic a patří vašemu osobnímu účtu bez ohledu na počet pozic.</p></div><button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" type="button" onClick={close} aria-label="Zavřít"><X size={20}/></button></div>
      {error && <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</div>}
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Současný PIN"><Input required type="password" inputMode="numeric" pattern="[0-9]{4,10}" autoComplete="current-password" value={form.currentPin} onChange={(e) => setForm((value) => ({ ...value, currentPin: e.target.value }))}/></Field>
        <Field label="Nový PIN"><Input required type="password" inputMode="numeric" pattern="[0-9]{4,10}" autoComplete="new-password" value={form.newPin} onChange={(e) => setForm((value) => ({ ...value, newPin: e.target.value }))}/></Field>
        <Field label="Nový PIN znovu"><Input required type="password" inputMode="numeric" pattern="[0-9]{4,10}" autoComplete="new-password" value={form.confirmation} onChange={(e) => setForm((value) => ({ ...value, confirmation: e.target.value }))}/></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={close}>Zavřít</Button><Button disabled={busy}>{busy ? "Ukládám…" : "Změnit PIN"}</Button></div>
      </form>
    </div>
  </div>;
}

export default function App() {
  const [driveNotice] = useTimedNotice(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("googleDrive") === "connected") return { type: "success", text: "Google Drive byl připojen a archivní složka byla vytvořena." };
    if (params.get("googleDrive") === "error") return { type: "error", text: params.get("reason") || "Google Drive se nepodařilo připojit." };
    return null;
  });
  const [setup, setSetup] = useState(false);
  const [setupCodeRequired, setSetupCodeRequired] = useState(false);
  const [options, setOptions] = useState([]);
  const [config, setConfig] = useState(null);
  const [portal, setPortal] = useState(null);
  const [active, setActive] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("open");
    return params.has("googleDrive") ? "settings" : ["reports", "education", "supervisions", "meetings"].includes(requested) ? requested : "dashboard";
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showPinChange, setShowPinChange] = useState(false);
  const [reportPeriod, setReportPeriod] = useState(null);
  const [reportView, setReportView] = useState("team");
  const [reportEmployeeFilter, setReportEmployeeFilter] = useState("");
  const [summaryRange, setSummaryRange] = useState(null);
  const [navigationContext, setNavigationContext] = useState(null);

  const refresh = async () => {
    try {
      const data = await api("/api/portal"); setPortal(data); setError("");
    } catch (requestError) {
      if (requestError.status === 401) {
        setToken(""); setPortal(null);
        setReportPeriod(null);
        setReportView("team");
        setReportEmployeeFilter("");
        setSummaryRange(null);
        setNavigationContext(null);
      }
      else setError(requestError.message);
    }
  };

  const boot = async () => {
    setLoading(true);
    try {
      const [setupStatus, projectConfig, loginOptions] = await Promise.all([
        api("/api/setup/status"), api("/api/config"), api("/api/auth/options"),
      ]);
      setSetup(setupStatus.needsSetup); setSetupCodeRequired(Boolean(setupStatus.setupCodeRequired)); setConfig(projectConfig); setOptions(loginOptions);
      if (getToken() && !setupStatus.needsSetup) await refresh();
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    boot();
    if (["googleDrive", "open"].some((parameter) => new URLSearchParams(window.location.search).has(parameter))) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const logout = async () => {
    if (!confirmUnsavedChanges()) return;
    try { await api("/api/auth/logout", { method: "POST" }); } catch { /* Session may already be gone. */ }
    setToken(""); setPortal(null); setActive("dashboard");
    setReportPeriod(null);
    setReportView("team");
    setReportEmployeeFilter("");
    setSummaryRange(null);
    setNavigationContext(null);
    await boot();
  };

  const navigate = (page, context = null) => {
    if (page === active && !context) return true;
    if (!confirmUnsavedChanges()) return false;
    if (page === "reports" && context) {
      const currentPeriod = reportPeriod || defaultReportPeriod(config.project);
      setReportPeriod(reportPeriodForRange(currentPeriod, context));
      setReportView(context.employeeId === portal.employee.id ? "own" : "team");
      setReportEmployeeFilter(context.employeeId === portal.employee.id ? "" : context.employeeId);
    }
    setNavigationContext(context);
    setActive(page);
    return true;
  };

  const rememberMethodologyAnswer = (answer) => {
    setPortal((current) => current ? {
      ...current,
      methodologyAnswers: [...(current.methodologyAnswers || []).filter((item) => item.id !== answer.id), answer],
    } : current);
  };

  if (loading || !config) return <div className="app-shell-background flex min-h-screen items-center justify-center font-semibold text-slate-600">Načítám portál…</div>;
  if (!portal) return <AuthScreen setup={setup} setupCodeRequired={setupCodeRequired} options={options} onAuthenticated={async () => { await refresh(); setSetup(false); }} />;

  const employee = portal.employee;
  const leader = ["manager", "director", "project_manager"].includes(employee.appRole);
  const admin = leader;
  const canSeeEducation = leader || isEducationEligible(employee, config.positions);
  const availableGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => (item.id !== "education" || canSeeEducation) && (item.id !== "teamDashboard" || leader)),
  }));
  const navGroups = admin
    ? [...availableGroups, { label: "Správa", items: [{ id: "settings", label: "Pracovníci a nastavení", icon: Settings2 }] }]
    : availableGroups;
  const ownPlans = portal.educationPlans.filter((item) => item.employeeId === employee.id);
  const ownEducation = portal.educationRecords.filter((item) => item.employeeId === employee.id);
  const ownEvaluations = portal.employeeEvaluations.filter((item) => item.employeeId === employee.id);
  const ownReports = portal.workReports.filter((item) => item.employeeId === employee.id);

  const roleLabel = employee.appRole === "manager" ? "Odborný garant" : employee.appRole === "director" ? "Vedoucí služby/programu" : employee.appRole === "project_manager" ? "Projektový manažer" : "Pracovník";
  const period = reportPeriod || defaultReportPeriod(config.project);
  const activeSection = navGroups.flatMap((group) => group.items).find((item) => active === item.id);
  const navigation = navGroups.map((group) => <div key={group.label} className="contents lg:mb-3 lg:block">
    <div className="hidden px-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-blue-300 lg:block">{group.label}</div>
    {group.items.map(({ id, label, icon: Icon }) => <button key={id}
      aria-current={active === id ? "page" : undefined}
      onClick={(event) => { if (navigate(id)) event.currentTarget.closest("details")?.removeAttribute("open"); }}
      className={`flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-bold transition lg:mb-1 lg:w-full ${active === id ? "bg-white text-blue-900" : "text-blue-100 hover:bg-white/10 hover:text-white"}`}>
      <Icon className="shrink-0" size={17}/><span className="min-w-0 break-words">{label}</span>
    </button>)}
  </div>);

  return <div className="app-shell-background min-h-screen text-slate-900">
    <MethodologySaver employee={employee} history={portal.methodologyAnswers || []} onAnswerSaved={rememberMethodologyAnswer}/>
    {showPinChange && <ChangePinDialog onClose={() => setShowPinChange(false)} onChanged={refresh}/>}
    <div className="min-h-screen w-full lg:grid lg:grid-cols-[224px_minmax(0,1fr)]">
      <aside className="bg-blue-950 px-3 py-3 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:px-3 lg:py-4">
        <div className="mb-2 flex items-center gap-3 px-2 lg:mb-5"><img className="h-10 w-10 rounded-xl border border-white/20 object-cover shadow-sm" src="/pwa-icon-192.png" alt=""/><div><h1 className="font-bold">Mosty v rodině</h1><p className="text-xs text-blue-200">Personální portál</p></div></div>
        <details className="rounded-lg border border-white/25 lg:hidden">
          <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-sm font-semibold">Nabídka <span className="text-blue-200">· {activeSection?.label}</span></summary>
          <nav className="grid grid-cols-2 gap-1 border-t border-white/15 p-1.5" aria-label="Hlavní nabídka">{navigation}</nav>
        </details>
        <nav className="hidden lg:block lg:min-h-0 lg:overflow-y-auto" aria-label="Hlavní nabídka">{navigation}</nav>
        <div className="mt-auto hidden border-t border-white/15 px-2 pt-2 text-[11px] text-blue-200 lg:block">{config.project.regNumber}</div>
      </aside>
      <section className="min-w-0">
        <header className="flex min-h-16 items-center justify-between gap-3 border-b border-blue-800 bg-blue-900 px-4 py-2 text-white shadow-md sm:px-5">
          <div className="min-w-0"><div className="break-words text-sm font-bold text-white">{employee.name}</div><div className="text-xs text-blue-200">{roleLabel}</div></div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-blue-950/30 p-1 shadow-inner">
              <InstallAppButton/>
              <PushNotificationButton employeeId={employee.id}/>
              <Button variant="header" compact onClick={() => setShowPinChange(true)} aria-label="Změnit PIN" title="Změnit osobní PIN"><KeyRound size={15}/><span className="ml-1.5 hidden xl:inline">PIN</span></Button>
              <Button variant="header" compact onClick={logout} aria-label="Odhlásit" title="Odhlásit z portálu"><LogOut size={15}/><span className="ml-1.5 hidden xl:inline">Odhlásit</span></Button>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1520px] p-3 sm:p-5">
        {driveNotice && <div className={`mb-4 rounded-lg border p-3 text-sm font-semibold ${driveNotice.type === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>{driveNotice.text}</div>}
        {error && <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</div>}
        {employee.pinMustChange && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><span><strong>Používáte dočasný PIN 1111.</strong> Nastavte si vlastní.</span><Button variant="secondary" className="min-h-8 py-1 text-xs" onClick={() => setShowPinChange(true)}><KeyRound size={14}/><span className="ml-1.5">Změnit PIN</span></Button></div>}
        {!portal.google.sheetsConfigured && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Google Sheet je připravený, ale aplikace zatím nemá servisní účet.</strong> Do jeho doplnění se záznamy bezpečně ukládají do místní databáze.</div>}
        {active !== "dashboard" && portal.google.sheetsConfigured && !portal.google.driveConfigured && <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900"><strong>Google Sheet je připojený.</strong> Google Drive se připojí jednou v Nastavení.</div>}
        {active === "dashboard" && <PortalDashboard portal={portal} positions={config.positions} project={config.project} onNavigate={navigate} onRefresh={refresh}/>}
        {active === "teamDashboard" && leader && <TeamDashboard portal={portal} positions={config.positions} range={summaryRange} onRangeChange={setSummaryRange} onNavigate={navigate}/>}
        {active === "reports" && (leader
          ? <ManagerReports portal={portal} positions={config.positions} project={config.project} period={period} onPeriodChange={setReportPeriod}
              view={reportView} onViewChange={setReportView} employeeFilter={reportEmployeeFilter} onEmployeeFilterChange={setReportEmployeeFilter} onRefresh={refresh}/>
          : <WorkReports employee={employee} positions={config.positions} project={config.project} reports={ownReports} period={period} onPeriodChange={setReportPeriod} onRefresh={refresh}/>)}
        {active === "education" && canSeeEducation && (leader
          ? <ManagerEducation portal={portal} positions={config.positions} project={config.project} context={navigationContext} onRefresh={refresh}/>
          : <Education employee={employee} actor={employee} employees={portal.employees} positions={config.positions} project={config.project} plans={ownPlans} records={ownEducation} evaluations={ownEvaluations} onRefresh={refresh} readOnly/>)}
        {active === "supervisions" && <Supervisions employee={employee} employees={portal.employees} records={portal.supervisions} context={navigationContext} onRefresh={refresh}/>}
        {active === "meetings" && <Meetings employee={employee} employees={portal.collaborators || portal.employees} meetings={portal.meetings} project={config.project} context={navigationContext} onRefresh={refresh}/>}
        {active === "settings" && admin && <Settings portal={portal} positions={config.positions} onRefresh={refresh}/>}
        </main>
      </section>
    </div>
  </div>;
}
