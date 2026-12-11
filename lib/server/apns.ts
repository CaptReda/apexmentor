import "server-only";
import { createSign } from "node:crypto";
import { connect } from "node:http2";

// Apple Push Notification service — VoIP pushes that make the native APEX
// iPhone app ring with the real CallKit call screen.
//
// Env (all from your Apple Developer team; nothing here touches other apps):
//   APNS_KEY_P8     contents of the AuthKey_XXXXXXXXXX.p8 file (PEM text; "\n" escapes OK)
//   APNS_KEY_ID     the 10-character key id
//   APNS_TEAM_ID    your team id
//   APNS_BUNDLE_ID  the iPhone app's bundle id, e.g. com.yourteam.apexmentor

/**
 * Accepts the .p8 key however it was pasted: real line breaks, "\n" escapes,
 * or squashed onto one line by a single-line input. Rebuilds a valid PEM.
 */
export function pemKey(raw: string): string {
  const body = raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\\n/g, "\n")
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const lines = body.match(/.{1,64}/g) ?? [];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----\n`;
}

export function apnsConfigured(): boolean {
  return !!(process.env.APNS_KEY_P8 && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_BUNDLE_ID);
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

let cached: { jwt: string; at: number } | null = null;

/** Provider token, reused for 50 minutes (Apple accepts 20–60). */
function providerToken(): string {
  if (cached && Date.now() - cached.at < 50 * 60_000) return cached.jwt;
  const header = b64url(JSON.stringify({ alg: "ES256", kid: process.env.APNS_KEY_ID }));
  const claims = b64url(JSON.stringify({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }));
  const key = pemKey(process.env.APNS_KEY_P8!);
  const sig = createSign("SHA256").update(`${header}.${claims}`).sign({ key, dsaEncoding: "ieee-p1363" });
  cached = { jwt: `${header}.${claims}.${b64url(sig)}`, at: Date.now() };
  return cached.jwt;
}

export interface VoipResult {
  token: string;
  status: number;
  reason?: string;
}

/** Sends one VoIP push per device token. `sandbox` devices are debug builds from Xcode. */
export async function sendVoip(devices: { token: string; sandbox: boolean }[], payload: Record<string, unknown>): Promise<VoipResult[]> {
  if (!apnsConfigured() || !devices.length) return [];
  const results: VoipResult[] = [];
  for (const sandbox of [false, true]) {
    const group = devices.filter((d) => d.sandbox === sandbox);
    if (!group.length) continue;
    const session = connect(sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com");
    try {
      for (const d of group) {
        results.push(
          await new Promise<VoipResult>((resolve) => {
            const req = session.request({
              ":method": "POST",
              ":path": `/3/device/${d.token}`,
              authorization: `bearer ${providerToken()}`,
              "apns-topic": `${process.env.APNS_BUNDLE_ID}.voip`,
              "apns-push-type": "voip",
              "apns-priority": "10",
              "apns-expiration": "0",
            });
            let status = 0;
            let body = "";
            req.on("response", (h) => (status = Number(h[":status"]) || 0));
            req.on("data", (c) => (body += c));
            req.on("end", () => {
              let reason: string | undefined;
              try {
                reason = body ? (JSON.parse(body) as { reason?: string }).reason : undefined;
              } catch {
                reason = body || undefined;
              }
              resolve({ token: d.token, status, reason });
            });
            req.on("error", (e) => resolve({ token: d.token, status: 0, reason: e.message }));
            req.setTimeout(10_000, () => req.close());
            req.end(JSON.stringify(payload));
          }),
        );
      }
    } finally {
      session.close();
    }
  }
  return results;
}
