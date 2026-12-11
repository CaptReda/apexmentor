import "server-only";
import * as webpush from "web-push";
import { deletePushSubscription, listPushSubscriptions } from "./db";

let configured = false;

export function vapidPublicKey(): string | null {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null;
}

export function pushConfigured(): boolean {
  return !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function ensure() {
  if (configured) return;
  if (!pushConfigured()) throw new Error("VAPID keys are not configured");
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:apex-mentor@example.com",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  configured = true;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  /** Keep the notification on screen until tapped (incoming calls). */
  requireInteraction?: boolean;
}

/** Sends to every device of one account; prunes subscriptions the push service has expired. */
export async function sendToUser(userId: string, payload: PushPayload): Promise<{ sent: number; pruned: number }> {
  ensure();
  const subs = await listPushSubscriptions(userId);
  let sent = 0;
  let pruned = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), {
          TTL: payload.requireInteraction ? 60 * 10 : 60 * 60 * 6,
          urgency: payload.requireInteraction ? "high" : "normal",
        });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await deletePushSubscription(s.endpoint, userId);
          pruned++;
        }
      }
    }),
  );
  return { sent, pruned };
}
