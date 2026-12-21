import { afterEach, describe, expect, it } from "vitest";
import { assertLocalHost, assertTrustedRequest, hostnameOf } from "../src/lib/api";

const req = (headers: Record<string, string>) =>
  new Request("http://localhost:3000/api/check", { method: "POST", headers: { host: "localhost:3000", ...headers } });

describe("assertTrustedRequest", () => {
  it("allows the app itself, the extension and non-browser clients", () => {
    const json = { "content-type": "application/json" };
    expect(() => assertTrustedRequest(req({ ...json, origin: "http://localhost:3000" }), { json: true })).not.toThrow();
    expect(() =>
      assertTrustedRequest(req({ ...json, origin: "chrome-extension://abcdef" }), { json: true, extension: true })
    ).not.toThrow();
    expect(() => assertTrustedRequest(req(json), { json: true })).not.toThrow();
  });
  it("refuses extensions on routes that don't allow them", () => {
    expect(() => assertTrustedRequest(req({ origin: "chrome-extension://abcdef" }))).toThrow(
      expect.objectContaining({ status: 403 })
    );
  });
  it("refuses other websites and sandboxed pages with 403", () => {
    expect(() => assertTrustedRequest(req({ origin: "https://evil.example" }))).toThrow(
      expect.objectContaining({ code: "forbidden", status: 403 })
    );
    expect(() => assertTrustedRequest(req({ origin: "null" }))).toThrow(expect.objectContaining({ status: 403 }));
  });
  it("requires a JSON content type for routes with a body", () => {
    expect(() => assertTrustedRequest(req({ "content-type": "text/plain" }), { json: true })).toThrow(
      expect.objectContaining({ code: "bad_input" })
    );
  });
});

const at = (host: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/rules", { headers: { host, ...headers } });

describe("assertLocalHost (F20)", () => {
  afterEach(() => {
    delete process.env.GUARDRAIL_ALLOWED_HOSTS;
  });
  it("accepts localhost, 127.0.0.1 and [::1] on any port", () => {
    for (const h of ["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "LOCALHOST", "127.0.0.1"]) {
      expect(() => assertLocalHost(at(h))).not.toThrow();
    }
  });
  it("refuses a LAN address, a rebound hostname and a missing Host", () => {
    for (const h of ["10.0.0.12:3000", "192.168.1.5:3000", "evil.example:3000", "localhost.evil.example", ""]) {
      expect(() => assertLocalHost(at(h))).toThrow(expect.objectContaining({ code: "forbidden", status: 403 }));
    }
  });
  it("refuses DNS rebinding even when Origin matches the Host", () => {
    expect(() =>
      assertTrustedRequest(at("evil.example:3000", { origin: "http://evil.example:3000" }))
    ).toThrow(expect.objectContaining({ status: 403 }));
  });
  it("ignores a spoofed X-Forwarded-Host when matching the Origin", () => {
    expect(() =>
      assertTrustedRequest(at("localhost:3000", { origin: "https://evil.example", "x-forwarded-host": "evil.example" }))
    ).toThrow(expect.objectContaining({ status: 403 }));
  });
  it("accepts extra hosts from GUARDRAIL_ALLOWED_HOSTS", () => {
    process.env.GUARDRAIL_ALLOWED_HOSTS = "guardrail.lan:3000, my-mac.local";
    expect(() => assertLocalHost(at("guardrail.lan:3000"))).not.toThrow();
    expect(() => assertLocalHost(at("my-mac.local:8080"))).not.toThrow();
    expect(() => assertLocalHost(at("other.lan:3000"))).toThrow();
  });
  it("parses host names without ports", () => {
    expect(hostnameOf("[::1]:3000")).toBe("[::1]");
    expect(hostnameOf("Example.COM:80")).toBe("example.com");
  });
});
