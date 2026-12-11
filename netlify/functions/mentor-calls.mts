// Netlify Scheduled Function: every 5 minutes, dial due mentor calls and
// log missed ones. Each account's own call times and timezone live in Settings.
export default async function handler(): Promise<Response> {
  const base = process.env.URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) return new Response("URL or CRON_SECRET missing", { status: 500 });
  const res = await fetch(`${base}/api/cron/calls`, { headers: { Authorization: `Bearer ${secret}` } });
  return new Response(await res.text(), { status: res.status });
}

export const config = { schedule: "*/5 * * * *" };
