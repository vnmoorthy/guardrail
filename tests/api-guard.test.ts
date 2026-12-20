import { describe, expect, it } from "vitest";
import { assertTrustedRequest } from "../src/lib/api";

const req = (headers: Record<string, string>) =>
  new Request("http://localhost:3000/api/check", { method: "POST", headers: { host: "localhost:3000", ...headers } });

describe("assertTrustedRequest", () => {
  it("allows the app itself, the extension and non-browser clients", () => {
    const json = { "content-type": "application/json" };
    expect(() => assertTrustedRequest(req({ ...json, origin: "http://localhost:3000" }), { json: true })).not.toThrow();
    expect(() => assertTrustedRequest(req({ ...json, origin: "chrome-extension://abcdef" }), { json: true })).not.toThrow();
    expect(() => assertTrustedRequest(req(json), { json: true })).not.toThrow();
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
