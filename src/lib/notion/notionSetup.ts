import type { NotionLink } from '../../types/person';
import { NotionClient } from './notionClient';
import { thumbnailColumn } from './notionPhotos';
import { DATE_PRECISION_OPTIONS, GRAVES, NOTION_FIELDS_VERSION, PEOPLE, PHOTOS, UNIONS } from './notionMapping';

const richText = { rich_text: {} };
const files = { files: {} };
const date = { date: {} };
const precision = { select: { options: DATE_PRECISION_OPTIONS.map((name) => ({ name })) } };
const select = (names: string[]) => ({ select: { options: names.map((name) => ({ name })) } });
const twoWayRelation = (dataSourceId: string) => ({ relation: { data_source_id: dataSourceId, type: 'dual_property', dual_property: {} } });

// Notion names the far side of a new two-way relation itself ("Related to …"), so it is found by what it mirrors and given the name the import expects.
async function renameMirror(client: NotionClient, dataSourceId: string, targetDataSourceId: string, mirrorOf: string, name: string) {
  const schema = await client.retrieveDataSourceSchema(dataSourceId);
  const mirror = Object.values(schema).find((property) => property.type === 'relation' && property.relation?.data_source_id === targetDataSourceId && property.relation.dual_property?.synced_property_name === mirrorOf);
  if (!mirror) throw new Error(`Notion nie utworzył drugiej strony relacji „${mirrorOf}”.`);
  if (mirror.name !== name) await client.updateDataSource(dataSourceId, { [mirror.id]: { name } });
}

// Creates the Osoby, Związki, Groby and Zdjęcia databases on the given page, laid out like the imported "Drzewo" workspace, and returns a link to them
// that has nothing in it yet: the first save then sends the whole tree.
export async function createNotionDatabases(token: string, parentPageId: string, onProgress?: (message: string) => void): Promise<NotionLink> {
  const client = new NotionClient(token);
  onProgress?.('Sprawdzanie strony…');
  const existing = await client.listChildDatabases(parentPageId);
  const taken = existing.find((database) => ['Osoby', 'Związki', 'Groby', 'Zdjęcia'].includes(database.title.trim()));
  if (taken) throw new Error(`Na tej stronie jest już baza „${taken.title.trim()}”. Wybierz pustą stronę albo zaimportuj to drzewo z Notion.`);

  onProgress?.('Tworzenie bazy Osoby…');
  const people = await client.createDatabase(parentPageId, 'Osoby', {
    [PEOPLE.name]: { title: {} },
    [PEOPLE.honorific]: richText,
    [PEOPLE.givenNames]: richText,
    [PEOPLE.birthSurname]: richText,
    [PEOPLE.marriedSurname]: richText,
    [PEOPLE.gender]: select(['Mężczyzna', 'Kobieta']),
    [PEOPLE.birthDate]: date,
    [PEOPLE.birthPrecision]: precision,
    [PEOPLE.birthPlace]: richText,
    [PEOPLE.deathDate]: date,
    [PEOPLE.deathPrecision]: precision,
    [PEOPLE.deathPlace]: richText,
    [PEOPLE.notes]: richText,
    [PEOPLE.externalId]: richText,
  });
  onProgress?.('Tworzenie relacji rodziców…');
  await client.updateDataSource(people.dataSourceId, { [PEOPLE.father]: twoWayRelation(people.dataSourceId), [PEOPLE.mother]: twoWayRelation(people.dataSourceId) });
  await renameMirror(client, people.dataSourceId, people.dataSourceId, PEOPLE.father, PEOPLE.childrenA);
  await renameMirror(client, people.dataSourceId, people.dataSourceId, PEOPLE.mother, PEOPLE.childrenB);

  onProgress?.('Tworzenie bazy Związki…');
  const unions = await client.createDatabase(parentPageId, 'Związki', {
    [UNIONS.title]: { title: {} },
    [UNIONS.partners]: twoWayRelation(people.dataSourceId),
    [UNIONS.kind]: select(['Małżeństwo', 'Narzeczeństwo', 'Nieformalny']),
    [UNIONS.date]: date,
    [UNIONS.datePrecision]: precision,
    [UNIONS.place]: richText,
    [UNIONS.ending]: select(['Rozwód', 'Śmierć']),
    [UNIONS.notes]: richText,
  });
  await renameMirror(client, people.dataSourceId, unions.dataSourceId, UNIONS.partners, PEOPLE.unions);

  onProgress?.('Tworzenie bazy Groby…');
  const graves = await client.createDatabase(parentPageId, 'Groby', {
    [GRAVES.title]: { title: {} },
    [GRAVES.cemetery]: richText,
    [GRAVES.info]: richText,
    [GRAVES.photos]: files,
    [thumbnailColumn(GRAVES.photos)]: files,
    [GRAVES.buried]: twoWayRelation(people.dataSourceId),
  });
  await renameMirror(client, people.dataSourceId, graves.dataSourceId, GRAVES.buried, PEOPLE.grave);

  onProgress?.('Tworzenie bazy Zdjęcia…');
  const photos = await client.createDatabase(parentPageId, 'Zdjęcia', {
    [PHOTOS.title]: { title: {} },
    [PHOTOS.caption]: richText,
    [PHOTOS.positions]: richText,
    [PHOTOS.file]: files,
    [thumbnailColumn(PHOTOS.file)]: files,
    [PHOTOS.people]: twoWayRelation(people.dataSourceId),
  });
  await renameMirror(client, people.dataSourceId, photos.dataSourceId, PHOTOS.people, PEOPLE.photoPages);

  return { databaseId: people.databaseId, dataSourceId: people.dataSourceId, unionsDataSourceId: unions.dataSourceId, gravesDataSourceId: graves.dataSourceId, photosDataSourceId: photos.dataSourceId, title: 'Osoby', pageIds: {}, externalIds: {}, unions: {}, graves: {}, photoPages: {}, photos: {}, baseline: [], syncedAt: new Date().toISOString(), fieldsVersion: NOTION_FIELDS_VERSION, dateColumns: 'date' };
}

// For a tree imported before the Zdjęcia database existed: adds it on the page that holds Osoby, related to Osoby through "Na zdjęciach".
// Only the structure is created; photos already in the Osoby."Zdjęcie" column stay where they are.
export async function createPhotosDatabase(token: string, link: NotionLink): Promise<string> {
  const client = new NotionClient(token);
  const parentPageId = await client.retrieveDatabaseParentPage(link.databaseId);
  if (!parentPageId) throw new Error('Baza Osoby nie leży bezpośrednio na stronie, więc nie wiadomo, gdzie utworzyć bazę Zdjęcia.');
  const existing = await client.listChildDatabases(parentPageId);
  if (existing.some((database) => database.title.trim() === 'Zdjęcia')) throw new Error('Na tej stronie jest już baza „Zdjęcia”. Połącz ją z bazą Osoby relacją „Na zdjęciach” (druga strona: „Osoby”) i odśwież drzewo.');
  const photos = await client.createDatabase(parentPageId, 'Zdjęcia', {
    [PHOTOS.title]: { title: {} },
    [PHOTOS.caption]: richText,
    [PHOTOS.positions]: richText,
    [PHOTOS.file]: files,
    [thumbnailColumn(PHOTOS.file)]: files,
    [PHOTOS.people]: twoWayRelation(link.dataSourceId),
  });
  await renameMirror(client, link.dataSourceId, photos.dataSourceId, PHOTOS.people, PEOPLE.photoPages);
  return photos.dataSourceId;
}
