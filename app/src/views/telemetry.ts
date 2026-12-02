/**
 * Anonymous usage statistics (telemetry.ts): the card that asks once, the
 * dialog that shows exactly what's sent, and the Help section where the
 * answer can be changed. crescent works the same whatever the answer.
 */

/**
 * The card, in the bottom-right corner where the update and change cards are.
 * It waits for those, so that one card shows at a time.
 */
export const TELEMETRY_CARD = `<div class="update-card" data-telemetry role="region" aria-label="Usage statistics" hidden></div>`;

/** Shows the report as it would go now, field by field and then exactly as sent. */
export const TELEMETRY_DIALOG = `<dialog class="help-dialog" data-telemetry-dialog tabindex="-1">
  <form method="dialog" class="help-head">
    <h2>What crescent sends</h2>
    <button class="help-close" aria-label="Close" value="close">&times;</button>
  </form>
  <section class="help-section">
    <p>With usage statistics on, crescent sends this report to its developer once a day while it's open:</p>
    <dl class="telemetry-fields" data-telemetry-fields></dl>
  </section>
  <section class="help-section">
    <h3>Exactly as sent</h3>
    <pre class="telemetry-report" data-telemetry-report></pre>
  </section>
  <section class="help-section">
    <p>There's no ID, and nothing from your pages is ever sent: not what they say, not their names, not your files or searches. The server adds each report to daily totals and keeps only those. Your computer's address reaches it, as with any connection, but isn't stored. When a new version counts something more, it's listed here. crescent's <a href="https://github.com/elmir-mamedov/crescent/blob/main/app/src/telemetry.ts" target="_blank" rel="noopener">code is public</a>, so you can check this.</p>
  </section>
</dialog>`;

/** The Help dialog's section, filled in by TELEMETRY_SCRIPT. */
export const TELEMETRY_HELP_SECTION = `<section class="help-section" data-telemetry-settings hidden>
    <h3>Usage statistics</h3>
    <p data-telemetry-state></p>
    <div class="telemetry-settings">
      <button type="button" class="button secondary" data-telemetry-toggle></button>
      <button type="button" class="telemetry-link" data-telemetry-details>See exactly what's sent</button>
    </div>
  </section>`;

/**
 * Asks GET /_telemetry once per page. An unanswered question shows the card;
 * either button, there or in Help, posts the answer. Server text only ever
 * goes in via textContent.
 */
export const TELEMETRY_SCRIPT = `
(() => {
  const card = document.querySelector("[data-telemetry]");
  const dialog = document.querySelector("[data-telemetry-dialog]");
  const settings = document.querySelector("[data-telemetry-settings]");
  if (!card || !window.fetch) return;
  let status = null;
  let asking = false;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (label, className, onClick) => {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  };

  // One card at a time: the update and change cards come first.
  const others = [...document.querySelectorAll(".update-card")].filter((node) => node !== card);
  const place = () => { card.hidden = !asking || others.some((node) => !node.hidden); };
  const observer = new MutationObserver(place);
  for (const node of others) observer.observe(node, { attributes: true, attributeFilter: ["hidden"] });

  async function choose(choice) {
    let res = null;
    try { res = await fetch("/_telemetry", { method: "POST", body: new URLSearchParams({ choice }) }); } catch {}
    if (!res || !res.ok) return false;
    status = await res.json().catch(() => status);
    asking = false;
    place();
    fillSettings();
    return true;
  }

  function showDetails() {
    if (!dialog || !status) return;
    const fields = dialog.querySelector("[data-telemetry-fields]");
    fields.replaceChildren(...status.fields.flatMap((f) => [
      el("dt", "", f.name + ": " + JSON.stringify(f.value)),
      el("dd", "", f.meaning),
    ]));
    dialog.querySelector("[data-telemetry-report]").textContent = JSON.stringify(status.report, null, 2);
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.focus();
  }

  function ask() {
    const error = el("p", "update-text telemetry-error");
    error.hidden = true;
    const answer = (choice) => async () => {
      error.hidden = true;
      if (!(await choose(choice))) {
        error.textContent = "That didn't save. Is crescent still running?";
        error.hidden = false;
      }
    };
    const actions = el("div", "update-actions");
    actions.append(
      button("Send statistics", "button secondary", answer("yes")),
      button("Don't send", "button secondary", answer("no"))
    );
    card.replaceChildren(
      el("p", "update-title", "Help improve crescent?"),
      el("p", "update-text", "crescent can send anonymous usage statistics once a day. You can change this anytime in Help."),
      button("See exactly what's sent", "telemetry-link", showDetails),
      error,
      actions
    );
    asking = true;
    place();
  }

  function fillSettings() {
    if (!settings || !status) return;
    const on = status.choice === "yes";
    settings.querySelector("[data-telemetry-state]").textContent = on
      ? "crescent sends anonymous usage statistics once a day."
      : "crescent doesn't send usage statistics.";
    settings.querySelector("[data-telemetry-toggle]").textContent = on ? "Stop sending" : "Send statistics";
    settings.hidden = false;
  }

  if (settings) {
    settings.querySelector("[data-telemetry-toggle]").addEventListener("click", () => {
      if (status) void choose(status.choice === "yes" ? "no" : "yes");
    });
    settings.querySelector("[data-telemetry-details]").addEventListener("click", showDetails);
  }

  fetch("/_telemetry", { headers: { accept: "application/json" }, cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((s) => {
      if (!s) return;
      status = s;
      fillSettings();
      if (s.choice === null) ask();
    })
    .catch(() => {});
})();
`;
