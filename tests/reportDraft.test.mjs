import assert from "node:assert/strict";
import { canEditWorkReport, readWorkReportDraft, reportDraftRevision, workReportDraftStatus } from "../src/reportDraft.mjs";
import { reportPeriodForRange } from "../src/reportPeriod.mjs";

const assignments = [{ id: "assignment" }];
const returned = { id: "report", assignmentId: "assignment", status: "returned", updatedAt: "2026-12-01" };
const revision = reportDraftRevision(assignments, [returned]);
const freshDraft = { revision, absences: { vacation: 1 }, activitiesByRole: { assignment: [] } };
const legacy = { absences: freshDraft.absences, activitiesByRole: freshDraft.activitiesByRole };

assert.equal(readWorkReportDraft({ getItem: () => "{broken" }, "key"), null);
assert.deepEqual(readWorkReportDraft({ getItem: () => JSON.stringify(freshDraft) }, "key"), freshDraft);
assert.equal(workReportDraftStatus(freshDraft, revision, true), "restore");
assert.equal(workReportDraftStatus(freshDraft, reportDraftRevision(assignments, [{ ...returned, updatedAt: "2026-12-03" }]), true), "conflict");
assert.equal(workReportDraftStatus(legacy, revision, true), "conflict");
assert.equal(workReportDraftStatus(legacy, reportDraftRevision(assignments, []), false), "restore");
assert.equal(canEditWorkReport(returned, false), true);
assert.equal(canEditWorkReport({ ...returned, status: "submitted" }, false), false);
assert.equal(canEditWorkReport({ ...returned, status: "ready_for_signature" }, true), true);

const december = { month: 12, year: 2026 };
assert.deepEqual(reportPeriodForRange(december, { dateFrom: "2026-11-01", dateTo: "2026-11-30" }), { month: 11, year: 2026 });
assert.equal(reportPeriodForRange(december, { dateFrom: "2026-01-01", dateTo: "2026-12-31" }), december);

console.log("Work report draft revision and selected period tests passed.");
