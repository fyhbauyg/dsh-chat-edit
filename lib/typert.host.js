/* Hand-written Typert host face for dsh-chat-edit.
 * Keep parameter names and order in sync with lib/client.js and the public
 * methods of ChatEditService in lib/index.js. */
import { z } from "zod";
import { strictCodec } from "./compat.host.js";

const resolveResultSchema = z.union([
  z.object({ ok: z.literal(true), mode: z.literal("fork"), childId: z.string().min(1), oldSessionId: z.string().min(1) }),
  z.object({ ok: z.literal(true), mode: z.literal("fresh"), childId: z.string().min(1), oldSessionId: z.string().min(1) }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

const attachmentPartSchema = z
  .object({
    type: z.string().optional(),
    mediaType: z.string().optional(),
    data: z.string().optional(),
    name: z.string().optional(),
    attachment: z.object({ attachmentId: z.string() }).passthrough().optional(),
  })
  .passthrough();

const detachResultSchema = z.union([
  z.object({ ok: z.literal(true), deleted: z.boolean().optional(), warning: z.string().optional() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

const contentBlock = z.object({ type: z.string().min(1) }).passthrough();

const editResultSchema = z.union([
  z.object({
    ok: z.literal(true),
    kind: z.union([z.literal("user"), z.literal("assistant")]),
    seq: z.number(),
    replaced: z.boolean(),
    content: z.array(contentBlock).min(1),
    mode: z.union([
      z.literal("live-plugin-record"),
      z.literal("live"),
      z.literal("live-marked"),
      z.literal("stored"),
    ]),
    modelVisible: z.boolean().nullable(),
    reasoningCleared: z.boolean(),
  }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export const TYPERT = {
  package: "dsh-chat-edit",
  face: "host",
  schemas: [],
  invocations: [
    {
      id: "dsh-chat-edit#chatEdit/resolve",
      service: "chatEdit",
      namespace: "chatEdit",
      method: "resolve",
      invocation: { kind: "direct" },
      parameters: [
        {
          name: "sessionId",
          wire: "sessionId",
          source: "json",
          codec: strictCodec("string", () => z.string().min(1)),
        },
        {
          name: "seq",
          wire: "seq",
          source: "json",
          codec: strictCodec("number", () => z.number().int().nonnegative()),
        },
        {
          name: "text",
          wire: "text",
          source: "json",
          codec: strictCodec("string", () => z.string()),
        },
        {
          name: "attachments",
          wire: "attachments",
          source: "json",
          acceptsUndefined: true,
          codec: strictCodec("dsh-chat-edit#attachmentPart[]", () => z.array(attachmentPartSchema)),
        },
      ],
      result: strictCodec("dsh-chat-edit#chatEdit/resolve:result", () => resolveResultSchema),
      sourceLocation: { file: "lib/index.js", line: 1, column: 1 },
    },
    {
      id: "dsh-chat-edit#chatEdit/detach",
      service: "chatEdit",
      namespace: "chatEdit",
      method: "detach",
      invocation: { kind: "direct" },
      parameters: [
        {
          name: "sessionId",
          wire: "sessionId",
          source: "json",
          codec: strictCodec("string", () => z.string().min(1)),
        },
      ],
      result: strictCodec("dsh-chat-edit#chatEdit/detach:result", () => detachResultSchema),
      sourceLocation: { file: "lib/index.js", line: 1, column: 1 },
    },
    {
      id: "dsh-chat-edit#chatEdit/edit",
      service: "chatEdit",
      namespace: "chatEdit",
      method: "edit",
      invocation: { kind: "direct" },
      parameters: [
        {
          name: "sessionId",
          wire: "sessionId",
          source: "json",
          codec: strictCodec("string", () => z.string().min(1)),
        },
        {
          name: "seq",
          wire: "seq",
          source: "json",
          codec: strictCodec("number", () => z.number().int().nonnegative()),
        },
        {
          name: "text",
          wire: "text",
          source: "json",
          codec: strictCodec("string", () => z.string()),
        },
        {
          name: "clearReasoning",
          wire: "clearReasoning",
          source: "json",
          acceptsUndefined: true,
          codec: strictCodec("boolean", () => z.boolean()),
        },
      ],
      result: strictCodec("dsh-chat-edit#chatEdit/edit:result", () => editResultSchema),
      sourceLocation: { file: "lib/index.js", line: 1, column: 1 },
    },
  ],
  model: { services: [], events: [], objects: [] },
};
