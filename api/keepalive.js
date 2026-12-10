// Daily Vercel cron (vercel.json → crons). Supabase's free plan pauses a
// project after ~7 days without activity, which takes the whole app down
// (it happened once). One tiny request a day counts as activity.
// public.ping() returns the server time and nothing else.
export default async function handler(req, res) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase env vars missing' })
  try {
    const r = await fetch(`${url}/rest/v1/rpc/ping`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    res.status(r.ok ? 200 : 502).json({ ok: r.ok, status: r.status })
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e?.message || e) })
  }
}
