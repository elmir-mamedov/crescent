import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXAMPLE_SPACE } from "./example-space.js";
import { applyOnboardingChange, makeOnboarding, ONBOARDING_PARTS, type OnboardingState } from "./onboarding.js";
import { makeTempKb } from "./test-helpers.js";

const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const FRESH: OnboardingState = { active: true, done: [], dismissed: false, resume: null };

test("onboarding begins only when asked, and keeps its progress across restarts", async () => {
  const kb = await makeTempKb();
  try {
    const onboarding = makeOnboarding(kb.dir);
    // Someone updating, whose knowledge base got no example space, has none.
    assert.deepEqual(await onboarding.read(), { active: false, done: [], dismissed: false, resume: null });

    await onboarding.begin();
    assert.deepEqual(await onboarding.read(), FRESH);
    await onboarding.update({ op: "done", part: "finding-your-way" });
    await onboarding.update({ op: "stop", part: "claude", step: 1 });
    // Begun again, as a later start would: what was done stays done.
    await onboarding.begin();

    const restarted = makeOnboarding(kb.dir);
    assert.deepEqual(await restarted.read(), {
      active: true,
      done: ["finding-your-way"],
      dismissed: false,
      resume: { part: "claude", step: 1 },
    });
    const stored = JSON.parse(await fs.readFile(path.join(kb.dir, ".kb25", "onboarding.json"), "utf8"));
    assert.equal(stored.active, true);
  } finally {
    await kb.cleanup();
  }
});

test("an unreadable onboarding file reads as none begun", async () => {
  const kb = await makeTempKb();
  try {
    await fs.mkdir(path.join(kb.dir, ".kb25"));
    const file = path.join(kb.dir, ".kb25", "onboarding.json");
    await fs.writeFile(file, "{ not json");
    assert.equal((await makeOnboarding(kb.dir).read()).active, false);
    await fs.writeFile(
      file,
      JSON.stringify({ active: true, done: ["claude", "no-such-part", "finding-your-way"], resume: { part: "claude", step: 2 } })
    );
    // Unknown parts are dropped, the order is the parts', and a part done needs no place to resume.
    assert.deepEqual(await makeOnboarding(kb.dir).read(), {
      active: true,
      done: ["finding-your-way", "claude"],
      dismissed: false,
      resume: null,
    });
  } finally {
    await kb.cleanup();
  }
});

test("a part finished is done, a part left is resumed, and leaving one brings the checklist back", () => {
  let state = applyOnboardingChange(FRESH, { op: "stop", part: "working-on-a-page", step: 2 });
  assert.deepEqual(state.resume, { part: "working-on-a-page", step: 2 });

  state = applyOnboardingChange(state, { op: "done", part: "extras" });
  state = applyOnboardingChange(state, { op: "done", part: "working-on-a-page" });
  assert.deepEqual(state.done, ["working-on-a-page", "extras"]);
  assert.equal(state.resume, null);

  // A part done once, taken again and left: still done, nothing to resume.
  assert.equal(applyOnboardingChange(state, { op: "stop", part: "extras", step: 1 }).resume, null);

  state = applyOnboardingChange(state, { op: "dismiss" });
  assert.equal(state.dismissed, true);
  // Skipping means later, not never: a part left unfinished brings it back.
  state = applyOnboardingChange(state, { op: "stop", part: "claude", step: 0 });
  assert.equal(state.dismissed, false);
});

test("the first visit after the example space was added starts onboarding on it, once", async () => {
  const { default: Fastify } = await import("fastify");
  const { registerOnboardingRoutes } = await import("./server/onboarding.js");
  const kb = await makeTempKb();
  try {
    for (const startFirstPart of [true, false]) {
      const app = Fastify();
      registerOnboardingRoutes(app, { onboarding: makeOnboarding(kb.dir), startFirstPart });
      app.get("/", async () => "spaces");
      try {
        const first = await app.inject({ method: "GET", url: "/" });
        if (startFirstPart) {
          assert.equal(first.statusCode, 302);
          assert.equal(first.headers.location, `/${EXAMPLE_SPACE}?onboarding=start`);
        } else {
          assert.equal(first.body, "spaces");
        }
        assert.equal((await app.inject({ method: "GET", url: "/" })).body, "spaces");
      } finally {
        await app.close();
      }
    }
  } finally {
    await kb.cleanup();
  }
});

test("the onboarding routes read and record progress, and refuse what they don't know", async () => {
  const { default: Fastify } = await import("fastify");
  const { registerFormParser } = await import("./server/http.js");
  const { registerOnboardingRoutes } = await import("./server/onboarding.js");
  const kb = await makeTempKb();
  const onboarding = makeOnboarding(kb.dir);
  await onboarding.begin();
  const app = Fastify();
  registerFormParser(app);
  registerOnboardingRoutes(app, { onboarding });
  const post = (payload: string) =>
    app.inject({
      method: "POST",
      url: "/_onboarding",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload,
    });
  try {
    assert.deepEqual((await app.inject({ method: "GET", url: "/_onboarding" })).json(), FRESH);

    const stopped = await post("op=stop&part=claude&step=1");
    assert.equal(stopped.statusCode, 200);
    assert.deepEqual(stopped.json().resume, { part: "claude", step: 1 });
    assert.deepEqual((await post("op=done&part=finding-your-way")).json().done, ["finding-your-way"]);
    assert.equal((await post("op=dismiss")).json().dismissed, true);

    for (const bad of ["op=done&part=everything", "op=stop&part=claude&step=-1", "op=stop&part=claude", "op=reset", ""]) {
      assert.equal((await post(bad)).statusCode, 400, bad);
    }
    assert.deepEqual(await onboarding.read(), {
      active: true,
      done: ["finding-your-way"],
      dismissed: true,
      resume: { part: "claude", step: 1 },
    });
  } finally {
    await app.close();
    await kb.cleanup();
  }
});

/** The steps the script lists, as `{ part, target }` pairs read from its source. */
function stepsOf(script: string): { part: string; selectors: string[] }[] {
  return [...script.matchAll(/\{ part: "([^"]+)"(?:, target: (\[[^\]]+\]|"[^"]+"))?/g)].map(([, part, list]) => ({
    part,
    selectors: list ? [...list.matchAll(/"([^"]+)"/g)].map(([, selector]) => selector) : [],
  }));
}

test("onboarding comes in short parts, and every stop points at something crescent draws", async () => {
  const { ONBOARDING_BUTTON, ONBOARDING_HELP_BUTTON, ONBOARDING_SCRIPT } = await import("./views/onboarding.js");
  assert.doesNotThrow(() => new Function(ONBOARDING_SCRIPT));
  assert.match(ONBOARDING_BUTTON, /data-onboarding-open[^>]* hidden>Onboarding checklist/);
  assert.match(ONBOARDING_HELP_BUTTON, /data-onboarding-checklist/);
  // Nothing calls it a tour any more.
  assert.doesNotMatch(ONBOARDING_SCRIPT + ONBOARDING_BUTTON + ONBOARDING_HELP_BUTTON, /\btour/i);

  const steps = stepsOf(ONBOARDING_SCRIPT);
  assert.ok(steps.length >= 10, `found only ${steps.length} steps`);
  for (const part of ONBOARDING_PARTS) {
    const count = steps.filter((step) => step.part === part).length;
    assert.ok(count >= 1 && count <= 4, `the part ${part} has ${count} steps, not 1 to 4`);
  }
  for (const step of steps) assert.ok((ONBOARDING_PARTS as readonly string[]).includes(step.part), step.part);
  // Steps run in the parts' order, so a part's steps sit together.
  const order = steps.map((step) => ONBOARDING_PARTS.indexOf(step.part as (typeof ONBOARDING_PARTS)[number]));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));

  const viewsDir = path.join(APP_DIR, "src", "views");
  const markup = (
    await Promise.all(
      (await fs.readdir(viewsDir))
        .filter((name) => name.endsWith(".ts") && name !== "onboarding.ts" && name !== "styles.ts")
        .map((name) => fs.readFile(path.join(viewsDir, name), "utf8"))
    )
  ).join("\n");
  assert.match(markup, /\$\{ONBOARDING_BUTTON\}/, "the corner no longer shows the checklist button");
  assert.match(markup, /\$\{ONBOARDING_HELP_BUTTON\}/, "Help no longer opens the checklist");
  assert.match(markup, /<script>\$\{ONBOARDING_SCRIPT\}<\/script>/, "no page runs onboarding");

  for (const selector of steps.flatMap((step) => step.selectors)) {
    // Each class or data attribute a stop selects by must still be in the markup.
    for (const [, kind, name] of selector.matchAll(/([.[])([a-z][a-z-]*)/g)) {
      const needle = kind === "." ? new RegExp(`class="[^"]*\\b${name}\\b`) : new RegExp(`\\b${name}\\b`);
      assert.match(markup, needle, `the onboarding stop "${selector}" looks for ${kind}${name}, which no view draws`);
    }
  }
});
