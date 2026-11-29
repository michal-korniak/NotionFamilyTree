import type { PeopleById, PhotoDetails } from '../types/person';
import { displayName } from './names';

export function newPhotoId(photos: Record<string, unknown>): string {
  let id: string;
  do id = `zdjecie-${Math.random().toString(36).slice(2, 8)}`; while (photos[id]);
  return id;
}

// People who are no longer in the tree drop out of a photo; a photo left with nobody on it goes to the trash on the next save.
export function peopleOnPhoto(photo: PhotoDetails | undefined, people: PeopleById): string[] {
  return (photo?.people ?? []).filter((id) => people.has(id));
}

// Positions of people no longer on the photo are dropped, so untagging someone also forgets where they stood.
export function positionsOnPhoto(photo: PhotoDetails | undefined, people: PeopleById): Record<string, string> {
  const onPhoto = peopleOnPhoto(photo, people);
  return Object.fromEntries(Object.entries(photo?.positions ?? {}).filter(([id, position]) => onPhoto.includes(id) && position.trim()));
}

export function photosOfPerson(photos: Record<string, PhotoDetails>, personId: string): string[] {
  return Object.entries(photos).filter(([, photo]) => photo.people.includes(personId)).map(([id]) => id);
}

// The Notion title: the caption when there is one, otherwise who is on the photo, so the Zdjęcia database stays readable.
export function photoTitle(photo: PhotoDetails | undefined, people: PeopleById): string {
  return photo?.caption?.trim() || peopleOnPhoto(photo, people).map((id) => displayName(people.get(id)!)).join(', ') || 'Zdjęcie';
}
