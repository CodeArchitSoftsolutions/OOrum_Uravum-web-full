"use client";

import { useEffect, useMemo, useState } from "react";
import { useUserAuth } from "@/contexts/UserAuthContext";
import AuthModal from "@/components/ui/AuthModal";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

interface Comment {
  id: string;
  displayName: string;
  content: string;
  createdAt: string;
  parentId: string | null;
}

interface CommentsSectionProps {
  articleId: string;
}

interface ThreadNode extends Comment {
  replies: ThreadNode[];
}

function formatCommentDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("ta-IN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Nest the flat approved list into threads. Orphans (parent rejected or
 *  beyond the fetch cap) are promoted to top level so no comment disappears. */
function buildThreads(comments: Comment[]): ThreadNode[] {
  const byId = new Map<string, ThreadNode>();
  for (const c of comments) byId.set(c.id, { ...c, replies: [] });
  const roots: ThreadNode[] = [];
  for (const node of byId.values()) {
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    if (parent && parent !== node) parent.replies.push(node);
    else roots.push(node);
  }
  return roots;
}

function CommentItem({
  node,
  depth,
  onReply,
}: {
  node: ThreadNode;
  depth: number;
  onReply: (c: Comment) => void;
}) {
  return (
    <div className={depth > 0 ? "ml-6 border-l-2 border-foreground/10 pl-4" : ""}>
      <div className="rounded-lg border border-foreground/10 p-4">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-semibold">{node.displayName}</span>
          <span className="text-foreground/40">·</span>
          <time className="text-foreground/50" dateTime={node.createdAt}>
            {formatCommentDate(node.createdAt)}
          </time>
          <button
            type="button"
            onClick={() => onReply(node)}
            className="ml-auto text-xs font-medium text-blue-600 hover:underline"
          >
            Reply (பதிலளி)
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap">{node.content}</p>
      </div>
      {node.replies.length > 0 && (
        <div className="mt-3 space-y-3">
          {node.replies.map((r) => (
            <CommentItem key={r.id} node={r} depth={depth + 1} onReply={onReply} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function CommentsSection({ articleId }: CommentsSectionProps) {
  const { user, token, loading: authLoading } = useUserAuth();
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);

  // Form state — replyTo is the comment being replied to (null = top level)
  const [content, setContent] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const threads = useMemo(() => buildThreads(comments), [comments]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/comments/${articleId}`);
        if (res.ok && !cancelled) {
          const data = await res.json();
          setComments(data.data ?? []);
        }
      } catch {
        // silently fail
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [articleId]);

  function startReply(c: Comment) {
    setReplyTo(c);
    setSubmitMessage(null);
    setSubmitError(null);
    // scroll the form into view so the reply target is obvious
    document.getElementById("comment-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setSubmitting(true);
    setSubmitMessage(null);
    setSubmitError(null);

    try {
      const res = await fetch(`${API_URL}/comments`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          articleId,
          content,
          ...(replyTo ? { parentId: replyTo.id } : {}),
        }),
      });

      if (res.ok) {
        setSubmitMessage("Comment submitted. It will appear after approval. (கருத்து சமர்ப்பிக்கப்பட்டது. அங்கீகரிக்கப்பட்ட பிறகு காண்பிக்கப்படும்.)");
        setContent("");
        setReplyTo(null);
      } else if (res.status === 401) {
        setSubmitError("Session expired. Please log in again. (உள்நுழைவு காலாவதியானது. மீண்டும் உள்நுழையவும்.)");
      } else {
        const body = await res.json().catch(() => null);
        setSubmitError(body?.error?.message || "Could not submit comment. (கருத்தை சமர்ப்பிக்க முடியவில்லை.)");
      }
    } catch {
      setSubmitError("Could not submit comment. (கருத்தை சமர்ப்பிக்க முடியவில்லை.)");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mt-12 border-t border-foreground/10 pt-8">
      <h2 className="text-2xl font-bold">Comments (கருத்துகள்) {comments.length > 0 && <span className="text-base font-normal text-foreground/50">({comments.length})</span>}</h2>

      {/* Comment list */}
      {loading ? (
        <p className="mt-4 text-sm text-foreground/50">Loading... (ஏற்றுகிறது...)</p>
      ) : threads.length === 0 ? (
        <p className="mt-4 text-sm text-foreground/50">No comments yet. (இன்னும் கருத்துகள் இல்லை.)</p>
      ) : (
        <div className="mt-4 space-y-4">
          {threads.map((c) => (
            <CommentItem key={c.id} node={c} depth={0} onReply={startReply} />
          ))}
        </div>
      )}

      {/* Comment submission */}
      <div id="comment-form" className="mt-8">
        <h3 className="text-lg font-semibold">
          {replyTo ? `Reply to ${replyTo.displayName} (பதிலளி)` : "Write a Comment (கருத்து எழுதுங்கள்)"}
        </h3>

        {authLoading ? (
          <p className="mt-3 text-sm text-foreground/50">Loading... (ஏற்றுகிறது...)</p>
        ) : user ? (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <p className="text-sm text-foreground/60">
              <span className="font-medium text-foreground">{user.name}</span>  logged in
            </p>
            {replyTo && (
              <div className="flex items-center justify-between rounded border border-foreground/15 bg-foreground/[0.03] px-3 py-2 text-sm">
                <span className="text-foreground/70">
                  Replying to <span className="font-medium">{replyTo.displayName}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Cancel (ரத்து செய்)
                </button>
              </div>
            )}
            <textarea
              placeholder="Your comment * (உங்கள் கருத்து)"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              rows={4}
              maxLength={5000}
              className="w-full rounded border border-foreground/20 bg-background px-3 py-2 text-sm"
            />

            <button
              type="submit"
              disabled={submitting}
              className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? "Submitting... (சமர்ப்பிக்கிறது...)" : replyTo ? "Post Reply (பதிலை சமர்ப்பி)" : "Post Comment (கருத்தை சமர்ப்பி)"}
            </button>

            {submitMessage && <p className="text-sm text-green-600">{submitMessage}</p>}
            {submitError && <p className="text-sm text-red-600">{submitError}</p>}
          </form>
        ) : (
          <div className="mt-4 rounded-lg border border-foreground/15 bg-foreground/[0.03] p-5">
            <p className="text-sm text-foreground/70">
              Log in or sign up to comment. (கருத்து எழுத உள்நுழையவும் அல்லது பதிவு செய்யவும்.)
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
