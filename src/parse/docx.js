/**
 * Minimal Word (.docx) table reader.
 *
 * A .docx is a zip whose main part is word/document.xml. Tables are <w:tbl>,
 * rows <w:tr>, cells <w:tc>, text runs <w:t>. Regular expressions are enough
 * here and keep this working identically in the browser and in the test runner.
 *
 * Each table becomes one "sheet". The paragraphs outside the tables (the title
 * block: course code, session, "2nd Examiner") are put above the first table as
 * single-cell rows, so the same course/session detection works as for Excel.
 */
const decode = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

function textOf(xml) {
  // Paragraph and line breaks become spaces so "Mid" / "semester 1" stay separate
  // words, while runs inside one word ("Atten" + "dance") stay joined.
  const marked = xml
    .replace(/<w:(?:br|tab|cr)\b[^>]*\/>/g, '<w:t> </w:t>')
    .replace(/<\/w:p>/g, '<w:t> </w:t>');
  const parts = [];
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
  let m;
  while ((m = re.exec(marked))) parts.push(decode(m[1]));
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/** Outermost matches of a paired tag, tolerating the same tag nested inside. */
function blocks(xml, tag) {
  const out = [];
  const open = new RegExp(`<${tag}(?=[\\s>])[^>]*>`, 'g');
  const close = `</${tag}>`;
  let from = 0;
  for (;;) {
    open.lastIndex = from;
    const start = open.exec(xml);
    if (!start) break;
    let depth = 1;
    let cursor = open.lastIndex;
    while (depth > 0) {
      const nextClose = xml.indexOf(close, cursor);
      if (nextClose < 0) return out;
      open.lastIndex = cursor;
      const nextOpen = open.exec(xml);
      if (nextOpen && nextOpen.index < nextClose) {
        depth += 1;
        cursor = open.lastIndex;
      } else {
        depth -= 1;
        cursor = nextClose + close.length;
      }
    }
    out.push({ start: start.index, end: cursor, xml: xml.slice(start.index, cursor) });
    from = cursor;
  }
  return out;
}

export function tablesFromDocumentXml(xml) {
  const tables = blocks(xml, 'w:tbl');

  let outside = '';
  let cursor = 0;
  for (const t of tables) {
    outside += xml.slice(cursor, t.start);
    cursor = t.end;
  }
  outside += xml.slice(cursor);
  const titleRows = blocks(outside, 'w:p')
    .map((p) => textOf(p.xml))
    .filter(Boolean)
    .map((line) => [line]);

  return tables.map((table, index) => {
    const rows = blocks(table.xml, 'w:tr').map((tr) =>
      blocks(tr.xml, 'w:tc').map((tc) => {
        const text = textOf(tc.xml);
        return text === '' ? null : text;
      }),
    );
    return { name: `Table ${index + 1}`, rows: [...titleRows, ...rows] };
  });
}

export async function readDocxTables(arrayBuffer) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(arrayBuffer);
  const part = zip.file('word/document.xml');
  if (!part) return [];
  return tablesFromDocumentXml(await part.async('string'));
}
