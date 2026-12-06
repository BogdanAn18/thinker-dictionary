function detectDelimiter(text: string): ',' | ';' {
  let quoted = false;
  let commas = 0;
  let semicolons = 0;
  for (const character of text) {
    if (character === '"') quoted = !quoted;
    if (quoted) continue;
    if (character === '\n' || character === '\r') break;
    if (character === ',') commas++;
    if (character === ';') semicolons++;
  }
  return semicolons > commas ? ';' : ',';
}

export function parseCsv(contents: string): string[][] {
  const text = contents.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  let closedQuote = false;

  function finishValue() {
    row.push(value);
    value = '';
    closedQuote = false;
  }

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') {
        value += character;
      } else if (text[index + 1] === '"') {
        value += '"';
        index++;
      } else {
        quoted = false;
        closedQuote = true;
      }
      continue;
    }

    if (character === delimiter) {
      finishValue();
    } else if (character === '\n' || character === '\r') {
      finishValue();
      if (row.length > 1 || row[0].trim()) rows.push(row);
      row = [];
      if (character === '\r' && text[index + 1] === '\n') index++;
    } else if (character === '"' && !value && !closedQuote) {
      quoted = true;
    } else if (closedQuote) {
      if (character !== ' ' && character !== '\t') {
        throw new Error('В CSV после закрывающей кавычки ожидается разделитель.');
      }
    } else {
      value += character;
    }
  }

  if (quoted) throw new Error('В CSV есть незакрытая кавычка.');
  if (value || row.length || closedQuote) {
    finishValue();
    if (row.length > 1 || row[0].trim()) rows.push(row);
  }

  return rows;
}

export function stringifyCsv(rows: readonly (readonly string[])[]): string {
  return '\uFEFF' + rows
    .map((row) => row.map((field) => /[",;\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field).join(','))
    .join('\r\n') + '\r\n';
}
