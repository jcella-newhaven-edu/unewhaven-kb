import "server-only";
import { createHmac, randomBytes } from "node:crypto";

// Anonymous per-client counting for search insights, article feedback and article view counts. A
// client is the address the reverse proxy reports, hashed with a key that never leaves this
// process, so a stored or remembered hash can't be matched back to an address. A restart picks a
// new key, which at most lets a client count again that day.
let clientHashKey: Buffer | undefined;

// Uses the last X-Forwarded-For entry, which the reverse proxy appends, or the socket address
// Next.js adds when there is no proxy. IPv6 clients are grouped by /64 prefix.
export function clientAddress(forwardedFor: string | null) {
  const address = forwardedFor?.split(",").at(-1)?.trim().toLowerCase() ?? "";
  const ipv4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (ipv4) return ipv4[1];
  if (!/^[\da-f:]+$/.test(address) || !address.includes(":")) return address;

  const [head, tail] = address.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const zeros = Array.from({ length: Math.max(0, 8 - front.length - back.length) }, () => "0");
  const groups = tail === undefined ? front : [...front, ...zeros, ...back];
  return `${groups.slice(0, 4).map((group) => parseInt(group || "0", 16).toString(16)).join(":")}::/64`;
}

/**
 * A 32-byte keyed hash of the client's address. Pass a `purpose` so one feature's hashes can't be
 * compared with another's.
 */
export function clientHash(forwardedFor: string | null, purpose = "") {
  clientHashKey ??= randomBytes(32);
  const hmac = createHmac("sha256", clientHashKey);
  if (purpose) hmac.update(`${purpose}\0`);
  return hmac.update(clientAddress(forwardedFor)).digest();
}
