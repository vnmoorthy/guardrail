import { lookup } from "dns/promises";
import { isIP } from "net";

import { GuardrailError } from "./errors";

/**
 * Server-side request forgery guard for URL checks. Guardrail fetches pages
 * on the user's behalf, so it must only ever reach the public internet:
 * never this machine, the local network, or cloud metadata endpoints.
 */

const BLOCKED_NAMES = /^(localhost|localhost\.localdomain)$|\.(localhost|local|internal|lan|home|corp|intranet)$/i;

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
}

const V4_BLOCKS: [string, number][] = [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

function isPrivateV4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  return V4_BLOCKS.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return ((n & mask) >>> 0) === ((ipv4ToInt(base) & mask) >>> 0);
  });
}

/** Expand an IPv6 address to 8 numeric groups. */
function v6Groups(ip: string): number[] | null {
  let addr = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  // Embedded IPv4 tail (::ffff:1.2.3.4)
  const v4 = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const n = ipv4ToInt(v4[1]);
    addr = addr.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = addr.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined ? (tail ? tail.split(":") : []) : null;
  const groups = t === null ? h : [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
  if (groups.length !== 8) return null;
  return groups.map((g) => parseInt(g || "0", 16));
}

function isPrivateV6(ip: string): boolean {
  const g = v6Groups(ip);
  if (!g) return true;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d)
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    const v4 = `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
    return isPrivateV4(v4);
  }
  if (g[0] === 0x2002) return true; // 6to4 (2002::/16) can tunnel to any IPv4, private included
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // local-use NAT64 (64:ff9b:1::/48)
  // NAT64 (64:ff9b::/96) wraps an IPv4 address
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    return isPrivateV4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return false;
}

/** True if this literal IP address is not on the public internet. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip.replace(/^\[|\]$/g, ""));
  if (kind === 4) return isPrivateV4(ip);
  if (kind === 6) return isPrivateV6(ip);
  return true;
}

const REFUSED = "Guardrail only checks public web pages, not addresses on this computer or a private network.";

/**
 * Validate a URL before every fetch hop: http(s) only, no credentials,
 * default ports only, and a host that resolves exclusively to public IPs.
 * Returns the checked addresses: the caller must connect to one of these
 * (not resolve the name again), so DNS can't change its answer in between.
 */
export async function assertPublicUrl(
  url: URL,
  resolve: (host: string) => Promise<string[]> = defaultResolve
): Promise<string[]> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new GuardrailError("bad_input", "Only http and https pages can be checked.");
  }
  if (url.username || url.password) {
    throw new GuardrailError("bad_input", "URLs with a username or password can't be checked.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new GuardrailError("bad_input", "Only pages on the standard web ports (80 and 443) can be checked.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || BLOCKED_NAMES.test(host)) throw new GuardrailError("bad_input", REFUSED);
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new GuardrailError("bad_input", REFUSED);
    return [host];
  }
  if (!host.includes(".")) throw new GuardrailError("bad_input", REFUSED);
  let addrs: string[];
  try {
    addrs = await resolve(host);
  } catch {
    throw new GuardrailError(
      "fetch_failed",
      `Couldn't find ${host}. Check the address, or paste the page text instead.`
    );
  }
  if (addrs.length === 0 || addrs.some(isPrivateAddress)) {
    throw new GuardrailError("bad_input", REFUSED);
  }
  return addrs;
}

async function defaultResolve(host: string): Promise<string[]> {
  const res = await lookup(host, { all: true, verbatim: true });
  return res.map((r) => r.address);
}
