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
