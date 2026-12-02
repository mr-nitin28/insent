/**
 * Inbound Conversion Attribution Endpoint.
 * Allows external checkouts, Stripe, Shopify, or booking hooks to record conversions against tracked links.
 */

import { NextResponse } from "next/server";
import { resolveWorkspaceSession, unauthorizedResponse, verifyCronSecret } from "@/lib/auth";
import { linksService } from "@/modules/links/links.service";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await resolveWorkspaceSession(req);
  const hasSecret = verifyCronSecret(req);
  if (!session && !hasSecret) {
    return unauthorizedResponse();
  }

  try {
    const body = (await req.json()) as {
      slug?: string;
      trackedLinkId?: string;
      eventName?: string;
      value?: number;
      currency?: string;
      metadata?: Record<string, unknown>;
    };

    if (!body.eventName || (!body.slug && !body.trackedLinkId)) {
      return NextResponse.json(
        { error: "eventName and either slug or trackedLinkId are required" },
        { status: 400 },
      );
    }

    const result = await linksService.recordConversion({
      workspaceId: session?.workspaceId,
      slug: body.slug,
      trackedLinkId: body.trackedLinkId,
      eventName: body.eventName,
      value: body.value,
      currency: body.currency,
      metadata: body.metadata,
    });

    return NextResponse.json({ success: true, conversionId: result.id }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
