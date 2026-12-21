import { describe, expect, it, vi } from "vitest";
import { assertPublicUrl, isPrivateAddress } from "../src/lib/netguard";
import { fetchPage } from "../src/lib/extract";

const publicDns = async () => ["93.184.215.14"];

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1",
    "127.8.8.8",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "fc12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "64:ff9b::a9fe:a9fe",
    "not-an-ip",
  ])("refuses %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });
  it.each(["93.184.215.14", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])(
    "allows public %s",
    (ip) => {
      expect(isPrivateAddress(ip)).toBe(false);
    }
  );
});

describe("assertPublicUrl", () => {
  const ok = (u: string, dns = publicDns) => assertPublicUrl(new URL(u), dns);
  it("allows public https pages on default ports", async () => {
    await expect(ok("https://example.com/pricing")).resolves.toEqual(["93.184.215.14"]);
    await expect(ok("http://example.com:80/")).resolves.toEqual(["93.184.215.14"]);
  });
  it.each([
    "http://localhost:3000/",
    "http://localhost/",
    "http://printer.local/",
    "http://metadata.google.internal/",
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::ffff:127.0.0.1]/",
    "http://intranet/",
  ])("refuses %s", async (u) => {
    await expect(ok(u)).rejects.toMatchObject({ code: "bad_input", status: 400 });
  });
  it("refuses non-default ports and credentials", async () => {
    await expect(ok("https://example.com:8443/")).rejects.toMatchObject({ code: "bad_input" });
    await expect(ok("https://user:pw@example.com/")).rejects.toMatchObject({ code: "bad_input" });
  });
  it("refuses names that resolve to a private address (DNS pointing inward)", async () => {
    await expect(ok("https://evil.example/", async () => ["93.184.215.14", "10.0.0.5"])).rejects.toMatchObject({
      code: "bad_input",
    });
  });
  it("reports unknown hosts as a fetch failure", async () => {
    await expect(
      ok("https://no-such-host.example/", async () => {
        throw new Error("ENOTFOUND");
      })
    ).rejects.toMatchObject({ code: "fetch_failed", status: 424 });
  });
});

describe("fetchPage redirects", () => {
  const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
  const page = (html: string) => new Response(html, { status: 200, headers: { "content-type": "text/html" } });

  it("follows public redirects by hand", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(redirect("/pricing"))
      .mockResolvedValueOnce(page("<main>Plan $5</main>"));
    await expect(fetchPage("https://example.com/", { resolve: publicDns, fetch })).resolves.toContain("Plan $5");
    expect(fetch.mock.calls[1][0].toString()).toBe("https://example.com/pricing");
    expect(fetch.mock.calls[0][2].redirect).toBe("manual");
  });

  it("connects to the addresses it checked, never resolving the name again", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(page("<main>ok</main>"));
    await fetchPage("https://example.com/", { resolve: publicDns, fetch });
    expect(fetch.mock.calls[0][1]).toEqual(["93.184.215.14"]);
  });

  it("re-checks every hop and refuses a redirect to a private address", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(redirect("http://169.254.169.254/latest/meta-data/"));
    await expect(fetchPage("https://example.com/", { resolve: publicDns, fetch })).rejects.toMatchObject({
      code: "bad_input",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops after 5 redirects", async () => {
    const fetch = vi.fn().mockImplementation(async () => redirect("https://example.com/again"));
    await expect(fetchPage("https://example.com/", { resolve: publicDns, fetch })).rejects.toMatchObject({
      code: "fetch_failed",
    });
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it("never fetches a loopback URL", async () => {
    const fetch = vi.fn();
    await expect(fetchPage("http://127.0.0.1:8765/secret.html", { fetch })).rejects.toMatchObject({ code: "bad_input" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
