/**
 * Onboarding (onboarding.ts, views/onboarding.ts): the first visit that starts
 * it, and the progress its script reads and records. Fetch-driven, and answers
 * in JSON, since the person stays on the page they are being shown around.
 */
import type { FastifyInstance } from "fastify";
import { EXAMPLE_SPACE } from "../example-space.js";
import { isOnboardingPart, type Onboarding, type OnboardingChange } from "../onboarding.js";
import { formString } from "./http.js";

export function registerOnboardingRoutes(
  app: FastifyInstance,
  opts: { onboarding: Onboarding; startFirstPart?: boolean }
): void {
  const { onboarding } = opts;

  // Just after crescent added the example space (offerExampleSpace), the first
  // visit to the spaces page goes to that space instead, with the first part
  // of onboarding starting on it: a new person lands on real pages, shown
  // around. Once only, and only while this server runs; a visit it misses
  // still finds the checklist, as the onboarding it began is unfinished.
  let firstPartPending = opts.startFirstPart === true;
  app.addHook("onRequest", async (req, reply) => {
    if (!firstPartPending || req.method !== "GET" || req.url !== "/") return;
    firstPartPending = false;
    return reply.redirect(`/${EXAMPLE_SPACE}?onboarding=start`);
  });

  app.get("/_onboarding", async (_req, reply) => reply.send(await onboarding.read()));

  /**
   * `op=done&part=…` finishes a part, `op=stop&part=…&step=…` leaves one
   * half-way to pick up later, and `op=dismiss` puts the checklist away.
   */
  app.post("/_onboarding", async (req, reply) => {
    const op = formString(req.body, "op");
    const part = formString(req.body, "part");
    let change: OnboardingChange;
    if (op === "dismiss") {
      change = { op };
    } else if (op === "done" && isOnboardingPart(part)) {
      change = { op, part };
    } else if (op === "stop" && isOnboardingPart(part)) {
      const step = formString(req.body, "step") ?? "";
      if (!/^\d{1,3}$/.test(step)) return reply.code(400).send({ ok: false, error: "No such step." });
      change = { op, part, step: Number(step) };
    } else {
      return reply.code(400).send({ ok: false, error: "No such change to onboarding." });
    }
    return reply.send(await onboarding.update(change));
  });
}
