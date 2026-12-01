"use client";

import Link from "next/link";
import type { ReactNode } from "react";

/**
 * A deliberately small Markdown renderer for assistant replies: paragraphs, "-" bullets, **bold**,
 * `code`, pipe tables and links. Links work only for in-app paths (/app/...); anything else renders
 * as plain text. No HTML is ever interpreted.
 */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1] !== undefined) {
      const href = m[2];
      out.push(
        /^\/app\/[A-Za-z0-9/_?=&%.-]*$/.test(href) ? (
          <Link key={k} href={href} className="font-medium text-brand-dark underline-offset-2 hover:underline">
            {m[1]}
          </Link>
        ) : (
          m[1]
        ),
      );
    } else if (m[3] !== undefined) out.push(<strong key={k}>{m[3]}</strong>);
    else out.push(<code key={k} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{m[4]}</code>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function AssistantMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|?\s*:?-{2,}/.test(lines[i])) rows.push(cellsOf(lines[i]));
        i++;
      }
      const [head, ...body] = rows;
      if (!head) continue;
      blocks.push(
        <div key={`t${i}`} className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>{head.map((c, j) => <th key={j} className="border-b px-1.5 py-1 text-left font-semibold">{inline(c, `h${i}-${j}`)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k}>{r.map((c, j) => <td key={j} className={`border-b px-1.5 py-1 ${/^[-\d,.()% ]+$/.test(c) ? "text-right tabular-nums" : ""}`}>{inline(c, `c${i}-${k}-${j}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*] /, ""));
      blocks.push(<ul key={`u${i}`} className="list-disc space-y-0.5 pl-5">{items.map((it, j) => <li key={j}>{inline(it, `l${i}-${j}`)}</li>)}</ul>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(\||[-*] )/.test(lines[i])) para.push(lines[i++].replace(/^#+\s*/, ""));
    blocks.push(<p key={`p${i}`}>{inline(para.join(" "), `p${i}`)}</p>);
  }
  return <div className="flex flex-col gap-2 leading-relaxed">{blocks}</div>;
}
