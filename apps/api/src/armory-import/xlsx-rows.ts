import JSZip from 'jszip';
import { PassThrough } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

/**
 * Reads an .xlsx row by row with memory that does not depend on how large a sheet is. The general libraries either load
 * the whole workbook or buffer far ahead of a slow consumer; the armory's file has a sheet formatted down to a million
 * empty rows, and both ran a 512 MB server out of memory. This reads only what the import needs: the sheet names, the
 * text of the cells, and their row and column numbers. Formatting, formulas (their cached value is read), dates as such
 * and everything else are ignored.
 */

/** A sheet row that has at least one value: column number (1-based) to the cell's text. */
export type XlsxRow = { number: number; cells: Map<number, string> };
export type XlsxSheet = { name: string; rows: () => AsyncGenerator<XlsxRow> };

/** Parts that have to be held whole. A real workbook's are a few tens of KB. */
const MAX_INDEX_BYTES = 20 * 1024 * 1024;
/** A single row larger than this is not a spreadsheet anyone typed. */
const MAX_ROW_CHARS = 4 * 1024 * 1024;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_all, code: string) => {
    if (code[0] !== '#') return ENTITIES[code] ?? '';
    const point = code[1] === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(point) && point <= 0x10ffff ? String.fromCodePoint(point) : '';
  });
}

const attribute = (tag: string, name: string): string | null => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** The text of every `<t>` in a fragment (a shared or inline string may be split into runs). Phonetic guides are left out. */
function textRuns(xml: string): string {
  let out = '';
  for (const m of xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1] ?? '';
  return decodeXml(out);
}

function columnOf(reference: string): number {
  let column = 0;
  for (const ch of reference) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    column = column * 26 + (code - 64);
  }
  return column;
}

function cellsOf(inner: string, shared: readonly string[]): Map<number, string> {
  const cells = new Map<number, string>();
  let last = 0;
  for (const m of inner.matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const tag = m[1] ?? '';
    const reference = attribute(tag, 'r');
    const column = reference ? columnOf(reference) : last + 1;
    last = column;
    const body = m[2];
    if (!body) continue;
    const type = attribute(tag, 't');
    let value: string;
    if (type === 'inlineStr') value = textRuns(body);
    else {
      const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      if (raw === undefined) continue;
      if (type === 's') value = shared[Number(raw)] ?? '';
      else if (type === 'str' || type === 'e') value = decodeXml(raw);
      else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
      // A number: written out plainly, so 8.501006E6 reads as the personal number it is.
      else value = Number.isFinite(Number(raw)) ? String(Number(raw)) : decodeXml(raw);
    }
    const text = value.trim();
    if (text) cells.set(column, text);
  }
  return cells;
}

async function* rowsOf(entry: JSZip.JSZipObject, shared: readonly string[]): AsyncGenerator<XlsxRow> {
  // JSZip's stream pauses when this one is full, so only a chunk or two is ever unpacked ahead of the reading.
  const source = entry.nodeStream();
  const stream = new PassThrough();
  source.on('error', (e: Error) => stream.destroy(e));
  source.pipe(stream);
  const decoder = new StringDecoder('utf8');
  let pending = '';
  let counted = 0;
  try {
    for await (const chunk of stream) {
      pending += decoder.write(chunk as Buffer);
      let at = 0;
      for (;;) {
        const start = pending.indexOf('<row', at);
        if (start === -1) {
          // Keep a tail in case the chunk ended inside "<row".
          at = Math.max(at, pending.length - 4);
          break;
        }
        const tagEnd = pending.indexOf('>', start);
        if (tagEnd === -1) {
          at = start;
          break;
        }
        const tag = pending.slice(start + 4, tagEnd);
        // `<rowBreaks>` and the like are not rows.
        if (tag && !/^[\s/]/.test(tag)) {
          at = tagEnd + 1;
          continue;
        }
        if (tag.endsWith('/')) {
          counted = Number(attribute(tag, 'r') ?? counted + 1);
          at = tagEnd + 1;
          continue;
        }
        const end = pending.indexOf('</row>', tagEnd);
        if (end === -1) {
          at = start;
          break;
        }
        counted = Number(attribute(tag, 'r') ?? counted + 1);
        const inner = pending.slice(tagEnd + 1, end);
        at = end + 6;
        // Most rows of a formatted-to-the-bottom sheet hold styles only: skipped without looking inside.
        if (!inner.includes('<v') && !inner.includes('<is')) continue;
        const cells = cellsOf(inner, shared);
        if (cells.size > 0) yield { number: counted, cells };
      }
      pending = pending.slice(at);
      if (pending.length > MAX_ROW_CHARS) throw new RangeError('שורה בגיליון ארוכה מדי');
    }
  } finally {
    stream.destroy();
  }
}

async function readWhole(zip: JSZip, path: string): Promise<string | null> {
  const entry = zip.file(path);
  if (!entry) return null;
  const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  if (size > MAX_INDEX_BYTES) throw new RangeError('הקובץ גדול מדי');
  return entry.async('string');
}

/** The sheets of a workbook in tab order. Throws when the file is not a workbook. */
export async function openXlsx(file: Buffer): Promise<XlsxSheet[]> {
  const zip = await JSZip.loadAsync(file);
  const workbook = await readWhole(zip, 'xl/workbook.xml');
  const relations = await readWhole(zip, 'xl/_rels/workbook.xml.rels');
  if (!workbook || !relations) throw new Error('not a workbook');
  const targets = new Map<string, string>();
  for (const m of relations.matchAll(/<Relationship\s([^>]*?)\/?>/g)) {
    const id = attribute(m[1] ?? '', 'Id');
    const target = attribute(m[1] ?? '', 'Target');
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }
  const sharedXml = (await readWhole(zip, 'xl/sharedStrings.xml')) ?? '';
  const shared = [...sharedXml.matchAll(/<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textRuns(m[1] ?? ''));

  const sheets: XlsxSheet[] = [];
  for (const m of workbook.matchAll(/<sheet\s([^>]*?)\/?>/g)) {
    const tag = m[1] ?? '';
    const entry = zip.file(targets.get(attribute(tag, 'r:id') ?? '') ?? '');
    if (entry) sheets.push({ name: decodeXml(attribute(tag, 'name') ?? ''), rows: () => rowsOf(entry, shared) });
  }
  return sheets;
}
