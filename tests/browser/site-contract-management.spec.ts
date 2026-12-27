import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import { randomUUID, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Database } from "../../src/lib/supabase/database.types";
test.use({ trace: "off" });
async function fixture() {
  const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (api !== "http://127.0.0.1:56321")
    throw Error("Dedicated local API required");
  const project =
    "client-portal-tests-" +
    createHash("sha256").update(process.cwd()).digest("hex").slice(0, 8);
  const owner = JSON.parse(readFileSync(".local-tests/owner.json", "utf8"));
  if (owner.root !== process.cwd() || owner.projectId !== project)
    throw Error("Owned fixture source required");
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient<Database>(
    api,
    process.env.TEST_SUPABASE_SECRET_KEY!,
    options,
  );
  const clients = Array.from({ length: 4 }, () =>
    createClient<Database>(
      api,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      options,
    ),
  );
  const users: { id: string; email: string }[] = [];
  const sites: string[] = [];
  const password = randomUUID();
  let scopeTouched = false;
  function localOperator(sql: string) {
    return execFileSync(
      "docker",
      [
        "exec",
        "-i",
        `supabase_db_${project}`,
        "psql",
        "-XqAt",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { input: sql, stdio: ["pipe", "pipe", "pipe"], encoding: "utf8" },
    ).trim();
  }
  function setScope(enabled: boolean, contract?: string, building?: string) {
    if (enabled) {
      const ids = [users[3].id, sites[0], contract, building];
      if (
        !ids.every((id) => typeof id === "string" && /^[a-f0-9-]{36}$/.test(id))
      )
        throw Error("Invalid fixture scope ID");
      scopeTouched = true;
      localOperator(
        `begin; insert into private.staff_context_grants(user_id,site_id,contract_id,building_id) values ('${ids.join("','")}'); update private.staff_scope_state set enabled=true where singleton; commit;`,
      );
    } else if (scopeTouched) {
      localOperator(
        `begin; update private.staff_scope_state set enabled=false where singleton; delete from private.staff_context_grants where user_id='${users[3].id}'; commit;`,
      );
      scopeTouched = false;
    }
  }
  function revokeScope() {
    if (!scopeTouched) throw Error("Scope fixture not active");
    localOperator(
      `delete from private.staff_context_grants where user_id='${users[3].id}';`,
    );
  }
  async function cleanup() {
    setScope(false);
    for (const id of sites) {
      if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Invalid fixture ID");
      execFileSync(
        "docker",
        [
          "exec",
          "-i",
          `supabase_db_${project}`,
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
          input: `begin;
    delete from private.defect_photos where request_id in(select id from public.service_requests where site_id='${id}');
    delete from public.service_requests where site_id='${id}';
    delete from private.staff_context_grants where site_id='${id}';
    delete from public.contract_buildings where site_id='${id}';
    delete from public.contract_events where contract_id in(select id from public.contracts where site_id='${id}');
    delete from private.contract_files where version_id in(select v.id from public.contract_versions v join public.contracts c on c.id=v.contract_id where c.site_id='${id}');
    delete from public.contract_versions where contract_id in(select id from public.contracts where site_id='${id}');
    delete from public.contracts where site_id='${id}';
    delete from public.site_memberships where site_id='${id}';delete from public.buildings where site_id='${id}';delete from public.sites where id='${id}';commit;`,
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
    }
    for (const user of users) {
      expect(
        (await admin.from("facility_managers").delete().eq("user_id", user.id))
          .error,
      ).toBeNull();
      expect((await admin.auth.admin.deleteUser(user.id)).error).toBeNull();
    }
  }
  try {
    for (let i = 0; i < 4; i++) {
      const email = `contract-ui-${randomUUID()}@example.test`;
      const made = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (made.error || !made.data.user) throw Error("Fixture creation failed");
      users.push({ id: made.data.user.id, email });
      expect(
        (await clients[i].auth.signInWithPassword({ email, password })).error,
      ).toBeNull();
    }
    expect(
      (
        await admin.from("service_staff").insert([
          { user_id: users[0].id, display_name: "Contract manager" },
          { user_id: users[3].id, display_name: "Ordinary engineer" },
        ])
      ).error,
    ).toBeNull();
    expect(
      (await admin.from("facility_managers").insert({ user_id: users[0].id }))
        .error,
    ).toBeNull();
    sites.push(randomUUID(), randomUUID());
    expect(
      (
        await admin.from("sites").insert(
          sites.map((id, i) => ({
            id,
            name: `Contract site ${i}`,
            customer_name: "Fixture customer",
          })),
        )
      ).error,
    ).toBeNull();
    expect(
      (
        await admin
          .from("site_memberships")
          .insert(
            sites.map((site_id, i) => ({ site_id, user_id: users[i + 1].id })),
          )
      ).error,
    ).toBeNull();
  } catch (e) {
    await cleanup();
    throw e;
  }
  return {
    admin,
    clients,
    users,
    sites,
    cleanup,
    setScope,
    revokeScope,
    async login(page: Page, actor = 0) {
      await page.goto("/login");
      await page.getByLabel("Email address").fill(users[actor].email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
    },
  };
}

test("manager creates and edits site; concurrent stale edit and non-manager access are rejected", async ({
  page,
}) => {
  const f = await fixture();
  let other: Page | undefined;
  try {
    await f.login(page);
    await page.goto("/dashboard/sites");
    await page.getByRole("link", { name: "New site", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "New site", exact: true }),
    ).toBeVisible();
    const id = new URL(page.url()).searchParams.get("draft")!;
    f.sites.push(id);
    await page.getByLabel("Site name", { exact: true }).fill("Managed office");
    await page.getByLabel("Customer", { exact: true }).fill("Office customer");
    await page.getByLabel("Contact email").fill("office@example.test");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp("/sites/" + id + "$"));
    await expect(
      page.getByRole("heading", { name: "Managed office", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Edit site", exact: true }).click();
    other = await page.context().newPage();
    await other.goto(`/dashboard/sites/${id}/edit`);
    await expect(other.getByLabel("Site name")).toHaveValue("Managed office");
    await page.getByLabel("Site name").fill("Updated office");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Updated office", exact: true }),
    ).toBeVisible();
    await other.getByLabel("Site name").fill("Stale office");
    await other.getByRole("button", { name: "Save", exact: true }).click();
    await expect(other.locator("form").getByRole("alert")).toContainText(
      "changed",
    );
    await expect(other.getByLabel("Site name")).toHaveValue("Stale office");
    const saved = await f.admin
      .from("sites")
      .select("name,version")
      .eq("id", id)
      .single();
    expect(saved.data).toEqual({ name: "Updated office", version: 2 });
    const denied = await f.clients[3].rpc("save_site", {
      p_id: id,
      p_expected_version: 2,
      p_details: {
        name: "Hacked",
        address: "",
        customer_name: "",
        contact_name: "",
        contact_email: "",
        contact_phone: "",
        is_archived: false,
      },
    });
    expect(denied.error?.code).toBe("42501");
  } finally {
    await other?.close();
    await f.cleanup();
  }
});

test("PDF versions remain private until publication; replacing or revoking publication changes download access", async ({
  page,
  browser,
}) => {
  const f = await fixture();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const clientPage = await ctx.newPage();
  const pdf = Buffer.from("%PDF-1.4\nFirst contract edition\n%%EOF");
  try {
    await f.login(page);
    await page.goto(`/dashboard/sites/${f.sites[0]}/contracts`);
    await page.getByRole("link", { name: "New contract", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "New contract", exact: true }),
    ).toBeVisible();
    await page.getByLabel("Contract number").fill("CP-2026-1");
    await page.getByLabel("Contract title").fill("First service agreement");
    await page.getByLabel("Service provider").fill("Fixture service");
    await page.getByLabel("Starts on").fill("2026-01-01");
    await page.getByLabel("Responsible staff").selectOption(f.users[0].id);
    await page.getByLabel("Contract PDF", { exact: false }).setInputFiles({
      name: "contract.pdf",
      mimeType: "application/pdf",
      buffer: pdf,
    });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Contract versions", exact: true }),
    ).toBeVisible();
    const url = new URL(page.url()).pathname;
    const id = url.split("/").at(-1)!;
    const rows = await f.admin
      .from("contract_versions")
      .select("id")
      .eq("contract_id", id);
    expect(rows.data).toHaveLength(1);
    const v1 = rows.data![0].id;
    expect(
      (await f.clients[1].from("contracts").select("id").eq("id", id)).data,
    ).toEqual([]);
    const file = await page.request.get(`/api/facility/files/${v1}`);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-disposition"]).toContain("attachment;");
    expect(await file.body()).toEqual(pdf);
    const article = page.getByRole("article").filter({
      has: page.getByRole("heading", {
        name: "First service agreement",
        exact: true,
      }),
    });
    await article.getByRole("checkbox").check();
    await article
      .getByRole("button", { name: "Publish version 1", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Remove client publication" }),
    ).toBeVisible();
    await f.login(clientPage, 1);
    await clientPage.goto(url);
    await expect(
      clientPage.getByRole("heading", {
        name: "First service agreement",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      clientPage.getByRole("link", { name: "New version", exact: true }),
    ).toHaveCount(0);
    expect(
      (await clientPage.request.get(`/api/facility/files/${v1}`)).status(),
    ).toBe(200);
    expect(
      (await f.clients[2].rpc("download_contract_file", { p_version_id: v1 }))
        .data,
    ).toEqual([]);
    const denied = await clientPage.request.post("/api/facility/manage", {
      headers: { Origin: new URL(clientPage.url()).origin },
      data: { action: "publish", id, revision: 2, version_id: null },
    });
    expect(denied.status()).toBe(403);
    await page.getByRole("link", { name: "New version", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "New contract version", exact: true }),
    ).toBeVisible();
    await page.getByLabel("Contract title").fill("Second internal edition");
    await page.getByLabel("Contract PDF", { exact: false }).setInputFiles({
      name: "second.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\nSecond edition\n%%EOF"),
    });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "Second internal edition",
        exact: true,
      }),
    ).toBeVisible();
    const versions = await f.admin
      .from("contract_versions")
      .select("id,version")
      .eq("contract_id", id)
      .order("version");
    expect(versions.data).toHaveLength(2);
    const v2 = versions.data![1].id;
    await clientPage.reload();
    await expect(
      clientPage.getByRole("heading", {
        name: "First service agreement",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      clientPage.getByText("Second internal edition", { exact: true }),
    ).toHaveCount(0);
    expect(
      (await clientPage.request.get(`/api/facility/files/${v2}`)).status(),
    ).toBe(404);
    const second = page.getByRole("article").filter({
      has: page.getByRole("heading", {
        name: "Second internal edition",
        exact: true,
      }),
    });
    await second.getByRole("checkbox").check();
    await second.getByRole("button", { name: "Publish version 2" }).click();
    await expect(second.getByText(/Published to site clients/)).toBeVisible();
    await clientPage.reload();
    await expect(
      clientPage.getByRole("heading", {
        name: "Second internal edition",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      (await clientPage.request.get(`/api/facility/files/${v1}`)).status(),
    ).toBe(404);
    const remove = page.locator("form").filter({
      has: page.getByRole("button", { name: "Remove client publication" }),
    });
    await remove.getByRole("checkbox").check();
    const removed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/facility/manage") &&
        response.request().method() === "POST",
    );
    await remove
      .getByRole("button", { name: "Remove client publication" })
      .click();
    expect((await removed).status()).toBe(200);
    await expect(
      second.getByRole("button", { name: "Publish version 2" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Remove client publication" }),
    ).toHaveCount(0);
    expect(
      (await clientPage.request.get(`/api/facility/files/${v2}`)).status(),
    ).toBe(404);
    expect(
      (await f.clients[1].from("contracts").select("id").eq("id", id)).data,
    ).toEqual([]);
    expect(
      await clientPage.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  } finally {
    await ctx.close();
    await f.cleanup();
  }
});

test("lost save acknowledgement keeps operation identity; role revoke and cross-origin writes fail closed", async ({
  page,
}) => {
  const f = await fixture();
  try {
    await f.login(page);
    await page.goto("/dashboard/sites/new");
    await expect(
      page.getByRole("heading", { name: "New site", exact: true }),
    ).toBeVisible();
    const id = new URL(page.url()).searchParams.get("draft")!;
    f.sites.push(id);
    await page.getByLabel("Site name").fill("Acknowledgement probe");
    await page.route("**/api/facility/manage", async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort("failed");
    });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText(
      "Save result is not confirmed",
    );
    await page.unroute("**/api/facility/manage");
    await page.getByRole("button", { name: "Reload saved details" }).click();
    await expect(
      page.getByRole("heading", { name: "Edit site", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Site name")).toHaveValue(
      "Acknowledgement probe",
    );
    expect(
      (await f.admin.from("sites").select("id").eq("id", id)).data,
    ).toHaveLength(1);
    const csrf = await page.request.post("/api/facility/manage", {
      headers: { Origin: "https://untrusted.example" },
      data: { action: "site", id, revision: 1 },
    });
    expect(csrf.status()).toBe(403);
    expect(
      (
        await f.admin
          .from("facility_managers")
          .update({ is_active: false })
          .eq("user_id", f.users[0].id)
      ).error,
    ).toBeNull();
    const revoked = await page.request.post("/api/facility/manage", {
      headers: { Origin: new URL(page.url()).origin },
      data: { action: "site", id, revision: 1 },
    });
    expect(revoked.status()).toBe(403);
  } finally {
    await f.cleanup();
  }
});

test("contract editor keeps route identities; uppercase UUID writes acknowledge the canonical saved record", async ({
  page,
}) => {
  const f = await fixture();
  try {
    await f.login(page);
    const origin = new URL(page.url()).origin;
    const site = f.sites[0];
    const otherSite = f.sites[1];
    const id = randomUUID();
    const version = randomUUID();
    const details = {
      number: "ROUTE-1",
      title: "Original contract",
      customer: "Fixture customer",
      provider: "Fixture service",
      starts_on: "2026-01-01",
      ends_on: "",
      state: "draft",
      responsible_id: f.users[0].id,
      notes: "",
    };
    const saved = await page.request.post("/api/facility/manage", {
      headers: { Origin: origin },
      data: {
        action: "contract",
        id: id.toUpperCase(),
        site_id: site.toUpperCase(),
        version_id: version.toUpperCase(),
        revision: 0,
        details,
        filename: "fixture.pdf",
        pdf_base64: Buffer.from("%PDF-1.4\nFixture\n%%EOF").toString("base64"),
      },
    });
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toMatchObject({
      saved: true,
      result: { id, version_id: version, revision: 1 },
    });
    expect(
      (
        await f.admin
          .from("contracts")
          .select("site_id,revision")
          .eq("id", id)
          .single()
      ).data,
    ).toEqual({ site_id: site, revision: 1 });

    const draft = randomUUID();
    await page.goto(
      `/dashboard/sites/${site}/contracts/new?draft=${draft}&siteId=${otherSite}&contractId=${id}`,
    );
    await expect(
      page.getByRole("heading", { name: "New contract", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Contract site 0", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Contract title")).toHaveValue("");

    await page.goto(
      `/dashboard/sites/${site}/contracts/${id}/new-version?draft=${draft}&siteId=${otherSite}&contractId=${randomUUID()}`,
    );
    await expect(
      page.getByRole("heading", { name: "New contract version", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Contract site 0", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Contract title")).toHaveValue(details.title);

    const published = await page.request.post("/api/facility/manage", {
      headers: { Origin: origin },
      data: {
        action: "publish",
        id: id.toUpperCase(),
        revision: 1,
        version_id: version.toUpperCase(),
      },
    });
    expect(published.status()).toBe(200);
    expect(await published.json()).toMatchObject({
      saved: true,
      result: { id, revision: 2 },
    });
    const missing = await page.request.post("/api/facility/manage", {
      headers: { Origin: origin },
      data: { action: "publish", id, revision: 2, version_id: randomUUID() },
    });
    expect(missing.status()).toBe(404);
    expect(
      (
        await f.admin
          .from("contracts")
          .select("published_version_id,revision")
          .eq("id", id)
          .single()
      ).data,
    ).toEqual({ published_version_id: version, revision: 2 });
  } finally {
    await f.cleanup();
  }
});

test("contract buildings stay scoped to the contract and internal staff on mobile", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const f = await fixture();
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const other = await mobile.newPage();
  try {
    const site = f.sites[0],
      b1 = randomUUID(),
      b2 = randomUUID(),
      foreign = randomUUID();
    const ids = [randomUUID(), randomUUID()];
    expect(
      (
        await f.admin.from("buildings").insert([
          {
            id: b1,
            site_id: site,
            name: "Building Alpha",
            address: "Test street 1",
          },
          { id: b2, site_id: site, name: "Building Beta", address: "" },
          {
            id: foreign,
            site_id: f.sites[1],
            name: "Foreign building",
            address: "",
          },
        ])
      ).error,
    ).toBeNull();
    for (const [i, id] of ids.entries()) {
      expect(
        (
          await f.clients[0].rpc("save_contract_version", {
            p_contract_id: id,
            p_site_id: site,
            p_version_id: randomUUID(),
            p_expected_revision: 0,
            p_details: {
              number: "CP-B0" + i,
              title: "Workspace contract " + i,
              customer: "Fixture",
              provider: "Service",
              starts_on: "2026-01-01",
              ends_on: "",
              state: "active",
              responsible_id: f.users[0].id,
              notes: "",
            },
            p_filename: "fixture.pdf",
            p_pdf_base64: Buffer.from("%PDF-1.4 fixture").toString("base64"),
          })
        ).error,
      ).toBeNull();
    }
    await f.login(page);
    const base = `/dashboard/sites/${site}/contracts/${ids[0]}`;
    await page.goto(`/dashboard/sites/${site}/contracts`);
    await page.getByRole("link", { name: /Workspace contract 0/ }).click();
    await expect(
      page.getByRole("heading", { name: "Buildings in this contract" }),
    ).toBeVisible();
    await expect(
      page.getByText("No buildings linked to this contract yet."),
    ).toBeVisible();
    await expect(
      page.getByRole("option", { name: "Foreign building" }),
    ).toHaveCount(0);
    for (const id of [b1, b2]) {
      await page.getByLabel("Add existing building").selectOption(id);
      await page.getByRole("button", { name: "Link building" }).click();
      await expect(
        page.getByRole("link", {
          name: new RegExp(id === b1 ? "Building Alpha" : "Building Beta"),
        }),
      ).toBeVisible();
    }
    await page.reload();
    await expect(page.getByText("2 linked")).toBeVisible();
    const otherBase = `/dashboard/sites/${site}/contracts/${ids[1]}`;
    await page.goto(otherBase);
    await page.getByLabel("Add existing building").selectOption(b1);
    await page.getByRole("button", { name: "Link building" }).click();
    await expect(page.getByText("1 linked")).toBeVisible();
    await expect(page.getByRole("link", { name: /Building Beta/ })).toHaveCount(
      0,
    );
    const denied = await page.request.post("/api/facility/contract-buildings", {
      headers: { Origin: new URL(page.url()).origin },
      data: { siteId: site, contractId: ids[1], buildingId: foreign },
    });
    expect(denied.status()).toBe(404);
    await f.login(other, 3);
    await other.goto(`/dashboard/sites/${site}/contracts`);
    await other.getByRole("link", { name: /Workspace contract 0/ }).click();
    await other.getByRole("link", { name: /Building Alpha/ }).click();
    await expect(other).toHaveURL(base + "/buildings/" + b1);
    await expect(
      other.getByRole("heading", { name: "Building Alpha" }),
    ).toBeVisible();
    await expect(other.getByText("Battery measurements")).toBeVisible();
    expect(
      await other.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    // Mobile symptom-first flow; the server commits but the phone loses the response.
    const buildingPath = base + "/buildings/" + b1;
    const fault = "Camera is offline; cause not yet known";
    await other.getByLabel("Technical system").fill("CCTV");
    await other.getByLabel("Equipment / location").fill("Cabinet 2");
    await other.getByLabel("Observed fault").fill(fault);
    await other.route(
      "**/rest/v1/rpc/create_building_defect*",
      async (route) => {
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        await route.abort("failed");
      },
      { times: 1 },
    );
    await other.getByRole("button", { name: "Create defect" }).click();
    await expect(
      other.locator("form[aria-busy]").getByRole("alert"),
    ).toContainText("Unable to confirm");
    await expect(other.getByLabel("Observed fault")).toHaveValue(fault);
    const first = await f.admin
      .from("service_requests")
      .select("id, site_id, contract_id, building_id")
      .eq("user_id", f.users[3].id);
    expect(first.error).toBeNull();
    expect(first.data).toHaveLength(1);
    const defect = first.data![0];
    expect(defect).toMatchObject({
      site_id: site,
      contract_id: ids[0],
      building_id: b1,
    });
    await other.getByRole("button", { name: "Create defect" }).click();
    await expect(other).toHaveURL("/dashboard/requests/" + defect.id);
    await expect(other.getByText(fault, { exact: true })).toBeVisible();
    expect(
      (
        await f.admin
          .from("service_requests")
          .select("id")
          .eq("user_id", f.users[3].id)
      ).data,
    ).toEqual([{ id: defect.id }]);
    expect(
      (
        await f.admin
          .from("request_events")
          .select("id")
          .eq("request_id", defect.id)
      ).data,
    ).toHaveLength(1);
    const photoRoot = `/api/defects/${defect.id}/photos`;
    const beforeUrl = photoRoot + "/before/1";
    const afterUrl = photoRoot + "/after/1";
    const evidence = await Promise.all(
      ["red", "blue"].map((background) =>
        sharp({ create: { width: 24, height: 24, channels: 3, background } })
          .jpeg()
          .toBuffer(),
      ),
    );
    await other.getByLabel("Before photo 1", { exact: true }).setInputFiles({
      name: "before.jpg",
      mimeType: "image/jpeg",
      buffer: evidence[0],
    });
    await other.route(
      "**" + beforeUrl,
      async (route) => {
        expect(route.request().method()).toBe("POST");
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort("failed");
      },
      { times: 1 },
    );
    await other
      .getByRole("button", { name: "Upload before photo 1", exact: true })
      .click();
    await expect(
      other.getByRole("region", { name: "Defect photos" }).getByRole("alert"),
    ).toContainText("Save not confirmed");
    await other
      .getByRole("button", { name: "Upload before photo 1", exact: true })
      .click();
    await expect(other.getByAltText("Before photo 1")).toBeVisible();
    await other.getByAltText("Before photo 1").scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        other
          .getByAltText("Before photo 1")
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
    const meta = await f.clients[3].rpc("list_defect_photos", {
      p_request_id: defect.id,
    });
    expect(meta.error).toBeNull();
    expect(meta.data).toHaveLength(1);
    const before = await other.request.get(beforeUrl);
    expect(before.status()).toBe(200);
    expect(before.headers()["cache-control"]).toContain("no-store");
    expect(before.headers()["content-type"]).toBe("image/jpeg");
    expect(
      createHash("sha256")
        .update(await before.body())
        .digest("hex"),
    ).toBe(meta.data![0].sha256);
    expect(
      (
        await other.request.post(beforeUrl, {
          headers: {
            Origin: "https://other.example.test",
            "Content-Type": "image/jpeg",
          },
          data: evidence[1],
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await other.request.post(beforeUrl, {
          headers: {
            Origin: new URL(other.url()).origin,
            "Content-Type": "image/jpeg",
          },
          data: evidence[1],
        })
      ).status(),
    ).toBe(409);
    await page.goto("/dashboard/staff");
    await expect(
      page.getByRole("row").filter({ hasText: fault }),
    ).toBeVisible();
    await other.getByLabel("Assigned engineer").selectOption(f.users[3].id);
    await other.getByRole("button", { name: "Assign and start work" }).click();
    await other
      .getByLabel("Completed work")
      .fill("Connector repaired and video verified");
    await other
      .getByRole("button", { name: "Close request", exact: true })
      .click();
    await expect(
      other.getByRole("heading", { name: "Work completed" }),
    ).toBeVisible();
    await expect(other.getByText(fault, { exact: true })).toBeVisible();
    await other.getByLabel("After photo 1", { exact: true }).setInputFiles({
      name: "after.jpg",
      mimeType: "image/jpeg",
      buffer: evidence[1],
    });
    await other
      .getByRole("button", { name: "Upload after photo 1", exact: true })
      .click();
    await expect(other.getByAltText("After photo 1")).toBeVisible();
    await other.reload();
    await expect(other.getByAltText("Before photo 1")).toBeVisible();
    await expect(other.getByAltText("After photo 1")).toBeVisible();
    const after = await other.request.get(afterUrl);
    expect(after.status()).toBe(200);
    const pixels = await sharp(await after.body())
      .raw()
      .toBuffer();
    expect(pixels[2]).toBeGreaterThan(200);
    expect(
      await other.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await other.getByRole("link", { name: /Contract building/ }).click();
    await expect(other).toHaveURL(buildingPath);
    await expect(
      other.getByText("Result: Connector repaired and video verified"),
    ).toBeVisible();
    await other.reload();
    await expect(other.getByText(fault, { exact: true })).toBeVisible();
    expect(
      (
        await f.admin
          .from("request_events")
          .select("id")
          .eq("request_id", defect.id)
      ).data,
    ).toHaveLength(3);
    await other.goto(otherBase + "/buildings/" + b1);
    await expect(
      other.getByText("No defects recorded for this contract building."),
    ).toBeVisible();
    await other.goto(otherBase + "/buildings/" + b2);
    await expect(
      other.getByRole("heading", { name: "Site or building unavailable" }),
    ).toBeVisible();
    await other.goto(base);
    await expect(
      other.getByRole("button", { name: "Link building" }),
    ).toHaveCount(0);
    expect(
      (
        await other.request.post("/api/facility/contract-buildings", {
          headers: { Origin: new URL(other.url()).origin },
          data: { siteId: site, contractId: ids[0], buildingId: b1 },
        })
      ).status(),
    ).toBe(403);
    // Activate exact contract-building scope in the owned local test only.
    f.setScope(true, ids[0], b1);
    await other.goto(base);
    await expect(
      other.getByRole("link", { name: /Building Alpha/ }),
    ).toBeVisible();
    await expect(
      other.getByRole("link", { name: /Building Beta/ }),
    ).toHaveCount(0);
    await other.goto(otherBase + "/buildings/" + b1);
    await expect(
      other.getByRole("heading", { name: "Site or building unavailable" }),
    ).toBeVisible();
    expect((await other.request.get(beforeUrl)).status()).toBe(200);
    f.revokeScope();
    expect((await other.request.get(beforeUrl)).status()).toBe(404);
    expect(
      (
        await f.clients[3]
          .from("service_requests")
          .select("id")
          .eq("id", defect.id)
      ).data,
    ).toEqual([]);
    f.setScope(false);
    // A revoked creator loses both their own internal record and history.
    expect(
      (
        await f.admin
          .from("service_staff")
          .update({ is_active: false })
          .eq("user_id", f.users[3].id)
      ).error,
    ).toBeNull();
    expect(
      (
        await f.clients[3]
          .from("service_requests")
          .select("id")
          .eq("id", defect.id)
      ).data,
    ).toEqual([]);
    expect(
      (
        await f.clients[3]
          .from("request_events")
          .select("id")
          .eq("request_id", defect.id)
      ).data,
    ).toEqual([]);
    expect((await other.request.get(beforeUrl)).status()).toBe(404);
    expect(
      (
        await f.clients[3].rpc("download_defect_photo", {
          p_request_id: defect.id,
          p_phase: "before",
          p_slot: 1,
        })
      ).data,
    ).toEqual([]);
    await other.context().clearCookies();
    await f.login(other, 1);
    expect((await other.request.get(afterUrl)).status()).toBe(404);
    expect(
      (
        await f.clients[1].rpc("list_defect_photos", {
          p_request_id: defect.id,
        })
      ).data,
    ).toEqual([]);
    expect(
      (
        await f.clients[1]
          .from("service_requests")
          .select("id")
          .eq("id", defect.id)
      ).data,
    ).toEqual([]);
    expect(
      (
        await f.clients[1]
          .from("request_events")
          .select("id")
          .eq("request_id", defect.id)
      ).data,
    ).toEqual([]);
    await other.goto(base + "/buildings/" + b1);
    await expect(
      other.getByRole("heading", { name: "Site or building unavailable" }),
    ).toBeVisible();
    expect(
      (await f.clients[1].from("contract_buildings").select("building_id"))
        .data,
    ).toEqual([]);
  } finally {
    await mobile.close();
    await f.cleanup();
  }
});
