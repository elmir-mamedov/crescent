import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { crossSiteRefusal, isLoopbackHost } from "./loopback.js";
import { registerLocalOnly } from "./server/local-only.js";

test("loopback names and addresses count as loopback", () => {
  for (const host of ["localhost", "LOCALHOST", "127.0.0.1", "127.1.2.3", "::1", "[::1]"]) {
    assert.equal(isLoopbackHost(host), true, host);
  }
});

test("wildcard and network binds do not", () => {
  for (const host of ["0.0.0.0", "::", "192.168.1.10", "kb.example.com", "", "127.0.0.1.example.com"]) {
    assert.equal(isLoopbackHost(host), false, host);
  }
});

test("the viewer's own pages and forms pass on any loopback name", () => {
  for (const host of ["localhost:4000", "127.0.0.1:4000", "[::1]:4000"]) {
    assert.equal(crossSiteRefusal({ method: "GET", host }), null, host);
    assert.equal(
      crossSiteRefusal({ method: "POST", host, origin: `http://${host}`, secFetchSite: "same-origin" }),
      null,
      host
    );
  }
});

test("clients that send no Origin or Sec-Fetch-Site pass", () => {
  assert.equal(crossSiteRefusal({ method: "POST", host: "localhost:4000" }), null);
  assert.equal(crossSiteRefusal({ method: "POST", host: "localhost:4000", secFetchSite: "none" }), null);
});

test("a name that is not loopback is refused, reads included", () => {
  for (const host of ["evil.example:4000", "localhost.evil.example:4000", "localhost:4000@evil.example", "", undefined]) {
    assert.ok(crossSiteRefusal({ method: "GET", host }), String(host));
  }
});

test("a write from another origin is refused", () => {
  for (const origin of ["http://evil.example", "http://localhost:4001", "null"]) {
    assert.ok(crossSiteRefusal({ method: "POST", host: "localhost:4000", origin }), origin);
  }
  assert.ok(crossSiteRefusal({ method: "post", host: "localhost:4000", secFetchSite: "cross-site" }));
  assert.ok(crossSiteRefusal({ method: "DELETE", host: "localhost:4000", secFetchSite: "same-site" }));
});

test("reads carry no Origin check, so links from elsewhere still open pages", () => {
  assert.equal(
    crossSiteRefusal({ method: "GET", host: "localhost:4000", origin: "http://evil.example", secFetchSite: "cross-site" }),
    null
  );
});

test("feedback #139: every server refuses a write from another localhost port, and takes its own", async () => {
  const app = Fastify();
  registerLocalOnly(app);
  app.get("/", async () => "page");
  app.post("/_delete-space/docs", async () => "deleted");
  try {
    const post = (origin: string) =>
      app.inject({ method: "POST", url: "/_delete-space/docs", headers: { host: "localhost:4000", origin } });
    const forged = await post("http://localhost:3000");
    assert.equal(forged.statusCode, 403);
    assert.equal(forged.body, "crescent refuses changes sent from another site.");
    assert.equal((await post("http://localhost:4000")).statusCode, 200);

    // A page read through a name a rebinding site controls is refused too.
    const rebound = await app.inject({ method: "GET", url: "/", headers: { host: "evil.example:4000" } });
    assert.equal(rebound.statusCode, 403);
    assert.equal((await app.inject({ method: "GET", url: "/", headers: { host: "localhost:4000" } })).statusCode, 200);
  } finally {
    await app.close();
  }
});
