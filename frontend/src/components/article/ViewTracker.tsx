"use client";

import { useEffect } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
const SESSION_KEY = "view_session";

function getSessionId(): string {
  try {
    let sid = sessionStorage.getItem(SESSION_KEY);
    if (!sid) {
      sid = crypto.randomUUID();
      sessionStorage.setItem(SESSION_KEY, sid);
    }
    return sid;
  } catch {
    return "";
  }
}

/**
 * Counts one view per browser session per article. Renders nothing — the
 * backend dedupes on (sessionId, articleId), so re-renders and revisits in the
 * same tab don't inflate the counter.
 */
export default function ViewTracker({ articleId }: { articleId: string }) {
  useEffect(() => {
    const sessionId = getSessionId();
    if (!sessionId) return;

    fetch(`${API_URL}/articles/${articleId}/view`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
      keepalive: true,
    }).catch(() => {});
  }, [articleId]);

  return null;
}
