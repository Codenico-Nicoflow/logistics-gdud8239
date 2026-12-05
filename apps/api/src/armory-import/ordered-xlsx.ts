import JSZip from 'jszip';
import { PassThrough, type Readable } from 'node:stream';

/** The parts a streaming reader must have seen before it meets a worksheet. */
const FIRST = ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/workbook.xml', 'xl/sharedStrings.xml', 'xl/styles.xml'];

/**
 * The same workbook as a stream, with the index parts ahead of the sheets. An .xlsx does not promise an order, and the
 * streaming reader fails on a file that puts a sheet before the workbook index (ExcelJS's own writer does). Each part is
 * unpacked only as it is read, so a sheet of a million rows is never held in memory whole.
 */
export async function orderedXlsx(file: Buffer): Promise<Readable> {
  const source = await JSZip.loadAsync(file);
  const names = Object.keys(source.files).filter((n) => !source.files[n]?.dir);
  const ordered = [...FIRST.filter((n) => names.includes(n)), ...names.filter((n) => !FIRST.includes(n))];
  const out = new JSZip();
  for (const name of ordered) {
    const entry = source.files[name];
    if (entry) out.file(name, entry.nodeStream(), { createFolders: false });
  }
  const zipped = out.generateNodeStream({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 1 }, streamFiles: true });
  // JSZip hands out its own kind of stream; the reader only recognises Node's.
  const node = new PassThrough();
  zipped.on('error', (e: Error) => node.destroy(e));
  zipped.pipe(node);
  return node;
}
