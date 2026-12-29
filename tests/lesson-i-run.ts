import { expect } from 'vitest';
import { apply, createState, runCommand } from '../src/lessons/i/engine';
import type { Action, BmcPage, Psu, ServerId, SlotId, State } from '../src/lessons/i/types';

export class Run {
  state: State = createState();
  actions: Action[] = [];
  output = '';

  act(...actions: Action[]): this {
    for (const action of actions) {
      const result = apply(this.state, action);
      expect(result.ok, `${JSON.stringify(action)}: ${result.output}`).toBe(true);
      this.state = result.state;
      this.output = result.output;
      this.actions.push(action);
    }
    return this;
  }

  run(...lines: string[]): this {
    for (const line of lines) this.act({ type: 'command', line });
    return this;
  }

  /** Codes of what went wrong so far. */
  get codes(): string[] { return this.state.incidents.map((incident) => incident.code); }

  /** Runs the actions and returns the rows they add to the log of a server. */
  logged(server: ServerId, ...actions: Action[]): string[] {
    const before = this.state.servers[server].log.length;
    this.act(...actions);
    return this.state.servers[server].log.slice(before).map(({ level, text, open }) => `${level}: ${text}${open ? ' (chờ)' : ''}`);
  }

  refuses(action: Action): string {
    const before = structuredClone(this.state);
    const result = apply(this.state, action);
    expect(result.ok, `${JSON.stringify(action)} unexpectedly succeeded`).toBe(false);
    expect(result.state).toBe(this.state);
    expect(this.state).toEqual(before);
    return result.output;
  }

  refusesCommand(line: string): string {
    const before = structuredClone(this.state);
    const result = runCommand(this.state, line);
    expect(result.ok, `${line} unexpectedly succeeded`).toBe(false);
    expect(result.state).toBe(this.state);
    expect(this.state).toEqual(before);
    return result.output;
  }
}

export const BMC05: Action = { type: 'open_bmc', ip: '10.20.40.65' };
export const BMC06: Action = { type: 'open_bmc', ip: '10.20.40.66' };
export const cord = (server: ServerId, psu: Psu, plug = false): Action => ({ type: plug ? 'plug_cord' : 'unplug_cord', server, psu });
export const press = (server: ServerId = 'app05'): Action => ({ type: 'press_power', server });
export const page = (name: BmcPage): Action => ({ type: 'view_bmc', page: name });

/** SRV-APP05 diagnosed, drained and shut down. */
export const shutDown = () => new Run().act(BMC05, page('log'), page('memory')).run('lb drain srv-app05', 'wait 9', 'ssh srv-app05', 'sudo shutdown -h now');
/** Out of the rack, without power, strap on, memory slots in reach. */
export const opened = () => shutDown().act(cord('app05', 1), cord('app05', 2), { type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }, { type: 'set_strap', on: true }, { type: 'remove_shroud' });
export const pull = (slot: SlotId): Action[] => [{ type: 'release_dimm', slot }, { type: 'pull_dimm', slot }];
export const put = (dimm: string, slot: SlotId): Action[] => [{ type: 'take_dimm', dimm }, { type: 'insert_dimm', slot }, { type: 'press_dimm', slot }];
/** The module of slot A3 in the red tray and another one in the given slot. */
export const swapped = (dimm = 'new-r32', slot: SlotId = 'A3') => opened().act(...pull('A3'), { type: 'put_dimm', place: 'faulty-bin' }, ...put(dimm, slot));
/** Closed, back in the rack, both cords in, switched on. */
export const restarted = (run: Run) => run.act({ type: 'replace_shroud' }, { type: 'replace_lid' }, { type: 'slide_in', server: 'app05' }, cord('app05', 1, true), cord('app05', 2, true), press());
