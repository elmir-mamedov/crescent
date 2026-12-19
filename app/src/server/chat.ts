/**
 * The chat drawer's routes (chat.ts runs the turns): which engines can answer,
 * the threads, a message sent to one with the images attached to it, and its
 * turn as it happens.
 */
import { createReadStream } from "node:fs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { assetHeaders } from "../assets.js";
import type { ChatMessage, IncomingDocument, IncomingImage, MessagePart } from "../chat-store.js";
import {
  ATTACHMENTS_TOO_BIG,
  MAX_ATTACHMENT_BYTES,
  MAX_IMAGES,
  MAX_VIEW_BYTES,
  messageView,
  readParts,
  type Chat,
  type ChatMessageView,
  type RunEvent,
  type SendInput,
} from "../chat.js";
import { flatten } from "../content.js";
import { imageType } from "../gallery.js";
import { createRenderer } from "../markdown.js";
import { galleryHref } from "../views.js";
import type { ServerContext } from "./context.js";
import { pagePath } from "./http.js";

function chatThreadId(req: FastifyRequest): string {
  return (req.params as { id: string }).id;
}

/** Where an image attached to a message of thread `id` is served. */
function imagePath(id: string, name: string): string {
  return `/_chat/threads/${id}/images/${encodeURIComponent(name)}`;
}

/** Where a PDF attached to a message of thread `id` is served. */
function documentPath(id: string, name: string): string {
  return `/_chat/threads/${id}/documents/${encodeURIComponent(name)}`;
}

/**
 * The most a message may weigh as it arrives: its attachments at their
 * heaviest (MAX_ATTACHMENT_BYTES, which chat.send checks), the model's copy
 * of each image, which the drawer sends only when chat.send would keep it,
 * and a megabyte for the words and passages, more than chat.send takes. So
 * whatever the drawer let be attached arrives, to be weighed by chat.send
 * (feedback #124).
 */
const MESSAGE_BODY_LIMIT = MAX_ATTACHMENT_BYTES + MAX_IMAGES * MAX_VIEW_BYTES + 1024 * 1024;

type MessageFields = Omit<SendInput, "images" | "documents" | "parts"> & {
  images: IncomingImage[];
  documents: IncomingDocument[];
  parts: MessagePart[];
};

/**
 * A message as the drawer sends it: a multipart form, its images as `image`
 * files and the model's copy of the n-th as `view-<n>`, its PDFs as
 * `document` files, and, when it quotes passages from pages, its words and
 * the passages in order as `parts`, in JSON; or, from a page loaded before
 * images could be attached, JSON. Null when the form cannot be read.
 */
async function readMessage(req: FastifyRequest): Promise<MessageFields | null> {
  const type = req.headers["content-type"] ?? "";
  if (!type.startsWith("multipart/form-data")) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parts = readParts(body.parts);
    if (!parts) return null;
    return { ...messageFields((key) => body[key]), forcePages: body.forcePages === true, images: [], documents: [], parts };
  }
  let form: FormData;
  try {
    // The parser hands over a Buffer, whose memory is a plain ArrayBuffer.
    form = await new Response(req.body as Uint8Array<ArrayBuffer>, { headers: { "content-type": type } }).formData();
  } catch {
    return null;
  }
  const files = form
    .getAll("image")
    .filter((entry): entry is File => typeof entry !== "string" && (entry.name !== "" || entry.size > 0));
  const images = await Promise.all(
    files.map(async (file, n): Promise<IncomingImage> => {
      const view = form.get(`view-${n}`);
      return {
        name: file.name,
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
        ...(view && typeof view !== "string" && { view: new Uint8Array(await view.arrayBuffer()) }),
      };
    })
  );
  const documents = await Promise.all(
    form
      .getAll("document")
      .filter((entry): entry is File => typeof entry !== "string" && (entry.name !== "" || entry.size > 0))
      .map(async (file): Promise<IncomingDocument> => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))
  );
  const parts = readParts(form.get("parts") ?? undefined);
  if (!parts) return null;
  return {
    ...messageFields((key) => form.get(key) ?? undefined),
    forcePages: form.get("forcePages") === "true",
    images,
    documents,
    parts,
  };
}

/** A message's fields other than the toggle, the attachments and the parts, each only when it is a string. */
function messageFields(field: (key: string) => unknown): Omit<SendInput, "forcePages" | "images" | "documents" | "parts"> {
  const text = (key: string) => {
    const value = field(key);
    return typeof value === "string" && value ? value : undefined;
  };
  const engine = text("engine");
  return {
    text: text("text") ?? "",
    slug: text("slug"),
    engine: engine === "claude" || engine === "codex" ? engine : undefined,
    model: text("model"),
    effort: text("effort"),
  };
}

export async function registerChatRoutes(app: FastifyInstance, ctx: ServerContext, chat: Chat): Promise<void> {
  const { content } = ctx;

  /**
   * A thread's messages as the drawer shows them, rendered against the KB as
   * it is now. Like a page, a reply shows only crescent's own images, and an
   * image from anywhere else as a link to it (createRenderer), so a reply
   * can't send anything anywhere by being shown.
   */
  async function chatViews(id: string, messages: ChatMessage[]): Promise<ChatMessageView[]> {
    const [titles, ids, archived, pages] = await Promise.all([
      content.titleIndex(),
      content.idIndex(),
      content.archivedIndex(),
      content.tree("all").then(flatten),
    ]);
    const md = createRenderer((s) => titles.get(s), "", (id) => ids.get(id), (s) => archived.has(s));
    return messages.map((message) =>
      messageView(message, {
        render: (text) => md.render(text),
        pages,
        href: pagePath,
        gallery: galleryHref,
        image: (name) => imagePath(id, name),
        document: (name) => documentPath(id, name),
      })
    );
  }

  app.get("/_chat/status", async (req, reply) => {
    const fresh = (req.query as { fresh?: string }).fresh === "1";
    return reply.header("cache-control", "no-store").send({ engines: await chat.status(fresh) });
  });

  app.get("/_chat/threads", async (_req, reply) => {
    return reply.header("cache-control", "no-store").send({ threads: await chat.list() });
  });

  app.get("/_chat/threads/:id", async (req, reply) => {
    const id = chatThreadId(req);
    const thread = await chat.thread(id);
    if (!thread) return reply.code(404).send({ error: "No such chat." });
    return reply.header("cache-control", "no-store").send({
      id: thread.id,
      title: thread.title,
      engine: thread.engine,
      running: chat.running(id),
      messages: await chatViews(id, thread.messages),
    });
  });

  // A message with images is a multipart form, read with the platform's own
  // Response.formData(); as for the gallery's upload, the parser and the
  // larger body limit are scoped to this route. Only attachments make a body
  // that large, so a body over it gets chat.send's refusal of them.
  await app.register(async (scope) => {
    scope.addContentTypeParser("multipart/form-data", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    scope.setErrorHandler(async (err, _req, reply) => {
      if (err.code !== "FST_ERR_CTP_BODY_TOO_LARGE") throw err;
      return reply.code(413).send({ error: ATTACHMENTS_TOO_BIG });
    });

    scope.post("/_chat/threads/:id/messages", { bodyLimit: MESSAGE_BODY_LIMIT }, async (req, reply) => {
      const message = await readMessage(req);
      if (!message) return reply.code(400).send({ error: "Could not read the message. Try again." });
      const sent = await chat.send(chatThreadId(req), message);
      if (!sent.ok) return reply.code(sent.status).send({ error: sent.error, engine: sent.engine });
      return reply.code(202).send({ ok: true, title: sent.thread.title });
    });
  });

  /**
   * An image attached to a message, for the drawer to show. Sent with an
   * asset's headers (assets.ts): it came from the person's disk, and an SVG
   * opened on its own must not run as crescent.
   */
  app.get("/_chat/threads/:id/images/:name", async (req, reply) => {
    const { id, name } = req.params as { id: string; name: string };
    const file = await chat.imageFile(id, name);
    if (!file) return reply.code(404).send({ error: "No such image." });
    return reply
      .headers(assetHeaders(name))
      .header("cache-control", "private, max-age=3600")
      .type(imageType(name) ?? "application/octet-stream")
      .send(createReadStream(file));
  });

  /**
   * A PDF attached to a message, for the drawer to open. Sent with an asset's
   * headers, as a PDF in a space is: the browser's PDF viewer shows it, and
   * its scripts run there, never as crescent.
   */
  app.get("/_chat/threads/:id/documents/:name", async (req, reply) => {
    const { id, name } = req.params as { id: string; name: string };
    const file = await chat.documentFile(id, name);
    if (!file) return reply.code(404).send({ error: "No such PDF." });
    return reply
      .headers(assetHeaders(name))
      .header("cache-control", "private, max-age=3600")
      .type("application/pdf")
      .send(createReadStream(file));
  });

  // A turn as it happens: what it has said so far, then a `live` event, then
  // the rest as it comes, ending with a `done` event. The drawer draws a thread
  // it is loading out of sight until `live`, so the turn so far shows in one
  // step rather than piece by piece. With nothing running it is `done` at once,
  // so a page that reconnects after the turn ended (or after a restart) knows
  // to reload.
  app.get("/_chat/threads/:id/events", async (req, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    reply.raw.write("retry: 2000\n\n");
    // Finished messages are rendered before they go out; the chain keeps the
    // events in the order they happened.
    let queue: Promise<void> = Promise.resolve();
    const send = (event: RunEvent | { type: "live" }) => {
      queue = queue.then(async () => {
        let out: unknown = event;
        if (event.type === "user" || event.type === "message") {
          out = { type: event.type, message: (await chatViews(chatThreadId(req), [event.message]))[0] };
        }
        if (reply.raw.writableEnded) return;
        reply.raw.write(`data: ${JSON.stringify(out)}\n\n`);
        if (event.type === "done") reply.raw.end();
      });
    };
    // subscribe() hands over what was said so far before it returns, so
    // `live` follows all of it in the chain, and comes before anything later.
    const unsubscribe = chat.subscribe(chatThreadId(req), send);
    if (!unsubscribe) return send({ type: "done" });
    send({ type: "live" });
    reply.raw.on("close", unsubscribe);
  });

  app.post("/_chat/threads/:id/stop", async (req, reply) => {
    return reply.send({ ok: chat.stop(chatThreadId(req)) });
  });

  // Every chat but those still answering, from Delete all in Earlier chats.
  app.post("/_chat/threads/delete-all", async (_req, reply) => {
    return reply.send({ ok: true, deleted: await chat.removeAll() });
  });

  app.post("/_chat/threads/:id/delete", async (req, reply) => {
    const id = chatThreadId(req);
    if (chat.running(id)) return reply.code(409).send({ error: "This chat is still answering." });
    return reply.send({ ok: await chat.remove(id) });
  });
}
