import { BadRequestException } from '@nestjs/common';
import JSZip from 'jszip';

/** The real workbook unpacks to about 1 MB. Loading one costs many times its unpacked size in memory. */
export const MAX_UNPACKED_BYTES = 15 * 1024 * 1024;

/**
 * Refuses a workbook that unpacks too large to load whole, with a message instead of a crash. The usual cause is a column
 * formatted down to a million empty rows: a tiny file that needs hundreds of megabytes to open.
 */
export async function assertXlsxSize(file: Buffer, limit = MAX_UNPACKED_BYTES): Promise<void> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new BadRequestException('לא הצלחנו לקרוא את הקובץ. ודאו שזה קובץ xlsx תקין');
  }
  // The sizes come from the zip's own index, so nothing has to be unpacked to refuse it.
  const unpacked = Object.values(zip.files).reduce((sum, entry) => sum + ((entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0), 0);
  if (unpacked > limit) {
    throw new BadRequestException('הקובץ גדול מדי לפתיחה. בדרך כלל זה בגלל שורות ריקות מעוצבות בתחתית טאב: מחקו אותן באקסל, שמרו ונסו שוב');
  }
}
