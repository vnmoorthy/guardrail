// Types for scripts/lib.mjs (used by tests/scripts.test.ts).
export const ROOT: string;
export const ENV_FILE: string;
export const MIN_NODE_MAJOR: number;
export const KEY_URL: string;
export function nodeMajor(version?: string): number;
export function nodeOk(version?: string): boolean;
export function readEnvValue(text: string, key: string): string;
export function setEnvValue(text: string, key: string, value: string): string;
export function writeKey(key: string, file?: string): Promise<void>;
export function verifyKey(
  key: string,
  opts?: { timeoutMs?: number; fetchImpl?: (url: string, init?: RequestInit) => Promise<Response> }
): Promise<"accepted" | "rejected" | "unreachable" | "skipped">;
export function portFree(port: number, host?: string): Promise<boolean>;
export function shellQuote(arg: string, win?: boolean): string;
export function claudeAddCommand(win?: boolean): string;
export function crc32(buf: Uint8Array): number;
export function makeZip(files: { name: string; data: Buffer }[]): Buffer;
