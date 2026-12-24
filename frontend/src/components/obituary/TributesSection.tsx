"use client";

import { useEffect, useRef, useState } from "react";
import { useUserAuth } from "@/contexts/UserAuthContext";
import AuthModal from "@/components/ui/AuthModal";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

// Must match TRIBUTE_STICKERS in backend/src/routes/tributes.ts
const STICKERS = ["🕯️", "🌹", "🪷", "🙏", "❤️", "🕊️", "😢", "🌷"] as const;
const STICKER_LABELS: Record<string, string> = {
  "🕯️": "Candle (மெழுகுவர்த்தி)",
  "🌹": "Rose (ரோஜா)",
  "🪷": "Lotus (தாமரை)",
  "🙏": "Prayer (பிரார்த்தனை)",
  "❤️": "Heart (இதயம்)",
  "🕊️": "Dove (புறா)",
  "😢": "Tears (கண்ணீர்)",
  "🌷": "White Flower (வெள்ளை மலர்)",
};

// Quick emoji row for the tribute text — memorial-appropriate set
const QUICK_EMOJIS = ["🕯️", "🌹", "🙏", "❤️", "🕊️", "😢", "🌷", "✝️", "🕉️", "☮️"];

interface Tribute {
  id: string;
  displayName: string;
  content: string;
  sticker: string | null;
  createdAt: string;
}

interface SubmittedTribute extends Tribute {
  status: "APPROVED" | "FLAGGED";
}

interface PaginatedTributes {
  data: Tribute[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface TributesSectionProps {
  obituaryId: string;
}

function formatTributeDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("ta-IN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default function TributesSection({ obituaryId }: TributesSectionProps) {
  const { user, token, loading: authLoading } = useUserAuth();
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [tributes, setTributes] = useState<Tribute[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Form state
  const [content, setContent] = useState("");
  const [sticker, setSticker] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  async function fetchTributes(p: number) {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/tributes/obituary/${obituaryId}?page=${p}`);
      if (res.ok) {
        const data: PaginatedTributes = await res.json();
        setTributes(data.data);
        setTotalPages(data.totalPages);
        setTotal(data.total);
        setPage(data.page);
      }
    } catch {
      // silently fail
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Deferred a tick so setLoading doesn't run synchronously inside the
    // effect body (react-hooks/set-state-in-effect).
    const timeoutId = setTimeout(() => fetchTributes(1), 0);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obituaryId]);

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? content.length;
    const end = el?.selectionEnd ?? content.length;
    const next = content.slice(0, start) + emoji + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(start + emoji.length, start + emoji.length);
      }
    });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!content.trim() && !sticker) {
      setSubmitError("Please write a tribute or pick a sticker. (ஒரு அஞ்சலி செய்தி அல்லது ஸ்டிக்கரைத் தேர்ந்தெடுக்கவும்.)");
      return;
    }
    setSubmitting(true);
    setSubmitMessage(null);
    setSubmitError(null);

    try {
      const res = await fetch(`${API_URL}/tributes`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          obituaryId,
          content: content.trim(),
          ...(sticker ? { sticker } : {}),
        }),
      });

      if (res.ok) {
        const submitted: SubmittedTribute = await res.json();
        setContent("");
        setSticker(null);
        if (submitted.status === "APPROVED") {
          const nextTotal = total + 1;
          setTributes((current) => page === 1 ? [submitted, ...current].slice(0, 20) : [submitted]);
          setPage(1);
          setTotal(nextTotal);
          setTotalPages(Math.max(1, Math.ceil(nextTotal / 20)));
          setSubmitMessage("Tribute submitted and is now visible. (அஞ்சலி சமர்ப்பிக்கப்பட்டு இப்போது காணப்படுகிறது.)");
        } else {
          setSubmitMessage("Tribute was held by automatic content screening and is not public. (தானியங்கிக் உள்ளடக்கச் சோதனையால் அஞ்சலி நிறுத்தப்பட்டுள்ளது; இது பொதுவில் காட்டப்படாது.)");
        }
      } else if (res.status === 401) {
        setSubmitError("Session expired. Please log in again. (உள்நுழைவு காலாவதியானது. மீண்டும் உள்நுழையவும்.)");
      } else {
        const body = await res.json().catch(() => null);
        setSubmitError(body?.error?.message || "Could not submit tribute. (அஞ்சலியை சமர்ப்பிக்க முடியவில்லை.)");
      }
    } catch {
      setSubmitError("Could not submit tribute. (அஞ்சலியை சமர்ப்பிக்க முடியவில்லை.)");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mt-10 border-t border-foreground/10 pt-8">
      <h2 className="text-2xl font-bold">
        Tributes (அஞ்சலிகள்) {total > 0 && <span className="text-base font-normal text-foreground/50">({total})</span>}
      </h2>

      {/* Tribute list */}
      {loading ? (
        <p className="mt-4 text-sm text-foreground/50">Loading... (ஏற்றுகிறது...)</p>
      ) : tributes.length === 0 ? (
        <p className="mt-4 text-sm text-foreground/50">No tributes yet. Be the first to pay tribute. (இன்னும் அஞ்சலிகள் இல்லை. முதல் அஞ்சலியாக இருங்கள்.)</p>
      ) : (
        <div className="mt-4 space-y-4">
          {tributes.map((t) => (
            <div key={t.id} className="rounded-lg border border-foreground/10 p-4">
              <div className="flex items-start gap-3">
                {t.sticker && (
                  <span className="text-3xl leading-none shrink-0" role="img" aria-label="sticker (ஸ்டிக்கர்)">
                    {t.sticker}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-semibold">{t.displayName}</span>
                    <span className="text-foreground/40">·</span>
                    <time className="text-foreground/50" dateTime={t.createdAt}>
                      {formatTributeDate(t.createdAt)}
                    </time>
                  </div>
                  {t.content && (
                    <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap break-words">{t.content}</p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-4 flex items-center gap-2">
          <button
            onClick={() => fetchTributes(page - 1)}
            disabled={page <= 1}
            className="rounded border border-foreground/20 px-3 py-1 text-sm disabled:opacity-40"
          >
            Previous (முந்தைய)
          </button>
          <span className="text-sm text-foreground/60">
            {page} / {totalPages}
          </span>
          <button
            onClick={() => fetchTributes(page + 1)}
            disabled={page >= totalPages}
            className="rounded border border-foreground/20 px-3 py-1 text-sm disabled:opacity-40"
          >
            Next (அடுத்த)
          </button>
        </div>
      )}

      {/* Tribute submission */}
      <div className="mt-8">
        <h3 className="text-lg font-semibold">Pay Tribute (அஞ்சலி விடு)</h3>

        {authLoading ? (
          <p className="mt-3 text-sm text-foreground/50">Loading... (ஏற்றுகிறது...)</p>
        ) : user ? (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <p className="text-sm text-foreground/60">
              <span className="font-medium text-foreground">{user.name}</span> logged in (உள்நுழைந்துள்ளார்)
            </p>

            {/* Sticker picker */}
            <div>
              <p className="text-xs font-semibold text-foreground/50 mb-2">Pick a sticker (optional) (ஸ்டிக்கரைத் தேர்ந்தெடுக்கவும் — விருப்பம்)</p>
              <div className="flex flex-wrap gap-2">
                {STICKERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSticker(sticker === s ? null : s)}
                    title={STICKER_LABELS[s]}
                    aria-label={STICKER_LABELS[s]}
                    aria-pressed={sticker === s}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-lg transition-colors ${
                      sticker === s
                        ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500"
                        : "border-foreground/15 bg-white hover:border-foreground/30"
                    }`}
                  >
                    <span>{s}</span>
                    <span className="text-[10px] text-foreground/50">{STICKER_LABELS[s]}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Quick emoji row */}
            <div className="flex items-center gap-1">
              {QUICK_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => insertEmoji(e)}
                  className="rounded px-1.5 py-1 text-base hover:bg-foreground/5 transition-colors"
                  aria-label={`Insert ${e} (சேர்க்கவும்)`}
                >
                  {e}
                </button>
              ))}
            </div>

            <textarea
              ref={textareaRef}
              placeholder="Your tribute message (optional — sticker alone is fine) (உங்கள் அஞ்சலி செய்தி)"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={4}
              maxLength={2000}
              className="w-full rounded border border-foreground/20 bg-background px-3 py-2 text-sm"
            />
            <p className="text-xs text-foreground/40 text-right">{content.length}/2000</p>

            <button
              type="submit"
              disabled={submitting}
              className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? "Submitting... (சமர்ப்பிக்கிறது...)" : "Submit Tribute (அஞ்சலியை சமர்ப்பி)"}
            </button>

            {submitMessage && <p className="text-sm text-green-600">{submitMessage}</p>}
            {submitError && <p className="text-sm text-red-600">{submitError}</p>}
          </form>
        ) : (
          <div className="mt-4 rounded-lg border border-foreground/15 bg-foreground/[0.03] p-5">
            <p className="text-sm text-foreground/70">
              Log in or sign up to send a tribute. (அஞ்சலி அனுப்ப உள்நுழையவும் அல்லது பதிவு செய்யவும்.)
            </p>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="mt-3 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              Log In / Sign Up (உள்நுழைய / பதிவு செய்க)
            </button>
          </div>
        )}
      </div>

      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </section>
  );
}
