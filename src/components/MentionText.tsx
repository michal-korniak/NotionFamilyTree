import type { PeopleById } from '../types/person';
import { splitMentions } from '../lib/mentions';
import { displayName } from '../lib/names';
import { LinkedText } from './LinkedText';

export function MentionText({ text, people, onSelect }: { text: string; people: PeopleById; onSelect: (id: string) => void }) {
  return (
    <>
      {splitMentions(text).map((segment, index) => {
        if (segment.kind === 'text') return <LinkedText key={index} text={segment.text} />;
        const person = people.get(segment.personId);
        // Someone removed from the tree keeps the name the author wrote, without a link.
        if (!person) return <span key={index}>{segment.label}</span>;
        return <button key={index} type="button" onClick={() => onSelect(person.id)} title={displayName(person)} className="rounded-sm bg-sky-50 px-0.5 font-medium text-sky-800 hover:bg-sky-100 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-900/60">@{segment.label}</button>;
      })}
    </>
  );
}
