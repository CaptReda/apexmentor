// Netlify Scheduled Function: morning Mentor Directive push (12:00 UTC = 7 AM Eastern).
// Calls the app's own cron route, which checks CRON_SECRET.
export default async function handler(): Promise<Response> {
  const base = process.env.URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) return new Response("URL or CRON_SECRET missing", { status: 500 });
  const res = await fetch(`${base}/api/cron/briefing?kind=morning`, { headers: { Authorization: `Bearer ${secret}` } });
  return new Response(await res.text(), { status: res.status });
}

export const config = { schedule: "0 12 * * *" };
