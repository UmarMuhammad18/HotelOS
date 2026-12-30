'use strict';
/** RFC 4180 reader: quoted fields, doubled quotes, line breaks inside quotes, BOM, CRLF, and ; or tab files from Excel. */
class CsvError extends Error { constructor(line, message) { super(message); this.line = line; } }

function guessDelimiter(text) {
  let quoted = false; const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && c in counts) counts[c] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
}

/** Returns [{ line, fields }] where line is the 1-based line the row starts on. Blank lines are skipped. */
function parseCsv(input) {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = guessDelimiter(text);
  const rows = [];
  let fields = []; let field = ''; let line = 1; let start = 1; let quoted = false; let wasQuoted = false;
  const endField = () => { fields.push(wasQuoted ? field : field.trim()); field = ''; wasQuoted = false; };
  const endRow = () => { endField(); if (fields.length > 1 || fields[0] !== '') rows.push({ line: start, fields }); fields = []; };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 1; } else quoted = false; } else { if (c === '\n') line += 1; field += c; }
    } else if (c === '"' && field.trim() === '' && !wasQuoted) { quoted = true; wasQuoted = true; field = ''; }
    else if (c === delimiter) endField();
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i += 1; endRow(); line += 1; start = line; }
    else if (!wasQuoted || c.trim() !== '') field += c;
  }
  if (quoted) throw new CsvError(start, 'A quoted value is never closed. Check for a missing " on this line.');
  if (field !== '' || fields.length) endRow();
  return rows;
}
module.exports = { parseCsv, CsvError };
