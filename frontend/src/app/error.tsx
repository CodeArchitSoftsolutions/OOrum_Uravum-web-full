"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surface failures to monitoring without leaking internals to the UI.
    console.error("[frontend] route error:", error.digest ?? error.message);
  }, [error]);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-20 text-center">
      <div className="mb-8">
        <span className="text-8xl font-bold text-accent-red">!</span>
      </div>
      <h1 className="text-3xl font-bold mb-4">Something went wrong (ஏதோ தவறு நடந்தது)</h1>
      <p className="text-foreground/60 mb-8 text-lg">
        There was a problem loading the page. Please try again. (பக்கத்தை ஏற்றுவதில் சிக்கல் ஏற்பட்டது. மீண்டும் முயற்சிக்கவும்.)
      </p>
      <div className="flex flex-col sm:flex-row gap-4 justify-center">
        <button
          onClick={reset}
          className="inline-block rounded-lg bg-primary-dark px-6 py-3 text-sm font-medium text-white hover:bg-primary-dark/90 transition-colors"
        >
          Try again (மீண்டும் முயற்சிக்கவும்)
        </button>
        <Link
          href="/"
          className="inline-block rounded-lg border border-foreground/20 px-6 py-3 text-sm font-medium text-foreground hover:bg-foreground/5 transition-colors"
        >
          Home (முகப்புப் பக்கம்)
        </Link>
      </div>
    </main>
  );
}
