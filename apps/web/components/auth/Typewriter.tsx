"use client";

import * as React from "react";

export function Typewriter({
  phrases,
  typingSpeed = 55,
  deletingSpeed = 24,
  holdMs = 2200,
  className,
  cursorClassName,
}: {
  phrases: readonly string[];
  typingSpeed?: number;
  deletingSpeed?: number;
  holdMs?: number;
  className?: string;
  cursorClassName?: string;
}) {
  const [index, setIndex] = React.useState(0);
  const [text, setText] = React.useState("");
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (phrases.length === 0) return;
    const phrase = phrases[index % phrases.length] ?? "";

    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setText(phrase);
      return;
    }

    let delay = deleting ? deletingSpeed : typingSpeed;
    if (!deleting && text === phrase) delay = holdMs;
    else if (deleting && text === "") delay = 320;

    const timer = window.setTimeout(() => {
      if (!deleting && text === phrase) {
        setDeleting(true);
      } else if (deleting && text === "") {
        setDeleting(false);
        setIndex((i) => (i + 1) % phrases.length);
      } else if (deleting) {
        setText(phrase.slice(0, text.length - 1));
      } else {
        setText(phrase.slice(0, text.length + 1));
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [text, deleting, index, phrases, typingSpeed, deletingSpeed, holdMs]);

  return (
    <span className={className}>
      <span aria-hidden="true">{text}</span>
      <span
        aria-hidden="true"
        className={
          cursorClassName ??
          "tg-caret ml-1 inline-block w-[3px] self-center bg-accent align-baseline"
        }
        style={{ height: "0.82em" }}
      />
      <span className="sr-only">{phrases.join(" ")}</span>
    </span>
  );
}
