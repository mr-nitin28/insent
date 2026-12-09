/**
 * Dry-Run Rule Sandbox Tester API: evaluates active rules against simulated inbound text without side effects.
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse } from "@/lib/auth";
import { accountsService } from "@/modules/accounts/accounts.service";
import { automationsService } from "@/modules/automations/automations.service";
import { workspaceSettingsService } from "@/modules/settings/workspace-settings.service";
import { chooseRule, type TriggerType } from "@/core/rules";
import { getChannelCapabilities } from "@/core/channel-capabilities";
import { previewTemplate } from "@/core/templates";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  if (!session) return unauthorizedResponse();

  try {
    const body = (await req.json()) as {
      accountId?: string;
      text?: string;
      postId?: string;
      triggerType?: TriggerType;
      username?: string;
    };

    if (!body.accountId || !body.text) {
      return NextResponse.json({ error: "accountId and text are required" }, { status: 400 });
    }

    const account = await accountsService.findById(body.accountId);
    if (!account || account.workspaceId !== session.workspaceId) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    const rules = await automationsService.getActiveRulesForAccount(account.id);
    const triggerType = body.triggerType ?? "comment";
    const postId = body.postId?.trim() || (triggerType === "dm" ? "dm_thread" : "demo_reel_101");

    const match = chooseRule(body.text, postId, rules, {
      triggerType,
      mediaTimestamp: new Date(),
    });

    if (!match) {
      return NextResponse.json({ matched: false, evaluatedRulesCount: rules.length });
    }

    const settings = await workspaceSettingsService.getForWorkspace(session.workspaceId);
    const caps = getChannelCapabilities(account.platform);
    const simulatedLink = `${settings.shortlinkBaseUrl.replace(/\/+$/, "")}/r/preview01`;

    const dmPreview = previewTemplate(
      match.rule.messageTemplate,
      {
        username: body.username || "creator_fan",
        link: simulatedLink,
        post_id: postId,
        account_username: account.username,
      },
      settings.disclosureText,
      caps.maxMessageLength,
    );

    const publicReplyPreview = match.rule.publicReplyTemplate
      ? previewTemplate(match.rule.publicReplyTemplate, {
          username: body.username || "creator_fan",
          link: simulatedLink,
          post_id: postId,
          account_username: account.username,
        })
      : null;

    return NextResponse.json({
      matched: true,
      ruleId: match.rule.id,
      ruleName: match.rule.name,
      matchedKeyword: match.matchedKeyword,
      triggerType: match.rule.triggerType ?? "comment",
      followGateEnabled: Boolean(match.rule.followGateEnabled),
      renderedDm: dmPreview.rendered,
      dmLength: dmPreview.length,
      dmError: dmPreview.error,
      renderedPublicReply: publicReplyPreview?.rendered ?? null,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
