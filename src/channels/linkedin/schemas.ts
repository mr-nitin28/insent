/**
 * Zod schemas for LinkedIn webhook notifications and OAuth responses.
 */

import { z } from "zod";

const linkedInCommentSchema = z
  .object({
    entity: z.string().optional(),
    id: z.string().optional(),
    actor: z.string().optional(),
    owner: z.string().optional(),
    object: z.string().optional(),
    parentComment: z.string().optional(),
    message: z
      .object({
        text: z.string().optional(),
      })
      .passthrough()
      .optional(),
    created: z
      .object({
        time: z.number().optional(),
        actor: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const linkedInNotificationSchema = z
  .object({
    notificationId: z.union([z.number(), z.string()]),
    organizationalEntity: z.string().min(1),
    action: z.string().min(1),
    sourcePost: z.string().optional(),
    generatedActivity: z.string().optional(),
    decoratedGeneratedActivity: z
      .object({
        comment: linkedInCommentSchema.optional(),
      })
      .passthrough()
      .optional(),
    lastModifiedAt: z.number().optional(),
    subscriber: z.string().optional(),
  })
  .passthrough();

export const linkedInWebhookSchema = z
  .object({
    type: z.string().min(1),
    notifications: z.array(linkedInNotificationSchema).optional().default([]),
  })
  .passthrough();

export type LinkedInWebhookInput = z.infer<typeof linkedInWebhookSchema>;
