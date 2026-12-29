/** Splits a command line like a shell: spaces separate words, quotes keep them together. */
export function splitWords(line: string): string[] | null {
  const words: string[] = [];
  let word: string | null = null;
  let quote: string | null = null;
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
      else word = (word ?? '') + char;
    } else if (char === '"' || char === "'") {
      quote = char;
      word = word ?? '';
    } else if (/\s/.test(char)) {
      if (word !== null) words.push(word);
      word = null;
    } else word = (word ?? '') + char;
  }
  if (quote) return null;
  if (word !== null) words.push(word);
  return words;
}

export const UNCLOSED_QUOTE = 'Dấu nháy chưa được đóng.';
export const notSimulated = (what: string): string => `${what}: chưa được mô phỏng. Gõ help để xem các lệnh có trong bài.`;

/** The line with everything inside quotes blanked out, at the same positions. Null when a quote stays open. */
export function unquotedPart(line: string): string | null {
  let quote: string | null = null;
  let result = '';
  for (const char of line) {
    if (quote) {
      if (char === quote) quote = null;
      result += ' '.repeat(char.length);
    } else if (char === '"' || char === "'") {
      quote = char;
      result += ' ';
    } else result += char;
  }
  return quote ? null : result;
}

/** Cuts a line at the pipes outside quotes. `bare` is its unquoted part. */
export function splitPipes(line: string, bare: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let index = bare.indexOf('|'); index >= 0; index = bare.indexOf('|', index + 1)) {
    parts.push(line.slice(start, index));
    start = index + 1;
  }
  return [...parts, line.slice(start)];
}
