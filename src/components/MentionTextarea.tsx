import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { PeopleById } from '../types/person';
import { searchPeople } from '../lib/search';
import { displayName } from '../lib/names';
import { formatLifeYears } from '../lib/dates';
import { mentionToken } from '../lib/mentions';

const SUGGESTION_LIMIT = 6;
// "@" opens suggestions at the start of a word (or after an opening bracket or quote); the query may span a few words of a name.
const QUERY_BEFORE_CARET = /(?:^|[\s(„"'])@([^\s@[\]()][^@[\]()\n]{0,40})?$/u;

interface Query {
  start: number;
  text: string;
}

function queryAt(value: string, caret: number): Query | null {
  const match = QUERY_BEFORE_CARET.exec(value.slice(0, caret));
  if (!match) return null;
  const text = match[1] ?? '';
  return { start: caret - text.length - 1, text };
}

const LIST_WIDTH = 256;
const MIRRORED_STYLES = ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'tabSize'] as const;

// A textarea does not expose where a character is drawn, so an invisible copy with the same text metrics lays the text out up to it.
function caretOffset(textarea: HTMLTextAreaElement, index: number): { top: number; left: number; lineHeight: number } {
  const style = getComputedStyle(textarea);
  const mirror = document.createElement('div');
  for (const name of MIRRORED_STYLES) mirror.style[name] = style[name];
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', top: '0', left: '-9999px', borderStyle: 'solid' });
  mirror.textContent = textarea.value.slice(0, index);
  const marker = document.createElement('span');
  marker.textContent = '​';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const lineHeight = marker.offsetHeight || parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const offset = { top: textarea.offsetTop + marker.offsetTop - textarea.scrollTop, left: textarea.offsetLeft + marker.offsetLeft - textarea.scrollLeft, lineHeight };
  mirror.remove();
  return offset;
}

export function MentionTextarea({ value, onChange, people, excludeId, className, rows }: { value: string; onChange: (value: string) => void; people: PeopleById; excludeId: string; className: string; rows: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<Query | null>(null);
  const [active, setActive] = useState(0);
  const suggestions = useMemo(() => (query?.text.trim() ? searchPeople(people, query.text, SUGGESTION_LIMIT, new Set([excludeId])) : []), [people, query, excludeId]);
  const open = query !== null && suggestions.length > 0;
  const listRef = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [scrolled, setScrolled] = useState(0);
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!open || !textarea || !query) { setPosition(null); return; }
    const caret = caretOffset(textarea, query.start);
    const maxLeft = textarea.offsetLeft + textarea.offsetWidth - Math.min(LIST_WIDTH, textarea.offsetWidth);
    setPosition({ top: caret.top + caret.lineHeight + 4, left: Math.max(textarea.offsetLeft, Math.min(caret.left, maxLeft)) });
  }, [open, query, value, scrolled]);
  // The list may open past the bottom of the scrolling drawer.
  useEffect(() => { if (position) listRef.current?.scrollIntoView({ block: 'nearest' }); }, [position]);

  const track = (element: HTMLTextAreaElement) => {
    const next = element.selectionStart === element.selectionEnd ? queryAt(element.value, element.selectionStart) : null;
    setQuery((current) => (current?.start === next?.start && current?.text === next?.text ? current : next));
    setActive(0);
  };

  const pick = (personId: string) => {
    const person = people.get(personId);
    if (!person || !query) return;
    const end = query.start + 1 + query.text.length;
    const after = value.slice(end);
    const token = mentionToken(displayName(person), person.id) + (/^[\s.,;:!?)”"']/.test(after) ? '' : ' ');
    onChange(value.slice(0, query.start) + token + after);
    setQuery(null);
    const caret = query.start + token.length;
    requestAnimationFrame(() => { ref.current?.focus(); ref.current?.setSelectionRange(caret, caret); });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      pick(suggestions[active]!.id);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setQuery(null);
    }
  };

  return (
    <div>
      <div className="relative">
        <textarea ref={ref} value={value} rows={rows} className={className} onChange={(e) => { onChange(e.target.value); track(e.target); }} onSelect={(e) => track(e.currentTarget)} onKeyDown={onKeyDown} onBlur={() => setQuery(null)} onScroll={() => { if (open) setScrolled((n) => n + 1); }} aria-autocomplete="list" aria-expanded={open} />
        {open && (
          <ul ref={listRef} role="listbox" style={{ top: position?.top ?? 0, left: position?.left ?? 0, width: LIST_WIDTH, maxWidth: '100%', visibility: position ? 'visible' : 'hidden' }} className="absolute z-20 overflow-hidden rounded-md border border-zinc-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
            {suggestions.map((person, index) => (
              // mousedown, not click: the textarea's blur would otherwise close the list first.
              <li key={person.id} role="option" aria-selected={index === active} onMouseDown={(e) => { e.preventDefault(); pick(person.id); }} onMouseEnter={() => setActive(index)} className={`flex cursor-pointer items-baseline justify-between gap-2 px-2.5 py-1.5 text-sm ${index === active ? 'bg-zinc-100 dark:bg-zinc-800' : ''}`}>
                <span className="truncate">{displayName(person)}</span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-500">{formatLifeYears(person)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-1 text-[11px] text-zinc-500">Wpisz @ i nazwisko, żeby oznaczyć inną osobę — wzmianka pojawi się w jej profilu.</p>
    </div>
  );
}
