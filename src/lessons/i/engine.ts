import { bmcHandlers } from './bmc';
import { runLine } from './commands';
import { handHandlers } from './hands';
import { done, refuse, type Handlers, type Outcome } from './outcome';
import { advance } from './pool';
import { bmcPageNames, createState, serverRecords, slotIds } from './scenario';
import type { Action, CommandResult, State, Transition } from './types';

export { bmcReachable, exhaustTemperature, serverHealth, serverLed } from './bmc';
export { poolStatus } from './pool';
export { createState } from './scenario';

const handlers: Handlers<Action['type']> = {
  ...bmcHandlers,
  ...handHandlers,
  command: (state, { line }) => runLine(state, line),
  wait(state, { minutes }) {
    advance(state, minutes);
    return done(`Đã chờ ${minutes} phút.`);
  },
  close_ticket(state, { note }) {
    if (!note.trim()) return refuse('Ghi vài dòng về việc đã làm rồi mới đóng phiếu.');
    state.ticket = { status: 'closed', note: note.trim() };
    return done('Đã đóng phiếu.');
  },
};

type Check = (value: unknown) => boolean;
const oneOf = (...values: unknown[]): Check => (value) => values.includes(value);
const text = (max: number): Check => (value) => typeof value === 'string' && value.length <= max;
const server = oneOf(...Object.keys(serverRecords));
const slot = oneOf(...slotIds);
const flag = oneOf(true, false);
const psu = oneOf(1, 2);

/** The exact fields of every action, for progress read back from storage. */
const fields: Record<Action['type'], Record<string, Check>> = {
  command: { line: text(2000) },
  wait: { minutes: (value) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 60 },
  open_bmc: { ip: text(64) },
  view_bmc: { page: oneOf(...Object.keys(bmcPageNames)) },
  bmc_power: { op: oneOf('on', 'soft', 'force', 'reset') },
  handle_log: {},
  set_locator: { server, on: flag },
  press_power: { server },
  unplug_cord: { server, psu },
  plug_cord: { server, psu },
  slide_out: { server },
  slide_in: { server },
  set_strap: { on: flag },
  remove_lid: {},
  replace_lid: {},
  remove_shroud: {},
  replace_shroud: {},
  release_dimm: { slot },
  pull_dimm: { slot },
  insert_dimm: { slot },
  press_dimm: { slot },
  take_dimm: { dimm: oneOf(...Object.keys(createState().dimms)) },
  put_dimm: { place: oneOf('table', 'faulty-bin') },
  close_ticket: { note: text(2000) },
};

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const { type, ...rest } = value as Record<string, unknown>;
  if (typeof type !== 'string' || !Object.hasOwn(fields, type)) return false;
  const checks = fields[type as Action['type']];
  return Object.keys(rest).length === Object.keys(checks).length && Object.entries(checks).every(([name, check]) => Object.hasOwn(rest, name) && check(rest[name]));
}

export const isClosed = (state: State): boolean => state.ticket.status === 'closed';
export const prompt = (state: State): string => `admin@${state.shell === 'laptop' ? 'laptop' : serverRecords[state.shell].hostname}:~$ `;

/** Tries an action on a copy of the state. */
function attempt(state: State, action: Action): Outcome & { state: State } {
  if (isClosed(state)) return { ...refuse('Phiếu đã đóng. Muốn làm tiếp thì bấm Làm lại.'), state };
  const next = structuredClone(state);
  const handler = handlers[action.type] as (state: State, action: Action) => Outcome;
  const outcome = handler(next, action);
  return { ...outcome, state: outcome.ok ? next : state };
}

export function apply(state: State, action: Action): Transition {
  const { ok, message, output = message, state: next } = attempt(state, action);
  return { state: next, ok, output, events: [{ type: ok ? 'info' : 'error', code: ok ? action.type : 'rejected', message }] };
}

/** Why an action would be refused now, or null when it would be accepted. */
export function whyNot(state: State, action: Action): string | null {
  const { ok, message } = attempt(state, action);
  return ok ? null : message;
}

export function runCommand(state: State, line: string): CommandResult {
  const action: Action = { type: 'command', line };
  const result = apply(state, action);
  return { ...result, ...(result.ok ? { action } : {}), prompt: prompt(result.state) };
}

/** Rebuilds a state from saved actions; one bad entry makes the whole save invalid. */
export function replayProgress(input: unknown): { state: State; valid: boolean } {
  const { version, actions } = (input ?? {}) as { version?: unknown; actions?: unknown };
  let state = createState();
  if (version !== 1 || !Array.isArray(actions)) return { state, valid: false };
  for (const action of actions) {
    const result = isAction(action) ? apply(state, action) : null;
    if (!result?.ok) return { state: createState(), valid: false };
    state = result.state;
  }
  return { state, valid: true };
}
