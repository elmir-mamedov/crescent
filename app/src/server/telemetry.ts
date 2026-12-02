/**
 * Anonymous usage statistics (telemetry.ts). GET answers the person's choice
 * and the report as it would go now, for the card and for the dialog that
 * shows exactly what's sent; POST records the choice, from the card or Help.
 */
import type { FastifyInstance } from "fastify";
import type { Telemetry } from "../telemetry.js";
import { formString } from "./http.js";

export function registerTelemetryRoutes(app: FastifyInstance, telemetry: Telemetry): void {
  app.get("/_telemetry", async (_req, reply) => reply.header("cache-control", "no-store").send(telemetry.status()));
  app.post("/_telemetry", async (req, reply) => {
    const choice = formString(req.body, "choice");
    if (choice !== "yes" && choice !== "no") return reply.code(400).send({ error: "choice is yes or no." });
    return reply.send(telemetry.choose(choice));
  });
}
