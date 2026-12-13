"use client";

import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";

export function useBadgeCount(endpoint?: string, refreshEvent?: string, initialCount = 0) {
  const [count, setCount] = useState(initialCount);
  const path = usePathname();
  useEffect(() => {
    if (!endpoint) return;
    const controller = new AbortController();
    let latestRequest = 0;
    const refresh = async () => {
      const requestId = ++latestRequest;
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) return;
        const { count: next } = await response.json();
        if (!controller.signal.aborted && requestId === latestRequest && Number.isSafeInteger(next) && next >= 0) {
          setCount(next);
        }
      } catch {
        // A later poll can recover from a transient network error.
      }
    };

    void refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    if (refreshEvent) window.addEventListener(refreshEvent, refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      if (refreshEvent) window.removeEventListener(refreshEvent, refresh);
    };
  }, [endpoint, path, refreshEvent]);

  return count;
}

export function CountBadge({ id, label, count, exact = false }: { id: string; label: string; count: number; exact?: boolean }) {
  return count > 0 ? <span className="approval-badge" id={id}>
    <span className="sr-only">{label} </span>{!exact && count > 99 ? "99+" : count}
  </span> : null;
}

export function ApprovalBadge({ id, label }: { id: string; label: string }) {
  const count = useBadgeCount("/api/approval-count");
  return <CountBadge id={id} label={label} count={count} />;
}

export function NotificationBell({ count }: { count: number }) {
  return <span className="notification-bell" data-ring={count > 0} aria-hidden="true"><Bell size={19} /></span>;
}
