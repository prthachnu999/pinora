import React from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownPreviewProps {
  content: string;
  onCopy?: (text: string, label?: string) => void;
  className?: string;
}

function isSafeHref(url: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(url.trim());
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: inline code, markdown link, bold (** or __), strikethrough (~~), italic (* or _)
  const pattern =
    /(`[^`\n]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*|__([^_\n]+)__)|(~~([^~\n]+)~~)|(\*([^*\n]+)\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${partIdx++}`;
    if (match[1]) {
      // Inline code
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded-md bg-white/10 border border-white/10 text-sky-200 font-mono text-[0.9em]"
        >
          {match[1].slice(1, -1)}
        </code>
      );
    } else if (match[2]) {
      // Link
      const label = match[3];
      const href = match[4];
      if (isSafeHref(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-400 hover:text-sky-300 underline underline-offset-2 break-all"
          >
            {renderInline(label, `${key}-l`)}
          </a>
        );
      } else {
        nodes.push(match[0]);
      }
    } else if (match[5]) {
      // Bold
      const boldText = match[6] ?? match[7] ?? '';
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {renderInline(boldText, `${key}-b`)}
        </strong>
      );
    } else if (match[8]) {
      // Strikethrough
      nodes.push(
        <del key={key} className="text-zinc-500 line-through">
          {renderInline(match[9], `${key}-s`)}
        </del>
      );
    } else if (match[10]) {
      // Italic
      nodes.push(
        <em key={key} className="italic text-zinc-100">
          {renderInline(match[11], `${key}-i`)}
        </em>
      );
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  content,
  onCopy,
  className = '',
}) => {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];

  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+-]*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      const codeText = codeLines.join('\n');
      const k = blockKey++;
      blocks.push(
        <div
          key={`code-${k}`}
          className="rounded-xl bg-black/55 border border-white/10 overflow-hidden my-3"
        >
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10 bg-white/[0.03] text-[11px] text-zinc-400">
            <span className="font-mono uppercase tracking-wider">{lang || 'code'}</span>
            {onCopy && (
              <button
                type="button"
                onClick={() => onCopy(codeText, lang ? `คัดลอกโค้ด ${lang} แล้ว` : 'คัดลอกโค้ดแล้ว')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.07] hover:bg-white/15 text-zinc-200 transition-colors"
              >
                <Copy className="w-3 h-3" /> คัดลอก
              </button>
            )}
          </div>
          <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-relaxed font-mono text-zinc-200">
            <code>{codeText}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="border-white/10 my-5" />);
      i += 1;
      continue;
    }

    // Headings (# to ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].replace(/\s+#+\s*$/, '');
      const k = blockKey++;
      const headingClasses: Record<number, string> = {
        1: 'text-[21px] sm:text-[23px] font-bold text-white mt-5 mb-2.5 pb-2 border-b border-white/10 leading-snug',
        2: 'text-[17.5px] sm:text-[19px] font-bold text-white mt-5 mb-2 leading-snug',
        3: 'text-[15.5px] sm:text-[16.5px] font-bold text-zinc-100 mt-4 mb-1.5 leading-snug',
        4: 'text-[14.5px] font-semibold text-zinc-100 mt-3.5 mb-1',
        5: 'text-[13.5px] font-semibold text-zinc-200 mt-3 mb-1',
        6: 'text-[12.5px] font-semibold text-zinc-300 mt-2.5 mb-1 uppercase tracking-wide',
      };
      blocks.push(
        <div key={`h-${k}`} className={headingClasses[level]}>
          {renderInline(text, `h-${k}`)}
        </div>
      );
      i += 1;
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const k = blockKey++;
      blocks.push(
        <div
          key={`tbl-${k}`}
          className="my-3.5 overflow-x-auto rounded-xl border border-white/10"
        >
          <table className="w-full text-left border-collapse text-[13px]">
            <thead className="bg-white/[0.06] text-white">
              <tr>
                {headers.map((h, ci) => (
                  <th
                    key={ci}
                    className="px-3.5 py-2 font-semibold border-b border-white/10 whitespace-nowrap"
                  >
                    {renderInline(h, `th-${k}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.07]">
              {rows.map((row, ri) => (
                <tr key={ri} className="hover:bg-white/[0.02]">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3.5 py-2 text-zinc-200 align-top">
                      {renderInline(row[ci] || '', `td-${k}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const k = blockKey++;
      blocks.push(
        <blockquote
          key={`bq-${k}`}
          className="my-3 pl-4 pr-3 py-2 border-l-[3px] border-sky-400/60 bg-sky-500/[0.06] rounded-r-xl text-[13.5px] text-zinc-200 space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi} className="leading-relaxed">
              {renderInline(ql, `bq-${k}-${qi}`)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list & Task list (- [ ] / - [x] / - / * / +)
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: { indent: number; task?: boolean; text: string }[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)[-*+]\s+(.*)$/);
        if (!m) break;
        const indent = Math.floor(m[1].length / 2);
        const body = m[2];
        const taskMatch = body.match(/^\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          items.push({
            indent,
            task: taskMatch[1].toLowerCase() === 'x',
            text: taskMatch[2],
          });
        } else {
          items.push({ indent, text: body });
        }
        i += 1;
      }
      const k = blockKey++;
      blocks.push(
        <ul key={`ul-${k}`} className="my-2.5 space-y-1.5 text-[14px] text-zinc-200 leading-relaxed">
          {items.map((it, idx) => (
            <li
              key={idx}
              style={{ marginLeft: `${Math.min(it.indent, 4) * 18}px` }}
              className="flex items-start gap-2.5"
            >
              {it.task !== undefined ? (
                <span
                  aria-hidden="true"
                  className={`mt-[3px] w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    it.task
                      ? 'bg-sky-500 border-sky-400 text-zinc-950'
                      : 'border-sky-400/60 bg-transparent'
                  }`}
                >
                  {it.task && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className="mt-[9px] w-1.5 h-1.5 rounded-full bg-zinc-400 shrink-0"
                />
              )}
              <span className={it.task ? 'text-zinc-400 line-through' : 'text-zinc-200'}>
                {renderInline(it.text, `li-${k}-${idx}`)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: { indent: number; num: string; text: string }[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)(\d+)[.)]\s+(.*)$/);
        if (!m) break;
        items.push({
          indent: Math.floor(m[1].length / 2),
          num: m[2],
          text: m[3],
        });
        i += 1;
      }
      const k = blockKey++;
      blocks.push(
        <ol key={`ol-${k}`} className="my-2.5 space-y-1.5 text-[14px] text-zinc-200 leading-relaxed">
          {items.map((it, idx) => (
            <li
              key={idx}
              style={{ marginLeft: `${Math.min(it.indent, 4) * 18}px` }}
              className="flex items-start gap-2"
            >
              <span className="text-zinc-400 font-semibold tabular-nums shrink-0 min-w-[1.25rem]">
                {it.num}.
              </span>
              <span>{renderInline(it.text, `ol-${k}-${idx}`)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph (group consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^#{1,6}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    const k = blockKey++;
    blocks.push(
      <p key={`p-${k}`} className="my-2 text-[14px] text-zinc-200 leading-relaxed whitespace-pre-wrap">
        {renderInline(paraLines.join('\n'), `p-${k}`)}
      </p>
    );
  }

  return <div className={`text-left break-words ${className}`}>{blocks}</div>;
};
