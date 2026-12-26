import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as policy from "../src/lib/contract-policy.ts";
import { sameOriginPost } from "../src/lib/recovery-policy.ts";
import { isTransientAuthError } from "../src/lib/auth-errors.ts";

function load(path, imports) {
  const source = ts.transpileModule(
    readFileSync(new URL("../" + path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const sandbox = {
    exports: {},
    Buffer,
    require(name) {
      assert(Object.hasOwn(imports, name), "Unexpected import: " + name);
      return imports[name];
    },
  };
  runInNewContext(source, sandbox);
  return sandbox.exports;
}

const contractRoot = "src/app/dashboard/sites/[siteId]/contracts/";
test("new contract and new version pages forward only draft from query parameters", async () => {
  for (const [path, route] of [
    ["new/page.tsx", { siteId: "route-site" }],
    [
      "[contractId]/new-version/page.tsx",
      { siteId: "route-site", contractId: "route-contract" },
    ],
  ]) {
    const { default: Page } = load(contractRoot + path, {
      "@/components/portal/ContractEditorPage": {
        ContractEditorPage: (props) => props,
      },
    });
    const output = await Page({
      params: Promise.resolve(route),
      searchParams: Promise.resolve({
        siteId: "other-site",
        contractId: ["other-contract", "duplicate"],
        draft: "intended-draft",
      }),
    });
    assert.deepEqual({ ...output }, { ...route, draft: "intended-draft" });
  }
});

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const siteId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const version = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const directory = load("src/lib/facility-directory.ts", {
  react: { cache: (fn) => fn },
  "next/navigation": {},
  "./supabase/server": {},
  "./auth-errors": { isTransientAuthError },
});

async function mutation(body, result) {
  const calls = [];
  const { POST } = load("src/app/api/facility/manage/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: { getUser: async () => ({ data: { user: {} }, error: null }) },
        rpc: async (name, args) => {
          calls.push({ name, args });
          return result;
        },
      }),
    },
    "@/lib/recovery-policy": { sameOriginPost },
    "@/lib/facility-directory": directory,
    "@/lib/auth-errors": { isTransientAuthError },
    "@/lib/facility-management": { managementAccess: async () => true },
    "@/lib/contract-policy": policy,
  });
  const response = await POST(
    new Request("https://example.test/api/facility/manage", {
      method: "POST",
      headers: {
        origin: "https://example.test",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );
  return { response, calls };
}

test("all facility mutations normalize UUIDs before the RPC and acknowledge canonical IDs", async () => {
  const upper = id.toUpperCase();
  const cases = [
    {
      body: {
        action: "site",
        id: upper,
        revision: 0,
        details: {
          ...Object.fromEntries(
            Object.keys(policy.siteLimits).map((key) => [key, ""]),
          ),
          name: "Fixture",
          is_archived: false,
        },
      },
      name: "save_site",
      uuids: { p_id: id },
    },
    {
      body: {
        action: "contract",
        id: upper,
        site_id: siteId.toUpperCase(),
        version_id: version.toUpperCase(),
        revision: 0,
        details: Object.fromEntries(
          Object.keys(policy.contractLimits).map((key) => [key, ""]),
        ),
        filename: "fixture.pdf",
        pdf_base64: Buffer.from("%PDF-1.4").toString("base64"),
      },
      name: "save_contract_version",
      uuids: { p_contract_id: id, p_site_id: siteId, p_version_id: version },
    },
    ...[version.toUpperCase(), null].map((version_id) => ({
      body: { action: "publish", id: upper, revision: 1, version_id },
      name: "publish_contract",
      uuids: {
        p_contract_id: id,
        p_version_id: version_id === null ? null : version,
      },
    })),
  ];
  for (const { body, name, uuids } of cases) {
    const { response, calls } = await mutation(body, {
      error: null,
      data: { id, revision: 2 },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      saved: true,
      result: { id, revision: 2 },
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, name);
    for (const [key, value] of Object.entries(uuids))
      assert.equal(calls[0].args[key], value);
  }
});

test("not-found writes report 404 and mismatched acknowledgements still fail closed", async () => {
  const body = { action: "publish", id, revision: 1, version_id: version };
  const missing = await mutation(body, {
    error: { code: "PT404" },
    data: null,
  });
  assert.equal(missing.response.status, 404);
  assert.match((await missing.response.json()).message, /no longer available/);
  const mismatch = await mutation(body, {
    error: null,
    data: { id: siteId, revision: 2 },
  });
  assert.equal(mismatch.response.status, 503);
});
