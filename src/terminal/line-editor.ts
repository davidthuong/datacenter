export interface LineEditorState {
  line: string;
  cursor: number;
  history: string[];
  historyIndex: number;
}

export type LineEditorKey =
  | { type: 'character'; value: string }
  | { type: 'backspace' }
  | { type: 'delete' }
  | { type: 'left' }
  | { type: 'right' }
  | { type: 'home' }
  | { type: 'end' }
  | { type: 'up' }
  | { type: 'down' }
  | { type: 'enter' }
  | { type: 'clear' };

export function parseTerminalData(data: string): LineEditorKey[] {
  const keys: LineEditorKey[] = [];
  for (let index = 0; index < data.length;) {
    const rest = data.slice(index);
    const escape = rest.match(/^\x1b\[([ABCDHF]|[34]~|1~|4~)/);
    if (escape) {
      const sequence = escape[0];
      const code = escape[1];
      const type = code === 'A' ? 'up'
        : code === 'B' ? 'down'
          : code === 'C' ? 'right'
            : code === 'D' ? 'left'
              : code === 'H' || code === '1~' ? 'home'
                : code === 'F' || code === '4~' ? 'end'
                  : 'delete';
      keys.push({ type });
      index += sequence.length;
      continue;
    }
    const character = data[index];
    if (character === '\u000c') keys.push({ type: 'clear' });
    else if (character === '\r' || character === '\n') {
      keys.push({ type: 'enter' });
      if (character === '\r' && data[index + 1] === '\n') index += 1;
    } else if (character === '\u007f' || character === '\b') keys.push({ type: 'backspace' });
    else if (character >= ' ' && character !== '\u007f') keys.push({ type: 'character', value: character });
    index += 1;
  }
  return keys;
}

export interface LineEditorResult {
  state: LineEditorState;
  submitted?: string;
}

export function createLineEditor(history: string[] = []): LineEditorState {
  return { line: '', cursor: 0, history: [...history], historyIndex: history.length };
}

function withLine(state: LineEditorState, line: string, cursor = line.length): LineEditorState {
  return { ...state, line, cursor, historyIndex: state.history.length };
}

function historyLine(state: LineEditorState, direction: -1 | 1): LineEditorState {
  if (state.history.length === 0) return state;
  const nextIndex = Math.max(0, Math.min(state.history.length, state.historyIndex + direction));
  if (nextIndex === state.history.length) return { ...state, line: '', cursor: 0, historyIndex: nextIndex };
  const line = state.history[nextIndex];
  return { ...state, line, cursor: line.length, historyIndex: nextIndex };
}

export function reduceLineEditor(state: LineEditorState, key: LineEditorKey): LineEditorResult {
  switch (key.type) {
    case 'character': {
      if (!key.value) return { state };
      const line = state.line.slice(0, state.cursor) + key.value + state.line.slice(state.cursor);
      return { state: withLine(state, line, state.cursor + key.value.length) };
    }
    case 'backspace':
      return state.cursor === 0
        ? { state }
        : { state: withLine(state, state.line.slice(0, state.cursor - 1) + state.line.slice(state.cursor), state.cursor - 1) };
    case 'delete':
      return state.cursor >= state.line.length
        ? { state }
        : { state: withLine(state, state.line.slice(0, state.cursor) + state.line.slice(state.cursor + 1), state.cursor) };
    case 'left':
      return { state: { ...state, cursor: Math.max(0, state.cursor - 1) } };
    case 'right':
      return { state: { ...state, cursor: Math.min(state.line.length, state.cursor + 1) } };
    case 'home':
      return { state: { ...state, cursor: 0 } };
    case 'end':
      return { state: { ...state, cursor: state.line.length } };
    case 'up':
      return { state: historyLine(state, -1) };
    case 'down':
      return { state: historyLine(state, 1) };
    case 'enter': {
      const submitted = state.line;
      if (!submitted.trim()) return { state: createLineEditor(state.history) };
      return { submitted, state: createLineEditor([...state.history, submitted]) };
    }
    case 'clear':
      return { state };
  }
}
