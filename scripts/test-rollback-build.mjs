import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join, relative } from "node:path";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
import { runLocal, cleanEnvironment, projectId } from "./local-tests.mjs";

const root = process.cwd();
const rollbackSha = "db0f9fb98acd6793c6bdacfc3c2e63fc2ca210ff";
const status = await runLocal("verify");
const pack = resolve(root, "..", "audit", "rollback-builds", randomUUID());
let stage = "archive";
const source = join(pack, "rollback-source");
mkdirSync(source, { recursive: true });
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
function command(program, args, options = {}) {
  const result = spawnSync(program, args, {
    cwd: root,
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  assert.equal(
    result.status,
    0,
    "Local rollback preparation failed at " +
      stage +
      " (" +
      (result.error?.code ?? result.status) +
      ") / " +
      (
        (result.stdout?.toString() + result.stderr?.toString()).match(
          /(?:Type error:|Error:)[^\n]*/,
        )?.[0] ?? "no diagnostic"
      ).slice(0, 180),
  );
  return result.stdout;
}
const archive = command("git", ["archive", "--format=tar", rollbackSha]);
writeFileSync(join(pack, "rollback-source.tar"), archive, { flag: "wx" });
command("tar", ["-xf", "-", "-C", source], { input: archive });
const channel =
  process.platform === "win32" &&
  existsSync("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    ? "msedge"
    : undefined;
const env = {
  ...cleanEnvironment(process.env),
  NODE_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  TEST_SUPABASE_SECRET_KEY: status.SECRET_KEY,
  CLIENT_PORTAL_LOCAL_TESTS: "1",
  RECOVERY_SIGNING_SECRET: randomBytes(32).toString("hex"),
  NEXT_TELEMETRY_DISABLED: "1",
  TZ: "UTC",
  ...(channel ? { PLAYWRIGHT_CHANNEL: channel } : {}),
};
const next = (cwd) => join(cwd, "node_modules/next/dist/bin/next");
const playwright = (cwd) => join(cwd, "node_modules/@playwright/test/cli.js");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(status.API_URL, status.SECRET_KEY, options);
const client = createClient(status.API_URL, status.PUBLISHABLE_KEY, options);
const staffClient = createClient(
  status.API_URL,
  status.PUBLISHABLE_KEY,
  options,
);
const ids = [];
const suffix = randomUUID(),
  password = randomBytes(24).toString("hex"),
  email = `release-switch-${suffix}@example.test`;
const operation = randomUUID();
let server, browser, report, failure;
const facilitySite = randomUUID(),
  facilityBuilding = randomUUID();
let facilitySeeded = false;
const contractId = randomUUID(),
  contractVersionId = randomUUID();
const contractPdf = Buffer.from(
  "%PDF-1.4\nRollback contract continuity\n%%EOF",
);
const cleanup = {
  browserClosed: false,
  serverStopped: false,
  usersRemoved: true,
};
async function stop() {
  if (!server) return;
  const child = server;
  server = undefined;
  const closed = new Promise((resolve) => child.once("close", resolve));
  child.kill();
  await Promise.race([
    closed,
    delay(10000).then(() => {
      throw Error("Local rollback server did not stop");
    }),
  ]);
}
async function start(cwd) {
  assert(!server);
  server = spawn(
    process.execPath,
    [next(cwd), "start", "--hostname", "127.0.0.1", "--port", "3010"],
    { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stdout.resume();
  server.stderr.resume();
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Local rollback server exited");
    try {
      const r = await fetch("http://127.0.0.1:3010/", {
        signal: AbortSignal.timeout(1000),
      });
      if (r.ok) {
        await r.body.cancel();
        return;
      }
    } catch {}
    await delay(100);
  }
  throw Error("Local rollback server not ready");
}
async function seeRequest(id, text) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:3010/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/dashboard");
    await page.goto(`http://127.0.0.1:3010/dashboard/requests/${id}`);
    await page.getByText(text, { exact: true }).first().waitFor();
    const site = await client
      .from("sites")
      .select("id, name")
      .eq("id", facilitySite)
      .single();
    assert.equal(site.error, null);
    assert.equal(site.data.name, "Rollback retained site");
    const building = await client
      .from("buildings")
      .select("id, site_id")
      .eq("id", facilityBuilding)
      .single();
    assert.equal(building.error, null);
    assert.equal(building.data.site_id, facilitySite);
    const pdf = await client.rpc("download_contract_file", {
      p_version_id: contractVersionId,
    });
    assert.equal(pdf.error, null);
    assert.equal(
      pdf.data[0].pdf_base64.replace(/\s/g, ""),
      contractPdf.toString("base64"),
    );
    assert.equal(pdf.data[0].sha256, sha256(contractPdf));
  } finally {
    await context.close();
  }
}
try {
  console.log(
    "Building pinned rollback source against the current-schema local backend.",
  );
  stage = "rollback-dependencies";
  const npmArgs = ["ci", "--include=dev", "--no-audit", "--no-fund"];
  command("npm", npmArgs, {
    cwd: source,
    env: cleanEnvironment(process.env),
    // Windows npm is a .cmd shim. All arguments here are fixed literals.
    shell: process.platform === "win32",
    timeout: 300000,
  });
  const playwrightVersion = (cwd) =>
    JSON.parse(
      readFileSync(
        join(cwd, "node_modules/@playwright/test/package.json"),
        "utf8",
      ),
    ).version;
  if (!channel && playwrightVersion(source) !== playwrightVersion(root)) {
    stage = "rollback-browser-install";
    command(process.execPath, [playwright(source), "install", "chromium"], {
      cwd: source,
      env: cleanEnvironment(process.env),
      timeout: 300000,
    });
  }
  stage = "rollback-build";
  command(process.execPath, [next(source), "build", "--webpack"], {
    cwd: source,
    env,
  });
  await start(source);
  const config = join(pack, "rollback-tests.config.mjs");
  writeFileSync(
    config,
    `export default ${JSON.stringify({ testDir: join(source, "tests/browser"), workers: 1, retries: 0, timeout: 60000, outputDir: join(pack, "test-results"), use: { baseURL: "http://127.0.0.1:3010", viewport: { width: 1440, height: 1000 }, launchOptions: { channel }, trace: "off" } }, null, 2)};\n`,
  );
  // Keep the candidate cwd: historical test fixtures use it to identify the
  // owned local database, while the tests load the pinned runner and libraries.
  stage = "rollback-fixture-compatibility";
  // The archived application and dependencies stay byte-for-byte pinned.
  // Adapt only the old synthetic 1,001-request fixture to the current
  // daily quota; retain the tied page boundary and all other assertions.
  const archivedQa = join(source, "tests/browser/qa-regressions.spec.ts");
  assert.equal(
    command("git", ["hash-object", archivedQa]).toString().trim(),
    "f36278b0c6f170da1540a1bd14a03fdaf655aaa0",
    "Unexpected pinned QA fixture",
  );
  let qa = readFileSync(archivedQa, "utf8");
  const replaceOnce = (before, after) => {
    assert.equal(qa.split(before).length, 2, "Unexpected QA fixture shape");
    qa = qa.replace(before, after);
  };
  replaceOnce(
    `              created_at: "2026-10-30T00:00:00Z",`,
    `              // Model a retained history spread across UTC days, not a bulk
              // import that would violate the daily cap. Dates tie within each
              // group; the page boundary splits a tied timestamp.
              created_at: new Date(
                Date.UTC(2026, 8, 1 + Math.floor((batch * 500 + i) / 30)),
              ).toISOString(),`,
  );
  replaceOnce(
    `    expect(first.requests.map((r) => r.id)).toEqual(
      first.requests
        .map((r) => r.id)
        .sort()
        .reverse(),
    );`,
    `    const combined = [...first.requests, ...second.requests];
    expect(first.requests.at(-1)?.created_at).toBe(
      second.requests[0]?.created_at,
    );
    expect(combined.map((r) => r.id)).toEqual(
      [...combined]
        .sort(
          (a, b) =>
            Date.parse(b.created_at) - Date.parse(a.created_at) ||
            b.id.localeCompare(a.id),
        )
        .map((r) => r.id),
    );`,
  );
  writeFileSync(archivedQa, qa);
  stage = "rollback-browser-tests";
  command(
    process.execPath,
    [playwright(source), "test", "--config", config, "--reporter=json"],
    {
      env: {
        ...env,
        PLAYWRIGHT_JSON_OUTPUT_FILE: join(pack, "browser-report.json"),
      },
    },
  );
  const browserStats = JSON.parse(
    readFileSync(join(pack, "browser-report.json"), "utf8"),
  ).stats;
  assert.equal(
    browserStats.expected,
    35,
    "Rollback must pass all QA scenarios",
  );
  assert.equal(browserStats.unexpected, 0);
  assert.equal(browserStats.skipped, 0);
  assert.equal(browserStats.flaky, 0);
  console.log(
    "PASS: 35 browser scenarios including QA fixes against pinned rollback build on the current additive schema.",
  );
  for (const address of [email, `release-staff-${suffix}@example.test`]) {
    const r = await admin.auth.admin.createUser({
      email: address,
      password,
      email_confirm: true,
    });
    assert.equal(r.error, null);
    ids.push(r.data.user.id);
  }
  assert.equal(
    (
      await admin
        .from("service_staff")
        .insert({ user_id: ids[1], display_name: "Release test engineer" })
    ).error,
    null,
  );
  assert.equal(
    (await client.auth.signInWithPassword({ email, password })).error,
    null,
  );
  assert.equal(
    (
      await staffClient.auth.signInWithPassword({
        email: `release-staff-${suffix}@example.test`,
        password,
      })
    ).error,
    null,
  );
  assert.equal(
    (
      await admin
        .from("sites")
        .insert({ id: facilitySite, name: "Rollback retained site" })
    ).error,
    null,
  );
  facilitySeeded = true;
  assert.equal(
    (
      await admin.from("buildings").insert({
        id: facilityBuilding,
        site_id: facilitySite,
        name: "Rollback retained building",
      })
    ).error,
    null,
  );
  assert.equal(
    (
      await admin
        .from("site_memberships")
        .insert({ site_id: facilitySite, user_id: ids[0] })
    ).error,
    null,
  );
  assert.equal(
    (await admin.from("facility_managers").insert({ user_id: ids[1] })).error,
    null,
  );
  assert.equal(
    (
      await staffClient.rpc("save_contract_version", {
        p_contract_id: contractId,
        p_site_id: facilitySite,
        p_version_id: contractVersionId,
        p_expected_revision: 0,
        p_details: {
          number: "ROLLBACK-1",
          title: "Retained contract",
          customer: "Synthetic customer",
          provider: "Synthetic service",
          starts_on: "2026-01-01",
          ends_on: "",
          state: "active",
          responsible_id: ids[1],
          notes: "Continuity fixture",
        },
        p_filename: "rollback.pdf",
        p_pdf_base64: contractPdf.toString("base64"),
      })
    ).error,
    null,
  );
  assert.equal(
    (
      await staffClient.rpc("publish_contract", {
        p_contract_id: contractId,
        p_expected_revision: 1,
        p_version_id: contractVersionId,
      })
    ).error,
    null,
  );
  const args = {
    p_operation_key: operation,
    p_site: "Release test office",
    p_system: "CCTV",
    p_description: "Switch continuity probe",
    p_priority: "medium",
  };
  const made = await client.rpc("create_service_request", args);
  assert.equal(made.error, null);
  const id = made.data[0].id;
  browser = await chromium.launch({ channel });
  await seeRequest(id, args.p_description);
  await stop();
  console.log(
    "Building current candidate and checking retained request through switch and rollback.",
  );
  stage = "candidate-build";
  command(process.execPath, [next(root), "build", "--webpack"], { env });
  await start(root);
  await seeRequest(id, args.p_description);
  const progress = await staffClient.rpc("process_service_request", {
    p_request_id: id,
    p_expected_version: 1,
    p_assigned_to: ids[1],
    p_status: "in_progress",
    p_resolution: null,
  });
  assert.equal(progress.error, null);
  const closed = await staffClient.rpc("process_service_request", {
    p_request_id: id,
    p_expected_version: 2,
    p_assigned_to: ids[1],
    p_status: "closed",
    p_resolution: "Release continuity verified",
  });
  assert.equal(closed.error, null);
  await stop();
  await start(source);
  await seeRequest(id, "Release continuity verified");
  const replay = await client.rpc("create_service_request", args);
  assert.equal(replay.error, null);
  assert.equal(replay.data[0].id, id);
  assert.equal(replay.data[0].version, 3);
  assert.equal(replay.data[0].status, "closed");
  const events = await client
    .from("request_events")
    .select("id")
    .eq("request_id", id);
  assert.equal(events.error, null);
  assert.equal(events.data.length, 3);
  stage = "rollback-quota";
  // The old application must still be subject to the current database
  // quota. Keep the canonical policy active throughout the rollback drill.
  for (let i = 0; i < 29; i++) {
    const extra = await client.rpc("create_service_request", {
      ...args,
      p_operation_key: randomUUID(),
    });
    assert.equal(extra.error, null);
  }
  const overQuota = await client.rpc("create_service_request", {
    ...args,
    p_operation_key: randomUUID(),
  });
  assert.equal(overQuota.status, 429);
  const retryAtQuota = await client.rpc("create_service_request", args);
  assert.equal(retryAtQuota.error, null);
  assert.equal(retryAtQuota.data[0].id, id);
  const owned = await client.from("service_requests").select("id");
  assert.equal(owned.error, null);
  assert.equal(owned.data.length, 30);
  // Direct API writes must remain blocked independently of the frontend flag.
  const sql = (q) =>
    command(
      "docker",
      [
        "exec",
        "-i",
        `supabase_db_${projectId}`,
        "psql",
        "-XqAt",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { input: q },
    );
  sql("update private.maintenance_state set enabled=true where singleton;");
  try {
    const blocked = await client.rpc("create_service_request", {
      ...args,
      p_operation_key: randomUUID(),
    });
    assert.equal(blocked.status, 503);
  } finally {
    sql("update private.maintenance_state set enabled=false where singleton;");
  }
  report = {
    date: new Date().toISOString(),
    scope: "local synthetic, no hosted deployment",
    rollbackSource: rollbackSha,
    archiveSha256: sha256(archive),
    sourceArchive: relative(root, join(pack, "rollback-source.tar")).replaceAll(
      "\\",
      "/",
    ),
    buildDirectory: relative(root, source).replaceAll("\\", "/"),
    packageLockSha256: sha256(readFileSync(join(root, "package-lock.json"))),
    rollbackPackageLockSha256: sha256(
      readFileSync(join(source, "package-lock.json")),
    ),
    schemaMigrations: Number(
      sql("select count(*) from supabase_migrations.schema_migrations;"),
    ),
    browserScenarios: browserStats.expected,
    rollbackFixtureAdapted: "historical dates and tied-page ordering only",
    databaseQuotaBlocksRollback: true,
    sequence: [
      "rollback baseline",
      "current uncommitted candidate",
      "rollback baseline",
    ],
    retainedRequest: true,
    retainedFacilityDirectory: true,
    retainedContractPdf: true,
    retainedVersion: 3,
    retainedEvents: 3,
    idempotentReplay: true,
    databaseGateBlocksRollback: true,
    rollbackFrontendMaintenance:
      "INCLUDED; HTTP flag not exercised by this drill",
    productionChanged: false,
    hostedArtifact: "NOT_BUILT",
    result: "PENDING_CLEANUP",
  };
} catch (error) {
  failure = error;
} finally {
  try {
    await browser?.close();
    cleanup.browserClosed = true;
  } catch {
    failure ??= Error("Browser cleanup failed");
  }
  try {
    await stop();
    cleanup.serverStopped = true;
  } catch {
    failure ??= Error("Server cleanup failed");
  }
  try {
    if (facilitySeeded)
      command(
        "docker",
        [
          "exec",
          "-i",
          `supabase_db_${projectId}`,
          "psql",
          "-XqAt",
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-v",
          "ON_ERROR_STOP=1",
        ],
        {
          input: `begin; delete from public.contract_events where contract_id='${contractId}'; delete from private.contract_files where version_id='${contractVersionId}'; delete from public.contract_versions where contract_id='${contractId}'; delete from public.contracts where id='${contractId}'; commit;`,
        },
      );
    if (ids[1])
      assert.equal(
        (await admin.from("facility_managers").delete().eq("user_id", ids[1]))
          .error,
        null,
      );
  } catch {
    failure ??= Error("Contract continuity fixture cleanup failed");
  }
  if (facilitySeeded) {
    try {
      for (const table of ["site_memberships", "buildings"]) {
        assert.equal(
          (await admin.from(table).delete().eq("site_id", facilitySite)).error,
          null,
        );
      }
      assert.equal(
        (await admin.from("sites").delete().eq("id", facilitySite)).error,
        null,
      );
    } catch {
      cleanup.usersRemoved = false;
      failure ??= Error("Facility continuity fixture cleanup failed");
    }
  }
  // Delete request owner first so assigned engineers are no longer referenced.
  for (const id of ids) {
    try {
      assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
    } catch {
      cleanup.usersRemoved = false;
      failure ??= Error("Synthetic fixture cleanup failed");
    }
  }
  report ??= {
    date: new Date().toISOString(),
    scope: "local synthetic",
    rollbackSource: rollbackSha,
    productionChanged: false,
    failedStage: stage,
  };
  report.cleanup = cleanup;
  report.result = failure ? "FAIL" : "PASS";
  writeFileSync(
    "docs/evidence/rollback-build-20261030.json",
    JSON.stringify(report, null, 2) + "\n",
  );
}
if (failure) throw failure;
console.log(
  "PASS: pinned rollback build, 35 browser tests, retained request/version/history, DB quota and maintenance denial and successful cleanup.",
);
