// Netlify Scheduled Function: evening audit nudge (01:00 UTC = 8 PM Eastern).
// Only pushes if today's check-in is missing or floors are behind; the route decides.
export default async function handler(): Promise<Response> {
  const base = process.env.URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) return new Response("URL or CRON_SECRET missing", { status: 500 });
  const res = await fetch(`${base}/api/cron/briefing?kind=evening`, { headers: { Authorization: `Bearer ${secret}` } });
  return new Response(await res.text(), { status: res.status });
}

export const config = { schedule: "0 1 * * *" };
