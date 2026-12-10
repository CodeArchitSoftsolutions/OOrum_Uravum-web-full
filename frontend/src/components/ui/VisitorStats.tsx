'use client';

import { useState, useEffect, useCallback } from 'react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

interface Stats {
  live: number;
  today: number;
  total: number;
}

export default function VisitorStats() {
  const [stats, setStats] = useState<Stats | null>(null);

  const ping = useCallback(async (sid: string | null) => {
    try {
      const res = await fetch(`${API_URL}/visitors/ping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sid }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.sessionId && !sid) {
          sessionStorage.setItem('visitor_session', data.sessionId);
        }
      }
    } catch { /* silent */ }
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/visitors/stats`);
      if (res.ok) setStats(await res.json());
    } catch { /* silent */ }
  }, []);

  // Monitoring is controlled by the 'visitorMonitoring' site setting (managed
  // in the publisher dashboard). When off, this component renders nothing and
  // makes no API calls. When on, it records the visit and fetches live stats
  // once per page load — no background polling.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/settings/public`, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const settings = (await res.json()) as Record<string, string>;
        if (cancelled || settings?.visitorMonitoring !== 'on') return;
        await ping(sessionStorage.getItem('visitor_session'));
        if (!cancelled) await fetchStats();
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [ping, fetchStats]);

  if (!stats) return null;

  return (
    <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 py-2">
      <div className="flex items-center gap-2">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
        </span>
        <span className="text-xs text-white/50">Live (நேரலை)</span>
        <span className="text-sm font-bold text-green-400">{stats.live.toLocaleString()}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-white/50">Visitors Today (இன்றைய பார்வையாளர்கள்)</span>
        <span className="text-sm font-bold text-blue-400">{stats.today.toLocaleString()}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-white/50">Total Visitors (மொத்த பார்வையாளர்கள்)</span>
        <span className="text-sm font-bold text-purple-400">{stats.total.toLocaleString()}</span>
      </div>
    </div>
  );
}
