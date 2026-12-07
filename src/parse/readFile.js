import { readDocxTables } from './docx.js';

/**
 * Turn any supported file into a list of plain tables: [{ name, rows }].
 *
 * Excel (.xls, .xlsx, .xlsm) and CSV go through SheetJS, which is loaded lazily
 * because nothing needs it until a file is dropped. Word files are unpacked by
 * hand so a teacher who typed marks into a Word table does not have to retype
 * them into Excel.
 */
let xlsxLib = null;

export async function getXlsx() {
  if (!xlsxLib) xlsxLib = await import('xlsx');
  return xlsxLib;
}

export class FileError extends Error {
  constructor(message, hint) {
    super(message);
    this.name = 'FileError';
    this.hint = hint ?? null;
  }
}

const extensionOf = (name) => (/\.([a-z0-9]+)$/i.exec(name ?? '')?.[1] ?? '').toLowerCase();

export const ACCEPTED_EXTENSIONS = ['xlsx', 'xls', 'xlsm', 'csv', 'docx'];
export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(',');

export async function readTables(file) {
  const name = file?.name ?? 'file';
  const ext = extensionOf(name);

  if (ext === 'pdf') {
    throw new FileError(`${name} is a PDF.`, 'Use the Excel or Word file the marks were typed in.');
  }
  if (ext === 'doc') {
    throw new FileError(
      `${name} is an old Word format (.doc).`,
      'Open it in Word and save it as .docx, or copy the table into Excel.',
    );
  }
  if (ext && !ACCEPTED_EXTENSIONS.includes(ext)) {
    throw new FileError(`${name} is not an Excel or Word file.`, 'Use .xlsx, .xls or .docx.');
  }

  const buffer = await file.arrayBuffer();
  if (buffer.byteLength === 0) throw new FileError(`${name} is empty.`);

  if (ext === 'docx') {
    const tables = await readDocxTables(buffer);
    if (tables.length === 0) {
      throw new FileError(`${name} has no table in it.`, 'The marks must be in a Word table.');
    }
    return tables;
  }

  const XLSX = await getXlsx();
  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  } catch {
    throw new FileError(`${name} could not be opened.`, 'It may be damaged or password-protected.');
  }

  return workbook.SheetNames.map((sheetName) => ({
    name: sheetName,
    rows: XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
      raw: true,
      defval: null,
      blankrows: false,
    }),
  }));
}
