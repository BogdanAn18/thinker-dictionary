import { createWord, emptyData, type AppData, type Word } from '../model';

type Field = 'definition' | 'example' | 'translation';
type Entry = { term: string; definition: string; example: string };
type Result = { data: AppData; skippedLines: number };

const CLOSERS = new Map([
  ['(', ')'], ['[', ']'], ['{', '}'], ['«', '»'], ['“', '”'], ['"', '"'],
]);
const QUOTE_CLOSERS = new Set(['»', '”', '"']);

function separatorPositions(line: string) {
  const closers: string[] = [];
  let dashOrTab = -1;
  let colon = -1;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    const expectedCloser = closers.at(-1);
    if (expectedCloser === character) {
      closers.pop();
      continue;
    }
    if (expectedCloser && QUOTE_CLOSERS.has(expectedCloser)) continue;
    const closer = CLOSERS.get(character);
    if (closer) closers.push(closer);
    if (closers.length) continue;

    const followedBySpace = /\s/u.test(line[index + 1] ?? '');
    const precededBySpace = /\s/u.test(line[index - 1] ?? '');
    if (character === '\t' || (['-', '–', '—'].includes(character) && followedBySpace && precededBySpace)) {
      dashOrTab = index;
      break;
    }
    if (character === ':' && followedBySpace && colon === -1) colon = index;
  }
  return { dashOrTab, colon };
}

function makeEntry(term: string, text: string): Entry | null {
  const cleanTerm = term.trim();
  const definition = text.trim();
  if (!cleanTerm || cleanTerm.length > 500 || !definition) return null;

  const example = /[.!?]\s+(?:например|пример(?: употребления)?|example):\s+(\S.*)$/iu.exec(definition);
  if (!example || example.index === undefined) return { term: cleanTerm, definition, example: '' };
  return {
    term: cleanTerm,
    definition: definition.slice(0, example.index + 1),
    example: example[1],
  };
}

function parseEntry(line: string): Entry | null {
  const text = line.replace(/^(?:[-*+]\s+|\d+[.)]\s+)/u, '');
  const { dashOrTab, colon } = separatorPositions(text);
  if (dashOrTab >= 0 && (colon < 0 || dashOrTab < colon)) {
    return makeEntry(text.slice(0, dashOrTab), text.slice(dashOrTab + 1));
  }

  // In some notes a Latin spelling in parentheses is followed directly by the definition.
  const implicit = /^(.{1,100}?\([\p{Script=Latin}\p{M}'’. -]{1,60}\))\s+(\p{Lu}.*)$/u.exec(text);
  if (implicit && (colon < 0 || implicit[1].length < colon)) return makeEntry(implicit[1], implicit[2]);

  if (colon < 0) return null;
  const headword = text.slice(0, colon);
  if (headword.length <= 100 && !/[.!?;]$/u.test(headword.trimEnd())) {
    return makeEntry(headword, text.slice(colon + 1));
  }
  return dashOrTab >= 0 ? makeEntry(text.slice(0, dashOrTab), text.slice(dashOrTab + 1)) : null;
}

function labelFor(line: string): { field: Field; text: string } | null {
  const match = /^(пример(?: употребления)?|например|example|перевод|translation)\s*:\s*(.*)$/iu.exec(line);
  if (!match) return null;
  return {
    field: /^(перевод|translation)$/iu.test(match[1]) ? 'translation' : 'example',
    text: match[2],
  };
}

function append(word: Word, field: Field, text: string, breaks: number) {
  const join = (previous: string) => previous ? previous + '\n'.repeat(breaks) + text : text;
  if (field === 'definition') {
    word.definitions[0] = join(word.definitions[0]);
  } else {
    word[field] = join(word[field]);
  }
}

export function decodeTextImport(contents: string, directionId: string, now = Date.now()): Result {
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/u.test(contents)) {
    throw new Error('В TXT найдены нечитаемые символы. Сохраните файл в кодировке UTF-8.');
  }

  const data = emptyData();
  let current: Word | null = null;
  let field: Field = 'definition';
  let skippedLines = 0;
  let blankLines = 0;
  for (const rawLine of contents.replace(/^\uFEFF/u, '').split(/\r\n|\n|\r/u)) {
    const line = rawLine.trim();
    if (!line) {
      blankLines++;
      continue;
    }

    if (/^#{1,6}\s/u.test(line)) {
      current = null;
      blankLines = 0;
      skippedLines++;
      continue;
    }

    const label = current ? labelFor(line) : null;
    if (current && label) {
      field = label.field;
      if (label.text) append(current, field, label.text, 1);
      blankLines = 0;
      continue;
    }

    const isContinuation = current !== null && /^(?: {2,}|\t)/u.test(rawLine);
    const entry = isContinuation ? null : parseEntry(line);
    if (entry) {
      current = createWord(entry.term, directionId, now);
      current.definitions = [entry.definition];
      current.example = entry.example;
      data.words.push(current);
      field = entry.example ? 'example' : 'definition';
    } else if (current) {
      append(current, field, isContinuation ? rawLine.trimEnd() : line, blankLines + 1);
    } else {
      skippedLines++;
    }
    blankLines = 0;
  }

  if (!data.words.length) {
    throw new Error('В TXT не найдены карточки. Запишите каждую с новой строки в формате «термин — определение».');
  }
  return { data, skippedLines };
}
