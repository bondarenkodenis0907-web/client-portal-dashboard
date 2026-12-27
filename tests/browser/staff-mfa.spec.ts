import { createHmac, randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";

test.use({ trace: "off", screenshot: "off", video: "off" });

function totp(secret: string, step: number) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0,
    value = 0;
  const bytes: number[] = [];
  for (const char of secret.toUpperCase().replace(/=+$/, "")) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw Error("Invalid synthetic authenticator key");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", Buffer.from(bytes))
    .update(counter)
    .digest();
  return String(
    (digest.readUInt32BE(digest[digest.length - 1] & 15) & 0x7fffffff) %
      1_000_000,
  ).padStart(6, "0");
}

test("Staff TOTP enrollment and fresh sign-in enforce MFA in UI and direct API", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const api = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (api !== "http://127.0.0.1:56321")
    throw Error("Dedicated local Auth required");
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient<Database>(
    api,
    process.env.TEST_SUPABASE_SECRET_KEY!,
    opts,
  );
  const old = createClient<Database>(
    api,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    opts,
  );
  const email = `mfa-${randomUUID()}@example.test`;
  const password = randomUUID();
  let userId: string | undefined;
  const ctx = await browser.newContext({
    viewport: { width: 393, height: 873 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const login = async () => {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  try {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (created.error || !created.data.user)
      throw Error("Synthetic user creation failed");
    userId = created.data.user.id;
    expect(
      (
        await admin
          .from("service_staff")
          .insert({ user_id: userId, display_name: "MFA fixture" })
      ).error,
    ).toBeNull();
    expect(
      (await old.auth.signInWithPassword({ email, password })).error,
    ).toBeNull();
    expect((await old.rpc("staff_mfa_status")).data).toBe("optional");
    await login();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/mfa");
    await page.getByRole("button", { name: "Set up authenticator" }).click();
    const key = await page.getByLabel("Authenticator setup key").textContent();
    if (!key) throw Error("Synthetic enrollment not available");
    // Avoid a code expiring during challenge/verify.
    if (Date.now() % 30_000 > 26_000)
      await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
    const step = Math.floor(Date.now() / 30_000);
    await page.getByLabel("Six-digit code").fill(totp(key, step));
    await page.getByRole("button", { name: "Verify code" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/mfa");
    await expect(page.getByRole("status")).toContainText(
      "session has been verified",
    );
    // Independent password-only JWT created before enrollment must lose access.
    expect((await old.rpc("staff_mfa_status")).data).toBe("required");
    expect((await old.rpc("workspace_access")).data).toBe(false);
    const staff = await old.from("service_staff").select("user_id");
    expect(staff.error).toBeNull();
    expect(staff.data).toEqual([]);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await login();
    await expect(page).toHaveURL(/\/mfa$/);
    await page.goto("/dashboard/sites");
    await expect(page).toHaveURL(/\/mfa$/);
    // New time-step avoids OTP replay rejection.
    const delay = (step + 1) * 30_000 - Date.now() + 750;
    if (delay > 0) await page.waitForTimeout(delay);
    await page
      .getByLabel("Six-digit code")
      .fill(totp(key, Math.floor(Date.now() / 30_000)));
    await page.getByRole("button", { name: "Verify code" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/mfa");
    await expect(page.getByRole("status")).toContainText(
      "session has been verified",
    );
  } finally {
    await ctx.close();
    if (userId)
      expect((await admin.auth.admin.deleteUser(userId)).error).toBeNull();
  }
});
