import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  startTarget,
  assertTargetContainer,
  queryLocalDatabase,
  stopTarget,
} from "./restore-target.mjs";
import {
  assertEmptyRestoreEnvironment,
  replaceEmptyRestoreEnvironment,
} from "./restore-preflight.mjs";

// Only this checkout's owned synthetic restore backend is used. The callback
// is a sentinel, never DROP DATABASE. Fixtures are uniquely named and removed.
const suffix = randomUUID().replaceAll("-", "");
const table = `review_preflight_${suffix}`;
const schema = `review_schema_${suffix}`;
const userId = randomUUID();
const flowId = randomUUID();
let query,
  tableCreated = false,
  schemaCreated = false,
  userCreated = false,
  flowCreated = false;
try {
  startTarget();
  const container = assertTargetContainer();
  query = (sql) => queryLocalDatabase(container, sql);
  assertEmptyRestoreEnvironment(query);
  let replacements = 0;
  const replace = () => {
    replacements++;
  };
  replaceEmptyRestoreEnvironment(query, replace);
  assert.equal(replacements, 1);
  replacements = 0;

  query(
    `create table public.${table}(marker integer); insert into public.${table} values (1);`,
  );
  tableCreated = true;
  assert.throws(
    () => replaceEmptyRestoreEnvironment(query, replace),
    /unexpected database relation/,
  );
  assert.equal(query(`select count(*) from public.${table};`), "1");
  assert.equal(replacements, 0);
  query(`delete from public.${table};`);
  assert.throws(
    () => replaceEmptyRestoreEnvironment(query, replace),
    /unexpected database relation/,
  );
  query(`drop table public.${table};`);
  tableCreated = false;

  query(`create schema ${schema};`);
  schemaCreated = true;
  assert.throws(
    () => replaceEmptyRestoreEnvironment(query, replace),
    /unexpected database schema/,
  );
  query(`drop schema ${schema};`);
  schemaCreated = false;

  query(
    `insert into auth.users(id,email) values ('${userId}','review-preflight-${suffix}@example.test');`,
  );
  userCreated = true;
  assert.throws(
    () => replaceEmptyRestoreEnvironment(query, replace),
    /contains application, Auth or external integration data/,
  );
  assert.equal(
    query(`select count(*) from auth.users where id='${userId}';`),
    "1",
  );
  assert.equal(replacements, 0);
  query(`delete from auth.users where id='${userId}';`);
  userCreated = false;
  query(`insert into auth.flow_state(id,user_id,provider_type,authentication_method)
    values ('${flowId}','${userId}','recovery','otp');`);
  flowCreated = true;
  assertEmptyRestoreEnvironment(query);
  query(
    `update auth.flow_state set provider_access_token='synthetic-provider-credential' where id='${flowId}';`,
  );
  assert.throws(
    () => replaceEmptyRestoreEnvironment(query, replace),
    /contains application, Auth or external integration data/,
  );
  assert.equal(
    query(`select count(*) from auth.flow_state where id='${flowId}';`),
    "1",
  );
  query(
    `update auth.flow_state set provider_access_token=null, provider_type='external' where id='${flowId}';`,
  );
  assert.throws(
    () => replaceEmptyRestoreEnvironment(query, replace),
    /contains application, Auth or external integration data/,
  );
  query(
    `update auth.flow_state set provider_type='recovery', user_id=null where id='${flowId}';`,
  );
  assert.throws(
    () => replaceEmptyRestoreEnvironment(query, replace),
    /contains application, Auth or external integration data/,
  );
  assert.equal(replacements, 0);
  query(`delete from auth.flow_state where id='${flowId}';`);
  flowCreated = false;
  assertEmptyRestoreEnvironment(query);
  const privateCreated =
    query(
      "select not exists(select 1 from pg_namespace where nspname='private')",
    ) === "t";
  const switchCreated =
    query("select to_regclass('private.maintenance_state') is null") === "t";
  let columnAdded = false;
  if (switchCreated)
    query(
      "create schema if not exists private; create table private.maintenance_state(singleton boolean primary key check(singleton),enabled boolean not null); insert into private.maintenance_state values(true,false);",
    );
  try {
    assertEmptyRestoreEnvironment(query);
    query("update private.maintenance_state set enabled=true;");
    assert.throws(
      () => replaceEmptyRestoreEnvironment(query, replace),
      /contains application/,
    );
    query("delete from private.maintenance_state;");
    assert.throws(
      () => replaceEmptyRestoreEnvironment(query, replace),
      /contains application/,
    );
    query(
      "insert into private.maintenance_state values(true,false); alter table private.maintenance_state add column unexpected text;",
    );
    columnAdded = true;
    assert.throws(
      () => replaceEmptyRestoreEnvironment(query, replace),
      /contains application/,
    );
    assert.equal(replacements, 0);
  } finally {
    if (switchCreated) query("drop table private.maintenance_state;");
    else {
      if (columnAdded)
        query("alter table private.maintenance_state drop column unexpected;");
      query(
        "insert into private.maintenance_state select true,false where not exists(select 1 from private.maintenance_state); update private.maintenance_state set enabled=false where singleton;",
      );
    }
    if (privateCreated) query("drop schema private;");
  }
  // The quota policy may be seeded in a disposable target, but only with
  // canonical defaults. Do not treat arbitrary application settings as empty.
  const quotaSchemaCreated =
    query(
      "select not exists(select 1 from pg_namespace where nspname='private')",
    ) === "t";
  const quotaCreated =
    query("select to_regclass('private.write_limits') is null") === "t";
  let quotaColumnAdded = false;
  if (quotaCreated)
    query(`create schema if not exists private;
      create table private.write_limits(
        singleton boolean primary key default true,
        legacy_per_user_day integer not null default 30,
        legacy_per_day integer not null default 300,
        defect_per_user_day integer not null default 60,
        defect_per_day integer not null default 300,
        photo_per_user_day integer not null default 80,
        photo_per_day integer not null default 400,
        photo_max_count integer not null default 2000,
        photo_max_bytes bigint not null default 100663296,
        lock_version boolean not null default false
      );
      insert into private.write_limits(singleton) values(true);`);
  const originalLock =
    query("select lock_version from private.write_limits;") === "t";
  try {
    assertEmptyRestoreEnvironment(query);
    query("update private.write_limits set lock_version=not lock_version;");
    assertEmptyRestoreEnvironment(query);
    query("update private.write_limits set photo_max_bytes=100663297;");
    assert.throws(
      () => replaceEmptyRestoreEnvironment(query, replace),
      /contains application/,
    );
    assert.equal(
      query("select photo_max_bytes from private.write_limits;"),
      "100663297",
    );
    query("update private.write_limits set photo_max_bytes=100663296;");
    query("alter table private.write_limits add column unexpected text;");
    quotaColumnAdded = true;
    assert.throws(
      () => replaceEmptyRestoreEnvironment(query, replace),
      /contains application/,
    );
    query("alter table private.write_limits drop column unexpected;");
    quotaColumnAdded = false;
    query("delete from private.write_limits;");
    assert.throws(
      () => replaceEmptyRestoreEnvironment(query, replace),
      /contains application/,
    );
    assert.equal(replacements, 0);
  } finally {
    if (quotaCreated) query("drop table private.write_limits;");
    else {
      if (quotaColumnAdded)
        query("alter table private.write_limits drop column unexpected;");
      query(`insert into private.write_limits(singleton) values(true) on conflict do nothing;
        update private.write_limits set photo_max_bytes=100663296,lock_version=${originalLock} where singleton;`);
    }
    if (quotaSchemaCreated) query("drop schema private;");
  }
  assertEmptyRestoreEnvironment(query);
  console.log(
    "PASS: owned restore preflight accepts empty platform state; refuses unknown populated/empty tables, unknown schema, Auth data and altered quota state before replacement; fixture rows preserved.",
  );
} finally {
  try {
    if (query) {
      if (userCreated) query(`delete from auth.users where id='${userId}';`);
      if (flowCreated)
        query(`delete from auth.flow_state where id='${flowId}';`);
      if (tableCreated) query(`drop table public.${table};`);
      if (schemaCreated) query(`drop schema ${schema};`);
    }
  } finally {
    stopTarget();
  }
}
