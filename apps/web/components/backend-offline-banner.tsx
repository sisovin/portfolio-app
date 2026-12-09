'use client';

import { useEffect, useState } from 'react';
import { checkApiReachability, getApiReachability, subscribeApiReachability, type ApiReachability } from '@/lib/api';

export default function BackendOfflineBanner() {
  const [reachability, setReachability] = useState<ApiReachability>(getApiReachability);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const unsubscribe = subscribeApiReachability(setReachability);
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (reachability.online) return;
    const tick = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= reachability.nextRetryAt) void checkApiReachability();
    }, 1000);
    return () => clearInterval(tick);
  }, [reachability.online, reachability.nextRetryAt]);

  if (reachability.online) return null;

  const retryIn = Math.max(0, Math.ceil((reachability.nextRetryAt - now) / 1000));

  return (
    <div role="status" aria-live="polite" className="border-b border-amber-300 bg-amber-50 text-amber-900">
      <div className="shell flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
        <p>{reachability.message}{retryIn > 0 ? ` Retrying in ${retryIn}s.` : ' Retrying now.'}</p>
        <button className="btn secondary px-3! py-1.5!" onClick={() => void checkApiReachability()}>
          Retry now
        </button>
      </div>
    </div>
  );
}
