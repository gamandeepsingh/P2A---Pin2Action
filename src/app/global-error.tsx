"use client";

/** Last resort when the root layout itself fails: no providers or styles are available here. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: "4rem 1rem" }}>
        <h1>Pin2Action is having trouble</h1>
        <p>Please try again in a moment.</p>
        <button onClick={reset} style={{ padding: "0.5rem 1rem", borderRadius: 999 }}>
          Try again
        </button>
      </body>
    </html>
  );
}
