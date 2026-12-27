import { type TextRange, matchRanges } from '@/lib/search/textSearch';

interface HighlightedTextProps {
  text: string;
  /** What was typed; its words are drawn stronger where they sit in `text`. */
  query: string;
  className?: string;
}

/** A search result's text with the typed words picked out. */
export function HighlightedText({ text, query, className }: HighlightedTextProps) {
  const ranges: TextRange[] = matchRanges(text, query);
  if (ranges.length === 0) return <span className={className}>{text}</span>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark key={start} className="text-primary bg-transparent font-semibold">
        {text.slice(start, end)}
      </mark>
    );
    at = end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <span className={className}>{parts}</span>;
}
