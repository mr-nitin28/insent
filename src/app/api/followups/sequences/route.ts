/**
 * Follow-Up Sequences API: List and create multi-step follow-up sequences.
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { accountsService } from "@/modules/accounts/accounts.service";
import { followupsService } from "@/modules/followups/followups.service";

export const runtime = "nodejs";

const createSequenceSchema = z.object({
  accountId: z.string().min(1),
  name: z.string().min(1).max(120),
  stopOnLinkClick: z.boolean().optional(),
  stopOnReply: z.boolean().optional(),
  stopOnConversion: z.boolean().optional(),
  steps: z
    .array(
      z.object({
        stepOrder: z.number().int().min(1),
        actionMode: z.enum([
          "comment_reply",
          "hitl_dm_copilot",
          "outbound_webhook",
          "partner_dm_api",
        ]),
        delayMinutes: z.number().int().min(0).max(43200),
        conditionType: z.enum(["always", "if_no_click", "if_clicked", "if_no_reply"]),
        messageTemplate: z.string().min(1).max(1250),
        destinationRef: z.string().nullable().optional(),
      }),
    )
    .min(1)
    .max(6),
});

export async function GET(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const sequences = await followupsService.listSequences(session.workspaceId);
    return NextResponse.json({ sequences });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const body = createSequenceSchema.parse(await req.json());
    const account = await accountsService.findById(body.accountId);
    if (!account || account.workspaceId !== session.workspaceId) {
      return NextResponse.json({ error: "Account not found in workspace" }, { status: 404 });
    }

    const sequence = await followupsService.createSequence({
      workspaceId: session.workspaceId,
      accountId: account.id,
      name: body.name,
      stopOnLinkClick: body.stopOnLinkClick,
      stopOnReply: body.stopOnReply,
      stopOnConversion: body.stopOnConversion,
      steps: body.steps,
    });

    return NextResponse.json({ success: true, sequence }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
