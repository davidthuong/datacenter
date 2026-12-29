import { describe, expect, it } from 'vitest';
import { createState } from '../src/lessons/i/engine';
import { evaluate, noteFaults } from '../src/lessons/i/grading';
import { BMC05, BMC06, cord, opened, page, press, pull, put, restarted, Run, shutDown, swapped } from './lesson-i-run';

const NOTE = 'Thay thanh RAM hỏng ở khe A3, máy nhận đủ 256 GB.';
const failed = (run: Run) => evaluate(run.state).criteria.filter((item) => !item.passed).map((item) => item.id);
const reasons = (run: Run, id: string) => evaluate(run.state).criteria.find((item) => item.id === id)!.reasons.join('\n');
const handled = (run: Run) => run.act(BMC05, page('memory'), page('log'), { type: 'handle_log' });
const finished = () => handled(restarted(swapped())).run('lb enable srv-app05');

describe('Lesson I grading', () => {
  it('passes the whole lesson with one reason per criterion', () => {
    const run = finished();
    expect(failed(run)).toEqual(['note']);
    const result = evaluate(run.act({ type: 'close_ticket', note: NOTE }).state);
    expect(result.passed).toBe(true);
    expect(result.criteria.map((item) => item.id)).toEqual(['diagnose', 'drain', 'shutdown', 'esd', 'memory', 'closed-up', 'verified', 'log', 'faulty-part', 'other-server', 'note']);
    expect(result.criteria.every((item) => item.reasons.length === 1)).toBe(true);
  });

  it('gives nothing away for free at the start', () => {
    const result = evaluate(createState());
    expect(result.criteria.filter((item) => !item.passed).map((item) => item.id)).toEqual(['diagnose', 'memory', 'verified', 'log', 'faulty-part', 'note']);
    expect(result.criteria.flatMap((item) => item.reasons).join('\n')).not.toMatch(/undefined|null|app05\b(?<!srv-app05)/);
  });

  it('wants the log and the slots read before the first stop, on the right server', () => {
    expect(failed(new Run().act(BMC05, page('log')).run('ssh srv-app05', 'sudo dmidecode -t memory', 'sudo poweroff'))).not.toContain('diagnose');
    expect(failed(new Run().act(BMC05, page('log'), press(), page('memory')))).toContain('diagnose');
    expect(failed(new Run().act(BMC06, page('log'), page('memory')))).toContain('diagnose');
  });

  it('counts every user who was cut off', () => {
    const run = new Run().run('lb drain srv-app05', 'wait 8', 'ssh srv-app05', 'sudo shutdown -h now');
    expect(reasons(run, 'drain')).toContain('còn 2 phiên');
    expect(failed(shutDown())).not.toContain('drain');
  });

  it('is not fooled by 256 GB in the wrong slots', () => {
    const run = restarted(opened().act(...put('new-r32', 'A7')));
    expect(run.state.servers.app05.memory.totalGb).toBe(256);
    expect(reasons(run, 'memory')).toMatch(/Khe A3 vẫn là thanh RAM hỏng[\s\S]*Khe A7 có thanh RAM/);
  });

  it('accepts good modules in another order, not another part', () => {
    const moved = opened().act(...pull('A3'), { type: 'put_dimm', place: 'faulty-bin' }, ...pull('B1'), { type: 'insert_dimm', slot: 'A3' }, { type: 'press_dimm', slot: 'A3' }, ...put('new-r32', 'B1'));
    expect(failed(restarted(moved))).not.toContain('memory');
    expect(reasons(restarted(swapped('new-r16')), 'memory')).toContain('lắp NB-M16R');
  });

  it('wants the size checked before users come back, and lets the learner repair that', () => {
    const early = restarted(swapped().run('lb enable srv-app05'));
    expect(failed(early)).toContain('verified');
    early.run('ssh srv-app05', 'free -h', 'exit');
    expect(failed(early)).toContain('verified');
    early.run('lb drain srv-app05', 'lb enable srv-app05');
    expect(failed(early)).not.toContain('verified');
  });

  it('does not count a check that shows memory still missing', () => {
    const run = restarted(opened()).act(BMC05, page('memory')).run('lb enable srv-app05');
    expect(failed(run)).toContain('verified');
  });

  it('wants the locator lamps off and nothing good in the red tray', () => {
    expect(reasons(finished().act({ type: 'set_locator', server: 'app06', on: true }), 'log')).toContain('SRV-APP06');
    expect(reasons(finished().act({ type: 'take_dimm', dimm: 'new-l32' }, { type: 'put_dimm', place: 'faulty-bin' }), 'faulty-part')).toContain('còn tốt');
  });

  it('remembers that SRV-APP06 was touched', () => {
    const run = finished().act(cord('app06', 1), cord('app06', 1, true));
    expect(failed(run)).toEqual(['other-server', 'note']);
  });

  it('reads the note as a person would', () => {
    for (const note of ['Thay RAM khe A3', 'thay dimm a3.', 'Bộ nhớ ở khe A3 hỏng', 'DIMM_A3', 'A3: RAM'.normalize('NFD')]) expect(noteFaults(note), note).toEqual([]);
    for (const note of ['Đã thay RAM', 'Khe A3 xong', 'RAM khe A30', 'RAM BA3', '']) expect(noteFaults(note), note).not.toEqual([]);
  });
});
