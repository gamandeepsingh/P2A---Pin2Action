"use server";

import { refresh } from "next/cache";
import { ISSUE_TYPES } from "@/lib/issue-types";
import { requireAdmin } from "@/server/admin/auth";
import {
  AdminInputError,
  cancelJob,
  requeueRejected,
  retryJob,
  setReportStatus,
  updateSettings,
  upsertAuthority,
} from "@/server/admin/mutations";
import { getDb } from "@/server/db/client";

export interface ActionState {
  ok: boolean;
  message: string;
}

/** Every action re-checks the allowlist: action ids are public endpoints. */
async function run(fn: (actor: string) => Promise<void>, success: string): Promise<ActionState> {
  const actor = await requireAdmin();
  try {
    await fn(actor);
  } catch (err) {
    if (err instanceof AdminInputError) return { ok: false, message: err.message };
    throw err;
  }
  refresh();
  return { ok: true, message: success };
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function requeueAction(_: ActionState | null, f: FormData) {
  return run(async (actor) => requeueRejected(await getDb(), actor, str(f, "id")), "Re-queued for posting");
}

export async function retryJobAction(_: ActionState | null, f: FormData) {
  return run(async (actor) => retryJob(await getDb(), actor, str(f, "id")), "Job will run on the next cron tick");
}

export async function cancelJobAction(_: ActionState | null, f: FormData) {
  return run(async (actor) => cancelJob(await getDb(), actor, str(f, "id")), "Job cancelled");
}

export async function reportStatusAction(_: ActionState | null, f: FormData) {
  const status = str(f, "status") === "rejected" ? "rejected" : "resolved";
  return run(async (actor) => setReportStatus(await getDb(), actor, str(f, "id"), status), `Report marked ${status}`);
}

export async function authorityAction(_: ActionState | null, f: FormData) {
  const input = Object.fromEntries(f.entries());
  // Unchecked checkboxes are simply absent from the form data.
  input.is_active = f.get("is_active") ?? "false";
  input.verified = f.get("verified") ?? "false";
  return run(async (actor) => upsertAuthority(await getDb(), actor, input), `Saved ${str(f, "handle")}`);
}

export async function settingsAction(_: ActionState | null, f: FormData) {
  const dedup_rules = Object.fromEntries(
    ISSUE_TYPES.map((t) => [t, { radiusM: f.get(`radius_${t}`), windowDays: f.get(`window_${t}`) }]),
  );
  const input = { ...Object.fromEntries(f.entries()), dedup_rules };
  return run(async (actor) => updateSettings(await getDb(), actor, input), "Settings saved");
}
