import { describe, expect, it } from 'vitest';
import { apply, createState } from '../src/lessons/i/engine';
import { Run } from './lesson-i-run';

describe('lesson I rack hands', () => {
  it('cannot reach cords after APP05 is pulled out', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' });
    expect(run.refuses({ type: 'unplug_cord', server: 'app05', psu: 1 })).toContain('đang kéo ra');
  });

  it('can pull APP05 out, open the lid and remove the shroud', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }, { type: 'remove_shroud' });
    expect(run.state.railOut).toBe(true);
    expect(run.state.lidOn).toBe(false);
    expect(run.state.shroudOn).toBe(false);
  });

  it('refuses to pull APP06 out', () => {
    const run = new Run();
    expect(run.refuses({ type: 'slide_out', server: 'app06' })).toContain('SRV-APP06');
  });

  it('requires the lid to be closed before sliding in', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' });
    expect(run.refuses({ type: 'slide_in', server: 'app05' })).toContain('Nắp còn mở');
  });

  it('toggles the ESD strap', () => {
    const run = new Run().act({ type: 'set_strap', on: true });
    expect(run.state.strapOn).toBe(true);
    run.act({ type: 'set_strap', on: false });
    expect(run.state.strapOn).toBe(false);
  });

  it('refuses a second module in an occupied slot', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }, { type: 'remove_shroud' }, { type: 'set_strap', on: true }, { type: 'take_dimm', dimm: 'new-r32' });
    expect(run.refuses({ type: 'insert_dimm', slot: 'A1' })).toContain('đang có thanh');
  });

  it('refuses the DDR5 module before touching it', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }, { type: 'remove_shroud' }, { type: 'take_dimm', dimm: 'new-d5' });
    const before = structuredClone(run.state);
    expect(run.refuses({ type: 'insert_dimm', slot: 'A5' })).toContain('khác thế hệ');
    expect(run.state).toEqual(before);
  });

  it('keeps the faulty module in the faulty bin', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }, { type: 'remove_shroud' }, { type: 'set_strap', on: true }, { type: 'release_dimm', slot: 'A3' }, { type: 'pull_dimm', slot: 'A3' }, { type: 'put_dimm', place: 'faulty-bin' });
    expect(run.state.dimms['dimm-a3'].place).toEqual({ type: 'faulty-bin' });
  });

  it('refuses to close a closed lid', () => {
    const state = createState();
    const result = apply(state, { type: 'replace_lid' });
    expect(result.ok).toBe(false);
    expect(result.output).toContain('đang đậy rồi');
  });

  it('uses the correct latch sequence', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }, { type: 'remove_shroud' }, { type: 'set_strap', on: true });
    expect(run.refuses({ type: 'press_dimm', slot: 'A3' })).toContain('đã khóa');
    run.act({ type: 'release_dimm', slot: 'A3' }, { type: 'press_dimm', slot: 'A3' });
    expect(run.state.dimms['dimm-a3'].place).toEqual({ type: 'slot', slot: 'A3', locked: true });
  });

  it('refuses all actions after closing the ticket', () => {
    const state = createState();
    const closed = apply(state, { type: 'close_ticket', note: 'Đã xử lý A3 RAM.' });
    expect(closed.ok).toBe(true);
    const next = apply(closed.state, { type: 'set_strap', on: true });
    expect(next.ok).toBe(false);
    expect(next.state).toBe(closed.state);
  });
});
