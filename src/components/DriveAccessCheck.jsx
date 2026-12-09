import React, { useState } from "react";
import { api } from "../api.mjs";
import { Button } from "./Common.jsx";

export default function DriveAccessCheck() {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const verify = async () => {
    setBusy(true);
    try {
      setResult(await api("/api/signed-reports/drive-access"));
    } catch (error) {
      setResult({ available: false, message: error.message });
    } finally { setBusy(false); }
  };
  return <div className="min-w-0 space-y-1">
    <Button variant="secondary" disabled={busy} onClick={verify}>{busy ? "Ověřuji přístup…" : "Ověřit přístup k archivu"}</Button>
    {result && <p role={result.available ? "status" : "alert"} className={`max-w-sm text-xs ${result.available ? "text-emerald-900" : "text-red-800"}`}>{result.message}</p>}
  </div>;
}
