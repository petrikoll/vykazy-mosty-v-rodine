const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { PDFDocument } = require("pdf-lib");
const JSZip = require("jszip");

async function createPdf(text) {
  const document = await PDFDocument.create();
  document.addPage().drawText(text);
  return Buffer.from(await document.save());
}

async function run() {
  const startingDirectory = process.cwd();
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "mosty-workflow-"));
  let server;
  try {
    process.chdir(temp);
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("GOOGLE_") || key.startsWith("GEMINI_")) delete process.env[key];
    }
    process.env.APP_DB_PATH = path.join(temp, "app-db.json");
    process.env.GOOGLE_SHEETS_PRIMARY = "true";
    process.env.GOOGLE_DRIVE_TOKEN_PATH = path.join(temp, "oauth.json");
    process.env.DOTENV_CONFIG_QUIET = "true";

    const { hashPin } = require("../server/auth.cjs");
    const pin = "784283";
    const employees = [
      { id: "worker", appRole: "worker", name: "Testovaci Pracovnik", pinHash: hashPin(pin) },
      { id: "manager", appRole: "manager", name: "Testovaci Garant", pinHash: hashPin(pin) },
      { id: "director", appRole: "director", name: "Testovaci Vedouci", pinHash: hashPin(pin) },
    ];
    const makeReport = (id, employeeId, positionName, status, month = 11) => ({
      id, employeeId, positionName, employeeName: employees.find((employee) => employee.id === employeeId).name,
      assignmentId: `assignment-${id}`, status, month, year: 2026,
      submittedAt: "2026-12-01T10:00:00Z", activities: [{ desc: "Fiktivní činnost", hours: 2 }],
    });
    let persisted = {
      employees,
      workReports: [
        makeReport("withdraw", "worker", "Pracovnik", "submitted"),
        makeReport("race", "worker", "Druha", "submitted"),
        makeReport("already-approved", "worker", "Treti", "approved"),
        makeReport("pdf", "manager", "Prvni", "approved"),
        makeReport("zip", "manager", "Druha", "approved"),
        makeReport("december", "manager", "Treti", "approved", 12),
      ],
    };

    let deniedDrive = false;
    let failZip = true;
    let failDecemberCommit = false;
    const driveFiles = [];
    const driveOAuth = require("../server/googleDriveOAuth.cjs");
    driveOAuth.getStatus = () => ({ connected: true, configured: true, rootFolderId: "test-root" });
    driveOAuth.getDriveContext = async () => ({ rootFolderId: "test-root", drive: { files: {
      list: async ({ q }) => {
        const parentId = /^'([^']+)' in parents/.exec(q)?.[1];
        const name = /name='([^']+)'/.exec(q)?.[1];
        const archiveKey = /value='([^']+)'/.exec(q)?.[1];
        return { data: { files: driveFiles.filter((file) => file.parents[0] === parentId
          && (archiveKey ? file.appProperties?.signedArchiveKey === archiveKey : file.name === name)) } };
      },
      create: async ({ requestBody, media }) => {
        if (media && failZip && requestBody.name.includes("__Druha__")) throw new Error("temporary failure");
        const chunks = [];
        if (media) for await (const chunk of media.body) chunks.push(chunk);
        const file = { id: `drive-${driveFiles.length + 1}`, ...requestBody, bytes: Buffer.concat(chunks) };
        driveFiles.push(file);
        return { data: file };
      },
      get: async ({ fileId, alt }) => {
        if (deniedDrive) throw new Error("invalid_grant");
        if (alt === "media") return { data: driveFiles.find(({ id }) => id === fileId).bytes };
        return { data: { mimeType: "application/vnd.google-apps.folder", capabilities: { canAddChildren: true } } };
      },
    } }});

    await fs.writeFile(process.env.APP_DB_PATH, JSON.stringify(persisted));
    const { app } = require("../server.js");
    require("../server/storage.cjs").configurePrimaryStore({
      load: async () => structuredClone(persisted),
      commit: async (_previous, next) => {
        if (failDecemberCommit && next.workReports.find(({ id }) => id === "december").status === "signed_archived") {
          throw new Error("Archiv se zapsal, ale přehled výkazů je dočasně nedostupný.");
        }
        persisted = structuredClone(next);
      },
    });
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = (url, token, method = "GET", data) => fetch(base + url, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data && !(data instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
      body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    async function login(employeeId) {
      const result = await request("/api/auth/login", "", "POST", { employeeId, pin });
      assert.equal(result.status, 200);
      return (await result.json()).token;
    }
    const worker = await login("worker");
    const manager = await login("manager");
    const director = await login("director");

    const withdraw = (id, token) => request(`/api/work-reports/${id}/withdraw`, token, "PATCH");
    const approve = (id, token) => request(`/api/work-reports/${id}/status`, token, "PATCH", { status: "approved" });
    assert.equal((await withdraw("withdraw", "")).status, 401);
    assert.equal((await withdraw("withdraw", director)).status, 404);
    assert.equal((await withdraw("already-approved", worker)).status, 409);
    assert.equal((await request("/api/work-reports/withdraw/withdraw", worker, "PATCH", { expectedSubmission: "outdated" })).status, 409);
    assert.equal((await request("/api/work-reports/withdraw/status", manager, "PATCH", { status: "approved", expectedSubmission: "outdated" })).status, 409);
    const reverted = await withdraw("withdraw", worker);
    assert.equal(reverted.status, 200);
    const { report } = await reverted.json();
    assert.equal(report.status, "draft");
    assert.equal(report.submittedAt, "");
    assert.equal(report.activities[0].hours, 2);
    assert.equal((await approve("withdraw", manager)).status, 409);
    const race = await Promise.all([withdraw("race", worker), approve("race", manager)]);
    assert.deepEqual(race.map((response) => response.status).sort(), [200, 409]);

    const driveAccess = "/api/signed-reports/drive-access";
    assert.equal((await request(driveAccess, worker)).status, 403);
    assert.equal((await (await request(driveAccess, director)).json()).available, true);
    deniedDrive = true;
    const rejectedAccess = await (await request(driveAccess, director)).json();
    assert.equal(rejectedAccess.available, false);
    assert.match(rejectedAccess.message, /obnovit připojení/);
    deniedDrive = false;

    const firstPdf = await createPdf("Prvni PDF test");
    const secondPdf = await createPdf("Druhy PDF test");
    const archive = new JSZip();
    archive.file("2026-11__Druha__Testovaci_Garant.pdf", secondPdf);
    const bundles = new FormData();
    bundles.append("month", "11");
    bundles.append("year", "2026");
    bundles.append("bundles", new Blob([firstPdf], { type: "application/pdf" }), "2026-11__Prvni__Testovaci_Garant.pdf");
    bundles.append("bundles", new Blob([await archive.generateAsync({ type: "uint8array" })], { type: "application/zip" }), "test-bundle.zip");
    const analyzed = await request("/api/signed-reports/analyze", director, "POST", bundles);
    assert.equal(analyzed.status, 200);
    const analysis = await analyzed.json();
    assert.deepEqual(analysis.candidates.map((candidate) => candidate.reportId), ["pdf", "zip"]);
    assert.ok(analysis.expectedReports.some((item) => item.id === "december"));

    const mappings = analysis.candidates.map(({ id, reportId }) => ({ candidateId: id, reportId }));
    const commit = (requestMappings, token = director, extra = {}) => request("/api/signed-reports/commit", token, "POST", {
      importId: analysis.importId, year: 2026, month: 11, mappings: requestMappings, ...extra,
    });
    const outsideMonth = await (await commit([{ candidateId: mappings[0].candidateId, reportId: "december" }])).json();
    assert.equal(outsideMonth.outcomes[0].status, "failed");
    assert.equal((await commit(mappings, manager)).status, 404);
    const partial = await commit(mappings);
    assert.equal(partial.status, 200);
    const partialBody = await partial.json();
    assert.deepEqual(partialBody.outcomes.map(({ status }) => status), ["saved", "failed"]);
    assert.equal(partialBody.outcomes[1].retryable, true);
    assert.equal(persisted.workReports.find(({ id }) => id === "zip").status, "approved");

    failZip = false;
    const commitAll = await commit(mappings);
    assert.equal(commitAll.status, 200);
    const complete = await commitAll.json();
    assert.deepEqual(complete.outcomes.map(({ status }) => status), ["saved", "saved"]);
    assert.equal(driveFiles.filter(({ bytes }) => bytes.length).length, 2);
    const retryAfterCommit = await commit(mappings);
    assert.equal(retryAfterCommit.status, 200);
    assert.deepEqual((await retryAfterCommit.json()).outcomes.map(({ status }) => status), ["saved", "saved"]);
    assert.equal(driveFiles.filter(({ bytes }) => bytes.length).length, 2);

    for (const reportId of ["pdf", "zip"]) {
      const savedReport = persisted.workReports.find(({ id }) => id === reportId);
      assert.equal(savedReport.status, "signed_archived");
      const preview = await request(`/api/work-reports/${reportId}/signed-file`, director);
      assert.equal(preview.status, 200);
      assert.match(preview.headers.get("content-type"), /application\/pdf/);
      const downloaded = Buffer.from(await preview.arrayBuffer());
      assert.deepEqual(downloaded, driveFiles.find(({ id }) => id === savedReport.driveFileId).bytes);
      assert.equal((await PDFDocument.load(downloaded)).getPageCount(), 1);
    }
    const decemberBundle = new FormData();
    decemberBundle.append("month", "11");
    decemberBundle.append("year", "2026");
    decemberBundle.append("bundles", new Blob([await createPdf("Prosincovy PDF test")], { type: "application/pdf" }), "2026-12__Treti__Testovaci_Garant.pdf");
    const decemberAnalysis = await (await request("/api/signed-reports/analyze", director, "POST", decemberBundle)).json();
    assert.equal(decemberAnalysis.candidates[0].reportId, "");
    const decemberMapping = [{ candidateId: decemberAnalysis.candidates[0].id, reportId: "december" }];
    const approveCrossPeriod = () => commit(decemberMapping, director, { importId: decemberAnalysis.importId, allowOtherPeriods: true });
    failDecemberCommit = true;
    assert.equal((await (await approveCrossPeriod()).json()).outcomes[0].status, "failed");
    assert.equal(driveFiles.filter(({ bytes }) => bytes.length).length, 3);
    assert.equal(persisted.workReports.find(({ id }) => id === "december").status, "approved");
    failDecemberCommit = false;
    assert.equal((await (await approveCrossPeriod()).json()).outcomes[0].status, "saved");
    assert.equal(driveFiles.filter(({ bytes }) => bytes.length).length, 3);
    console.log("Work reports: withdrawal, concurrent and stale review, Drive access, period constraints, PDF/ZIP archive, partial retry, recovery after storage failure and preview passed.");
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    process.chdir(startingDirectory);
    await fs.rm(temp, { recursive: true, force: true });
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
