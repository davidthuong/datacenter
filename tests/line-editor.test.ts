import { describe, expect, it } from 'vitest';
import { createLineEditor, parseTerminalData, reduceLineEditor } from '../src/terminal/line-editor';
import { getTerminalCursorPosition } from '../src/terminal/cursor-layout';

describe('terminal cursor layout', () => {
  it('wraps at exact-width boundaries and keeps the cursor on the next row', () => {
    expect(getTerminalCursorPosition(17, 63, 63, 80)).toEqual({ row: 1, column: 0, rows: 1 });
    expect(getTerminalCursorPosition(17, 63, 62, 80)).toEqual({ row: 0, column: 79, rows: 1 });
  });

  it('calculates a multi-row cursor and keeps a wide terminal on one row', () => {
    expect(getTerminalCursorPosition(17, 120, 83, 40)).toEqual({ row: 2, column: 20, rows: 4 });
    expect(getTerminalCursorPosition(17, 20, 20, 120)).toEqual({ row: 0, column: 37, rows: 1 });
  });
});

describe('terminal line editor', () => {
  it('inserts, moves, deletes, and submits a line', () => {
    let state = createLineEditor();
    state = reduceLineEditor(state, { type: 'character', value: 'abc' }).state;
    state = reduceLineEditor(state, { type: 'left' }).state;
    state = reduceLineEditor(state, { type: 'backspace' }).state;
    expect(state.line).toBe('ac');
    expect(state.cursor).toBe(1);
    state = reduceLineEditor(state, { type: 'end' }).state;
    const result = reduceLineEditor(state, { type: 'enter' });
    expect(result.submitted).toBe('ac');
    expect(result.state.line).toBe('');
  });

  it('navigates command history and returns to a blank draft', () => {
    let state = createLineEditor();
    state = reduceLineEditor(state, { type: 'character', value: 'help' }).state;
    state = reduceLineEditor(state, { type: 'enter' }).state;
    state = reduceLineEditor(state, { type: 'character', value: 'wait 15' }).state;
    state = reduceLineEditor(state, { type: 'enter' }).state;
    state = reduceLineEditor(state, { type: 'up' }).state;
    expect(state.line).toBe('wait 15');
    state = reduceLineEditor(state, { type: 'up' }).state;
    expect(state.line).toBe('help');
    state = reduceLineEditor(state, { type: 'down' }).state;
    expect(state.line).toBe('wait 15');
    state = reduceLineEditor(state, { type: 'down' }).state;
    expect(state.line).toBe('');
  });

  it('parses pasted lines and terminal editing escape sequences', () => {
    expect(parseTerminalData('raidctl pd list\rwait 15\n')).toEqual([
      { type: 'character', value: 'r' },
      { type: 'character', value: 'a' },
      { type: 'character', value: 'i' },
      { type: 'character', value: 'd' },
      { type: 'character', value: 'c' },
      { type: 'character', value: 't' },
      { type: 'character', value: 'l' },
      { type: 'character', value: ' ' },
      { type: 'character', value: 'p' },
      { type: 'character', value: 'd' },
      { type: 'character', value: ' ' },
      { type: 'character', value: 'l' },
      { type: 'character', value: 'i' },
      { type: 'character', value: 's' },
      { type: 'character', value: 't' },
      { type: 'enter' },
      { type: 'character', value: 'w' },
      { type: 'character', value: 'a' },
      { type: 'character', value: 'i' },
      { type: 'character', value: 't' },
      { type: 'character', value: ' ' },
      { type: 'character', value: '1' },
      { type: 'character', value: '5' },
      { type: 'enter' },
    ]);
    expect(parseTerminalData('\u0008\u007f\x1b[A\x1b[B\x1b[C\x1b[D\x1b[H\x1b[F\x1b[3~\u000c')).toEqual([
      { type: 'backspace' }, { type: 'backspace' }, { type: 'up' }, { type: 'down' },
      { type: 'right' }, { type: 'left' }, { type: 'home' }, { type: 'end' },
      { type: 'delete' }, { type: 'clear' },
    ]);
  });
});
