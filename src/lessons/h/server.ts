import type { State } from './types';
import { notSimulated } from './shell-words';

export interface CommandOutcome { ok: boolean; output: string; ui?: string }

/** PART 2 fills this in with the server shell. */
export function serverCommand(state: State, line: string): CommandOutcome {
  if (line.trim() === 'exit') {
    state.session = { kind: 'laptop' };
    return { ok: true, output: 'logout\nConnection closed.' };
  }
  return { ok: false, output: notSimulated(line.trim().split(/\s+/)[0]) };
}

/** Text of a file for the editor, or null when it cannot be opened from there. */
export function readFile(state: State, via: 'ssh' | 'console', path: string): string | null {
  if (!state.system) return null;
  if (via === 'console') return state.screen === 'emergency' && path === '/etc/fstab' ? state.system.files[path] ?? '' : null;
  return state.session.kind === 'server' ? state.system.files[path] ?? null : null;
}

export function saveFile(state: State, via: 'ssh' | 'console', path: string, content: string): CommandOutcome {
  if (via !== 'console' || readFile(state, via, path) === null) return { ok: false, output: `${path}: không lưu được từ đây.` };
  state.system!.files[path] = content;
  return { ok: true, output: `Đã lưu ${path}.` };
}
