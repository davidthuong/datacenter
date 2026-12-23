export interface TerminalCursorPosition {
  row: number;
  column: number;
  rows: number;
}

/**
 * Returns zero-based coordinates for the logical cursor after a prompt and line
 * have been written into a terminal with the given column count.
 *
 * A cursor exactly at a column boundary is represented at column zero on the
 * next row. This logical position makes redraws deterministic even though
 * xterm uses a pending-wrap cursor internally.
 */
export function getTerminalCursorPosition(
  promptLength: number,
  lineLength: number,
  cursor: number,
  columns: number,
): TerminalCursorPosition {
  if (!Number.isInteger(columns) || columns < 1) {
    throw new Error('Terminal columns must be a positive integer');
  }
  const safePromptLength = Math.max(0, promptLength);
  const safeLineLength = Math.max(0, lineLength);
  const safeCursor = Math.max(0, Math.min(cursor, safeLineLength));
  const position = safePromptLength + safeCursor;
  const endPosition = safePromptLength + safeLineLength;
  return {
    row: Math.floor(position / columns),
    column: position % columns,
    rows: Math.max(1, Math.ceil(endPosition / columns)),
  };
}
