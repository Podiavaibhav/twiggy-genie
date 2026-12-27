"use client";

import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";

/**
 * Renders Genie replies as clean, styled Markdown in the Twiggy theme:
 * proper bold text, lists, headings, tables and inline code — never raw
 * asterisks or pipe tables. Raw HTML is not allowed.
 */
const components: Components = {
  p: ({ children }) => <p className="text-[13.5px] leading-relaxed text-cream/90">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-cream">{children}</strong>,
  em: ({ children }) => <em className="font-medium not-italic text-cream">{children}</em>,
  del: ({ children }) => <del className="text-muted line-through">{children}</del>,
  h1: ({ children }) => (
    <h3 className="font-editorial text-2xl leading-tight text-cream first:mt-0">{children}</h3>
  ),
  h2: ({ children }) => (
    <h4 className="font-editorial text-xl leading-snug text-cream first:mt-0">{children}</h4>
  ),
  h3: ({ children }) => (
    <h5 className="font-editorial text-lg leading-snug text-cream first:mt-0">{children}</h5>
  ),
  h4: ({ children }) => (
    <h6 className="tg-eyebrow !text-[10.5px] text-accent first:mt-0">{children}</h6>
  ),
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1.5 pl-5 marker:text-accent">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-accent">
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="pl-0.5 text-[13.5px] leading-relaxed text-cream/90 [&>p]:inline">{children}</li>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-border-strong pl-3 text-[13.5px] leading-relaxed text-muted-strong">
      {children}
    </blockquote>
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="tg-link break-words underline decoration-accent/60 underline-offset-2"
    >
      {children}
    </a>
  ),
  hr: () => <hr className="my-3 border-border" />,
  code: ({ children, className }) => (
    <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[12px] text-accent">
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="tg-scroll-thin my-2 overflow-x-auto rounded-lg border border-border bg-black/30 p-3 font-mono text-xs leading-relaxed text-cream/85 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-cream/85">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="tg-scroll-thin my-3 overflow-x-auto rounded-xl border border-border bg-black/20">
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-white/[0.03]">{children}</thead>,
  th: ({ children }) => (
    <th className="whitespace-nowrap border-b border-border px-3 py-2 text-xs font-medium text-muted-strong">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-border/60 px-3 py-2 align-top text-[12.5px] leading-snug text-cream/90">
      {children}
    </td>
  ),
  tr: ({ children }) => <tr className="last:[&>td]:border-b-0">{children}</tr>,
};

export const GenieMarkdown = React.memo(function GenieMarkdown({ text }: { text: string }) {
  return (
    <div className="min-w-0 space-y-2 break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
