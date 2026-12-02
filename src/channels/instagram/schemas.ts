/**
 * Zod validation schemas for incoming Instagram webhook payloads (comments, live comments, stories, and DMs).
 */

import { z } from "zod";

const changeItemSchema = z.object({
  field: z.string(),
  value: z.object({
    id: z.string(),
    text: z.string().optional().default(""),
    from: z
      .object({
        id: z.string(),
        username: z.string().optional().default(""),
      })
      .optional(),
    media: z
      .object({
        id: z.string(),
      })
      .optional(),
    parent_id: z.string().optional(),
    created_time: z.number().optional(),
  }),
});

const messagingItemSchema = z.object({
  sender: z.object({
    id: z.string(),
    username: z.string().optional(),
  }),
  recipient: z.object({
    id: z.string(),
  }),
  timestamp: z.number().optional(),
  message: z
    .object({
      mid: z.string(),
      text: z.string().optional().default(""),
      is_echo: z.boolean().optional(),
      quick_reply: z
        .object({
          payload: z.string(),
        })
        .optional(),
      reply_to: z
        .object({
          mid: z.string().optional(),
          story: z
            .object({
              id: z.string(),
              url: z.string().optional(),
            })
            .optional(),
        })
        .optional(),
    })
    .optional(),
  postback: z
    .object({
      mid: z.string().optional(),
      title: z.string().optional(),
      payload: z.string().optional(),
    })
    .optional(),
});

export const instagramWebhookSchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      id: z.string(),
      time: z.number().optional(),
      changes: z.array(changeItemSchema).optional().default([]),
      messaging: z.array(messagingItemSchema).optional().default([]),
    }),
  ),
});

export type InstagramWebhookPayload = z.infer<typeof instagramWebhookSchema>;
