const editableStatuses = new Set(["draft", "returned"]);

export function canEditWorkReport(report, topLevel) {
  return !report || editableStatuses.has(report.status) || (topLevel && report.status === "ready_for_signature");
}

export function reportDraftRevision(roles, reports) {
  return JSON.stringify(roles.map((role) => {
    const report = reports.find((item) => item.assignmentId === role.id);
    return [role.id, report?.id, report?.status, report?.updatedAt];
  }));
}

export function readWorkReportDraft(storage, key) {
  try {
    const draft = JSON.parse(storage.getItem(key) || "null");
    return draft?.absences && draft.activitiesByRole ? draft : null;
  } catch {
    return null;
  }
}

export function workReportDraftStatus(draft, revision, hasStoredReport) {
  if (!draft) return "none";
  if (draft.revision === revision || (!draft.revision && !hasStoredReport)) return "restore";
  return "conflict";
}
