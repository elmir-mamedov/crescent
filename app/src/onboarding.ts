/**
 * How far a person has got with onboarding (views/onboarding.ts): which of its
 * parts they have finished, where they stopped in one they left half-way, and
 * whether they put the checklist away on purpose.
 *
 * Onboarding comes in a few short parts rather than one long walk, because a
 * card that says "Step 1 of 13" is the first thing a new person closes. The
 * first launch runs only the first part; the rest wait on the Onboarding
 * checklist in the page's corner, which shows while any part is left, so
 * skipping a part means "later", not "never".
 *
 * It begins only for a knowledge base crescent has just given the example
 * space (example-space.ts), which is to say for a new person: everyone
 * updating already knows their way around, and gets no checklist, though Help
 * still opens it for anyone. The checklist goes away once every part is done,
 * or when the person dismisses it; a part left unfinished after that brings it
 * back.
 *
 * It is one JSON file, `<KB_DIR>/.kb25/onboarding.json`, beside the spaces
 * like `seen.json`, so it survives closing the window and restarting crescent,
 * and no space's repo commits it. It also covers a first visit the server
 * missed (a restart before the first page): an unfinished onboarding still
 * shows the checklist.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

/** The parts, in the order they run: the keys the script's steps carry. */
export const ONBOARDING_PARTS = ["finding-your-way", "working-on-a-page", "claude", "extras"] as const;

export type OnboardingPart = (typeof ONBOARDING_PARTS)[number];

export interface OnboardingState {
  /** This knowledge base has an onboarding to finish: crescent began one when it added the example space. */
  active: boolean;
  /** The parts finished, in the order of ONBOARDING_PARTS. */
  done: OnboardingPart[];
  /** The person put the checklist away on purpose. */
  dismissed: boolean;
  /** The part left half-way, and the step it stopped on, to pick up from. */
  resume: { part: OnboardingPart; step: number } | null;
}

/** What a request changes: one of these at a time. */
export type OnboardingChange =
  | { op: "done"; part: OnboardingPart }
  | { op: "stop"; part: OnboardingPart; step: number }
  | { op: "dismiss" };

export interface Onboarding {
  read(): Promise<OnboardingState>;
  /** Begin an onboarding for a new person; one already begun is left as it is. */
  begin(): Promise<void>;
  update(change: OnboardingChange): Promise<OnboardingState>;
}

export function isOnboardingPart(value: unknown): value is OnboardingPart {
  return typeof value === "string" && (ONBOARDING_PARTS as readonly string[]).includes(value);
}

const EMPTY: OnboardingState = { active: false, done: [], dismissed: false, resume: null };

/** The state as stored, with anything it does not know or that is malformed left out. */
function parse(data: unknown): OnboardingState {
  if (!data || typeof data !== "object") return { ...EMPTY };
  const raw = data as Record<string, unknown>;
  const done = Array.isArray(raw.done) ? raw.done.filter(isOnboardingPart) : [];
  const resumeRaw = raw.resume as Record<string, unknown> | null | undefined;
  const resume =
    resumeRaw && isOnboardingPart(resumeRaw.part) && Number.isInteger(resumeRaw.step) && (resumeRaw.step as number) >= 0
      ? { part: resumeRaw.part, step: resumeRaw.step as number }
      : null;
  return {
    active: raw.active === true,
    done: ONBOARDING_PARTS.filter((part) => done.includes(part)),
    dismissed: raw.dismissed === true,
    resume: resume && !done.includes(resume.part) ? resume : null,
  };
}

/** The state after a change. */
export function applyOnboardingChange(state: OnboardingState, change: OnboardingChange): OnboardingState {
  const next: OnboardingState = { ...state, done: [...state.done] };
  if (change.op === "done") {
    if (!next.done.includes(change.part)) next.done = ONBOARDING_PARTS.filter((p) => p === change.part || next.done.includes(p));
    if (next.resume?.part === change.part) next.resume = null;
  } else if (change.op === "stop") {
    // A part done once and taken again needs no place to come back to.
    if (!next.done.includes(change.part)) {
      next.resume = { part: change.part, step: change.step };
      // Something is left to do, so the checklist comes back for it.
      next.dismissed = false;
    }
  } else {
    next.dismissed = true;
  }
  return next;
}

export function makeOnboarding(kbDir: string): Onboarding {
  const file = path.join(kbDir, ".kb25", "onboarding.json");
  // Writes from this process run one at a time, so none is lost to another's
  // read; the re-read before each write covers other processes.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  };

  async function readFile(): Promise<OnboardingState | null> {
    try {
      return parse(JSON.parse(await fs.readFile(file, "utf8")));
    } catch {
      return null;
    }
  }

  async function write(state: OnboardingState): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Write aside, then swap it in, so a reader never catches it half-written.
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state, null, 2) + "\n");
    await fs.rename(tmp, file);
  }

  return {
    async read() {
      return (await readFile()) ?? { ...EMPTY };
    },
    begin() {
      return serial(async () => {
        if (await readFile()) return;
        await write({ ...EMPTY, active: true });
      });
    },
    update(change) {
      return serial(async () => {
        const next = applyOnboardingChange((await readFile()) ?? { ...EMPTY }, change);
        await write(next);
        return next;
      });
    },
  };
}
