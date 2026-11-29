// Moves photos from the per-person Osoby."Zdjęcie" column into the Zdjęcia database: one Zdjęcia page per file, related to its person,
// with the thumbnail from "Zdjęcie (miniatura)" when there is one. Creates the Zdjęcia database next to Osoby when it is missing.
// Nothing is removed: the old column stays as it is until it is cleared by hand. A photo already moved (same person, same file name) is
// skipped, so the script can be run again after a failure.
//
// Usage (PowerShell):  $env:NOTION_TOKEN = 'ntn_…'; node scripts/migrate-photos.mjs <link to Drzewo or Osoby> [--apply]
// Without --apply it only reads and reports what it would do.

const API = process.env.NOTION_API ?? 'https://api.notion.com/v1';
const NOTION_VERSION = '2025-09-03';
const MIN_INTERVAL_MS = 350;

const PEOPLE = { name: 'Imię i nazwisko', photos: 'Zdjęcie', photoThumbs: 'Zdjęcie (miniatura)', photoPages: 'Na zdjęciach' };
const PHOTOS = { title: 'Nazwa', caption: 'Opis', positions: 'Kto gdzie', file: 'Plik', fileThumb: 'Plik (miniatura)', people: 'Osoby' };
const THUMB_PREFIX = 'min_';

const token = process.env.NOTION_TOKEN;
const [input, ...flags] = process.argv.slice(2);
const apply = flags.includes('--apply');
if (!token || !input) { console.error('Ustaw NOTION_TOKEN i podaj link do strony Drzewo albo bazy Osoby.'); process.exit(1); }

let last = 0;
async function notion(method, path, body) {
  for (let attempt = 1; ; attempt++) {
    const wait = MIN_INTERVAL_MS - (Date.now() - last);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    last = Date.now();
    const isForm = body instanceof FormData;
    const response = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Notion-Version': NOTION_VERSION, ...(isForm ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
    if ((response.status === 429 || response.status >= 500) && attempt < 5) { await new Promise((resolve) => setTimeout(resolve, 1000 * attempt)); continue; }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${payload.code ?? ''} ${payload.message ?? ''}`);
    return payload;
  }
}

function parseId(text) {
  const clean = text.trim().split(/[?#]/)[0];
  const dashed = clean.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (dashed) return dashed[0].toLowerCase();
  const hex = [...clean.matchAll(/[0-9a-f]{32}/gi)].at(-1)?.[0]?.toLowerCase();
  if (!hex) throw new Error('Nie rozpoznano identyfikatora w linku.');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function childDatabases(pageId) {
  const found = [];
  let cursor;
  do {
    const list = await notion('GET', `/blocks/${pageId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
    found.push(...list.results.filter((block) => block.type === 'child_database').map((block) => ({ id: block.id, title: block.child_database.title.trim() })));
    cursor = list.has_more ? list.next_cursor : undefined;
  } while (cursor);
  return found;
}

async function locatePeople(id) {
  try {
    return await notion('GET', `/databases/${id}`);
  } catch {
    const people = (await childDatabases(id)).find((database) => database.title === 'Osoby');
    if (!people) throw new Error('Na tej stronie nie ma bazy Osoby.');
    return notion('GET', `/databases/${people.id}`);
  }
}

async function queryAll(dataSourceId) {
  const pages = [];
  let cursor;
  do {
    const list = await notion('POST', `/data_sources/${dataSourceId}/query`, { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    pages.push(...list.results.filter((result) => result.object === 'page'));
    cursor = list.has_more ? list.next_cursor : undefined;
  } while (cursor);
  return pages;
}

const filesOf = (page, property) => (page.properties[property]?.type === 'files' ? page.properties[property].files : []);
const titleOf = (page, property) => page.properties[property]?.title?.map((part) => part.plain_text).join('').trim() || 'Bez imienia';
const relationOf = (page, property) => (page.properties[property]?.type === 'relation' ? page.properties[property].relation.map((item) => item.id) : []);

async function createPhotosDatabase(peopleDatabase, peopleDataSourceId) {
  const parentPageId = peopleDatabase.parent?.type === 'page_id' ? peopleDatabase.parent.page_id : undefined;
  if (!parentPageId) throw new Error('Baza Osoby nie leży bezpośrednio na stronie.');
  if ((await childDatabases(parentPageId)).some((database) => database.title === 'Zdjęcia')) throw new Error('Na stronie jest już baza „Zdjęcia”, ale bez relacji „Na zdjęciach” w Osobach. Połącz je ręcznie albo zmień nazwę tamtej bazy.');
  const database = await notion('POST', '/databases', { parent: { type: 'page_id', page_id: parentPageId }, title: [{ type: 'text', text: { content: 'Zdjęcia' } }], initial_data_source: { properties: { [PHOTOS.title]: { title: {} }, [PHOTOS.caption]: { rich_text: {} }, [PHOTOS.positions]: { rich_text: {} }, [PHOTOS.file]: { files: {} }, [PHOTOS.fileThumb]: { files: {} }, [PHOTOS.people]: { relation: { data_source_id: peopleDataSourceId, type: 'dual_property', dual_property: {} } } } } });
  const photosDataSourceId = database.data_sources?.[0]?.id ?? database.data_source?.id ?? (await notion('GET', `/databases/${database.id}`)).data_sources[0].id;
  const schema = (await notion('GET', `/data_sources/${peopleDataSourceId}`)).properties;
  const mirror = Object.values(schema).find((property) => property.type === 'relation' && property.relation?.data_source_id === photosDataSourceId && property.relation.dual_property?.synced_property_name === PHOTOS.people);
  if (!mirror) throw new Error('Notion nie utworzył drugiej strony relacji „Osoby”.');
  if (mirror.name !== PEOPLE.photoPages) await notion('PATCH', `/data_sources/${peopleDataSourceId}`, { properties: { [mirror.id]: { name: PEOPLE.photoPages } } });
  return photosDataSourceId;
}

// A Notion-hosted file can only be attached to another page by uploading it again; an external link is simply referenced.
async function reattach(file) {
  if (file.type === 'external') return { name: file.name, type: 'external', external: { url: file.external.url } };
  const response = await fetch(file.file.url);
  if (!response.ok) throw new Error(`Nie udało się pobrać ${file.name} (${response.status}).`);
  const blob = await response.blob();
  const upload = await notion('POST', '/file_uploads', { mode: 'single_part', filename: file.name, content_type: blob.type || 'image/jpeg' });
  const form = new FormData();
  form.append('file', blob, file.name);
  await notion('POST', `/file_uploads/${upload.id}/send`, form);
  return { name: file.name, type: 'file_upload', file_upload: { id: upload.id } };
}

const peopleDatabase = await locatePeople(parseId(input));
const peopleDataSourceId = peopleDatabase.data_sources[0].id;
const schema = (await notion('GET', `/data_sources/${peopleDataSourceId}`)).properties;
if (!schema[PEOPLE.photos]) { console.log(`Baza Osoby nie ma kolumny „${PEOPLE.photos}”, nie ma czego przenosić.`); process.exit(0); }
let photosDataSourceId = schema[PEOPLE.photoPages]?.relation?.data_source_id;

const people = await queryAll(peopleDataSourceId);
const withPhotos = people.filter((page) => filesOf(page, PEOPLE.photos).length);
const alreadyMoved = new Set();
if (photosDataSourceId) for (const page of await queryAll(photosDataSourceId)) for (const personPageId of relationOf(page, PHOTOS.people)) for (const file of filesOf(page, PHOTOS.file)) alreadyMoved.add(`${personPageId}|${file.name}`);

const todo = withPhotos.flatMap((page) => filesOf(page, PEOPLE.photos).filter((file) => !alreadyMoved.has(`${page.id}|${file.name}`)).map((file) => ({ page, file, thumb: filesOf(page, PEOPLE.photoThumbs).find((candidate) => candidate.name === THUMB_PREFIX + file.name) })));
const skipped = withPhotos.reduce((sum, page) => sum + filesOf(page, PEOPLE.photos).length, 0) - todo.length;

console.log(`Osoby: ${people.length}, ze zdjęciami: ${withPhotos.length}. Do przeniesienia: ${todo.length}, już przeniesione: ${skipped}.`);
console.log(photosDataSourceId ? 'Baza Zdjęcia istnieje.' : 'Baza Zdjęcia zostanie utworzona obok bazy Osoby.');
for (const { page, file, thumb } of todo) console.log(`  ${titleOf(page, PEOPLE.name)}: ${file.name}${thumb ? ' (z miniaturą)' : ''}${file.type === 'external' ? ' [link zewnętrzny]' : ''}`);
if (!apply) { console.log('\nTo była próba na sucho. Uruchom z --apply, aby zapisać zmiany w Notion.'); process.exit(0); }

if (!photosDataSourceId) { photosDataSourceId = await createPhotosDatabase(peopleDatabase, peopleDataSourceId); console.log('Utworzono bazę Zdjęcia.'); }
let done = 0;
const failures = [];
for (const { page, file, thumb } of todo) {
  const label = `${titleOf(page, PEOPLE.name)}: ${file.name}`;
  try {
    // The links from the first read expire after an hour, so each person's files are read again right before copying.
    const fresh = await notion('GET', `/pages/${page.id}`);
    const freshFile = filesOf(fresh, PEOPLE.photos).find((candidate) => candidate.name === file.name);
    if (!freshFile) { console.log(`  pominięto (już nie ma w Notion): ${label}`); continue; }
    const freshThumb = thumb && filesOf(fresh, PEOPLE.photoThumbs).find((candidate) => candidate.name === thumb.name);
    const properties = { [PHOTOS.title]: { title: [{ type: 'text', text: { content: titleOf(page, PEOPLE.name) } }] }, [PHOTOS.people]: { relation: [{ id: page.id }] }, [PHOTOS.file]: { files: [await reattach(freshFile)] } };
    if (freshThumb) properties[PHOTOS.fileThumb] = { files: [await reattach(freshThumb)] };
    await notion('POST', '/pages', { parent: { type: 'data_source_id', data_source_id: photosDataSourceId }, properties });
    console.log(`  ✓ ${label} (${++done}/${todo.length})`);
  } catch (error) {
    failures.push(label);
    console.log(`  ✗ ${label}: ${error.message}`);
  }
}
console.log(`\nPrzeniesiono: ${done}, błędy: ${failures.length}. Kolumna „${PEOPLE.photos}” w Osobach została bez zmian.`);
if (failures.length) { console.log('Uruchom skrypt ponownie, aby spróbować jeszcze raz (przeniesione zdjęcia zostaną pominięte).'); process.exit(1); }
