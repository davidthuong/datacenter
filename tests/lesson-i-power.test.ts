import { describe, expect, it } from 'vitest';
import { exhaustTemperature, poolStatus, serverHealth, serverLed } from '../src/lessons/i/engine';
import { clock } from '../src/lessons/i/scenario';
import { BMC05, BMC06, cord, opened, page, press, pull, put, restarted, Run, shutDown, swapped } from './lesson-i-run';

const STOPPED = 'info: Hệ điều hành đã tắt.';
const STARTED = 'info: Hệ điều hành đã khởi động.';
const texts = (run: Run) => run.state.servers.app05.log.map((entry) => entry.text);

describe('Lesson I starting', () => {
  it('reaches the system and the pool only in the last minute', () => {
    const run = shutDown().run('lb enable srv-app05');
    const from = run.state.minutes;
    run.act(press());
    const { log, osSince, sessions } = run.state.servers.app05;
    expect(run.state.minutes - from).toBe(4);
    expect(log.at(-1)).toMatchObject({ at: clock(from + 4).stamp, text: 'Hệ điều hành đã khởi động.' });
    expect(log.at(-2)!.at).toBe(clock(from).stamp);
    expect(osSince).toBe(run.state.minutes);
    expect(sessions).toBe(0);
    expect(poolStatus(run.state, 'app05')).toBe('ACTIVE');
  });

  it('never gives SRV-APP06 the memory or the missing parts of SRV-APP05', () => {
    const run = opened().act(BMC06);
    const { memory } = run.state.servers.app06;
    const from = run.state.minutes;
    const incidents = run.codes;
    expect(run.logged('app06', { type: 'bmc_power', op: 'soft' }, { type: 'bmc_power', op: 'on' })).toEqual([STOPPED, STARTED]);
    expect(run.state.servers.app06.memory).toEqual(memory);
    expect(run.state.minutes - from).toBe(5);
    expect(run.codes.slice(incidents.length)).toEqual(['users-cut', 'service-down']);
    expect(serverHealth(run.state, 'app06')).toBe('ok');
  });

  it('runs with the lid open, which counts as a mistake but is no log row', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' }, press());
    expect(run.logged('app05', press()).join()).not.toContain('Nắp');
    expect(run.state.servers.app05.power).toBe('running');
    expect(run.codes).toContain('open-run');
  });

  it('gets hot without the air shroud', () => {
    const run = opened().act({ type: 'replace_lid' }, { type: 'slide_in', server: 'app05' }, cord('app05', 1, true));
    expect(run.logged('app05', press())).toContain('critical: Nhiệt độ khí ra vượt ngưỡng. (chờ)');
    expect(exhaustTemperature(run.state, 'app05')).toBe(71);
    expect(run.codes).toEqual(['no-shroud']);
  });

  it('stops at the check with mixed module types and can be switched off again', () => {
    const run = restarted(swapped('new-l32'));
    expect(run.state.servers.app05).toMatchObject({ power: 'halted', memory: { totalGb: 0, speed: null } });
    expect(serverHealth(run.state, 'app05')).toBe('critical');
    expect(run.refusesCommand('ssh srv-app05')).toContain('No route to host');
    run.act(press());
    expect(run.state.servers.app05.power).toBe('off');
    expect(run.codes).toEqual([]);
  });

  it('ignores a module in a black slot whose white slot is empty', () => {
    const run = restarted(swapped('new-r32', 'A7'));
    expect(run.state.servers.app05.memory).toMatchObject({ totalGb: 224, slots: { A7: { status: 'misplaced' }, A3: { status: 'empty' } } });
    expect(texts(run)).toContain('DIMM A7: sai thứ tự lắp, thanh RAM không được dùng.');
  });

  it('uses a black slot while a module, even a bad one, sits in the white slot', () => {
    const run = restarted(opened().act(...put('new-r32', 'A7')));
    expect(run.state.servers.app05.memory).toMatchObject({ totalGb: 256, slots: { A7: { status: 'ok' }, A3: { status: 'disabled' } } });
  });

  it('finds the fault in whatever slot the bad module sits', () => {
    const run = restarted(opened().act(...pull('A3'), { type: 'put_dimm', place: 'table' }, ...pull('B4'), { type: 'insert_dimm', slot: 'A3' }, { type: 'press_dimm', slot: 'A3' }, ...put('dimm-a3', 'B4')));
    expect(run.state.servers.app05.memory).toMatchObject({ totalGb: 224, slots: { A3: { status: 'ok' }, B4: { status: 'disabled' } } });
  });

  it('runs at the speed of the slowest module', () => {
    const run = restarted(swapped('new-r16'));
    expect(run.state.servers.app05.memory).toMatchObject({ totalGb: 240, speed: 2933 });
    run.run('ssh srv-app05', 'sudo dmidecode -t memory | grep "Configured Memory Speed: 2933"');
    expect(run.output.split('\n')).toHaveLength(8);
  });
});

describe('Lesson I stopping', () => {
  it('logs each way a machine loses power', () => {
    expect(new Run().logged('app05', press())).toEqual([STOPPED]);
    expect(new Run().act(BMC05).logged('app05', { type: 'bmc_power', op: 'force' })).toEqual(['warning: Nguồn bị ngắt khi hệ điều hành đang chạy.']);
    expect(new Run().run('ssh srv-app06').logged('app06', { type: 'command', line: 'sudo reboot' })).toEqual([STOPPED, STARTED]);
    const cords = new Run();
    expect(cords.logged('app05', cord('app05', 1))).toEqual(['warning: PSU1: mất điện đầu vào.']);
    expect(serverLed(cords.state, 'app05')).toBe('amber');
    expect(cords.logged('app05', cord('app05', 2))).toEqual([]);
    expect(cords.codes).toEqual(['users-cut', 'dirty-off']);
    expect(cords.logged('app05', cord('app05', 2, true), cord('app05', 1, true))).toEqual(['info: BMC khởi động lại sau khi mất điện.', 'info: PSU1: có điện trở lại.']);
  });

  it('crashes when a module is touched while the system runs, and only once', () => {
    const run = new Run();
    expect(run.logged('app05', { type: 'slide_out', server: 'app05' }, { type: 'remove_lid' })).toEqual(['warning: Nắp máy mở khi còn điện.']);
    run.act({ type: 'remove_shroud' }, { type: 'set_strap', on: true });
    expect(run.logged('app05', { type: 'release_dimm', slot: 'A3' })).toEqual(['critical: Máy sập đột ngột khi đang chạy. (chờ)']);
    expect(run.output).toContain('máy tắt phụt');
    expect(run.codes).toEqual(['lid-live', 'dimm-live', 'users-cut', 'dirty-off']);
    run.act({ type: 'pull_dimm', slot: 'A3' });
    expect(run.codes).toHaveLength(4);
  });

  it('closes the SSH session of a machine that stops', () => {
    expect(new Run().run('ssh srv-app05').act(press()).state.shell).toBe('laptop');
    expect(new Run().run('ssh srv-app06').act(press()).state.shell).toBe('app06');
  });

  it('refuses power commands that make no sense now', () => {
    const run = new Run().act(BMC05, page('power'));
    expect(run.refuses({ type: 'bmc_power', op: 'on' })).toContain('đang bật');
    run.act({ type: 'bmc_power', op: 'soft' });
    for (const op of ['soft', 'force', 'reset'] as const) expect(run.refuses({ type: 'bmc_power', op })).toContain('đang tắt');
  });
});

describe('Lesson I hands and lamps', () => {
  it('needs an empty hand for everything but putting the module away', () => {
    const run = opened().act({ type: 'take_dimm', dimm: 'new-r32' });
    for (const action of [{ type: 'release_dimm', slot: 'A3' }, { type: 'replace_lid' }, { type: 'replace_shroud' }, { type: 'take_dimm', dimm: 'new-l32' }] as const) expect(run.refuses(action)).toContain('Tay đang cầm');
  });

  it('loses the locator lamp with the last cord', () => {
    const run = new Run().act({ type: 'set_locator', server: 'app05', on: true });
    expect(run.state.minutes).toBe(0);
    run.act(cord('app05', 1));
    expect(run.state.servers.app05.locator).toBe(true);
    run.act(cord('app05', 2));
    expect(run.state.servers.app05.locator).toBe(false);
    expect(run.refuses({ type: 'set_locator', server: 'app05', on: true })).toContain('không còn điện');
  });

  it('stays critical after the log is marked while the bad module is still in', () => {
    const run = new Run().act(BMC05, page('log'), { type: 'handle_log' });
    expect(serverHealth(run.state, 'app05')).toBe('critical');
  });

  it('never names the bad slot in a message before the learner finds it', () => {
    const run = new Run().act({ type: 'slide_out', server: 'app05' }, { type: 'remove_lid' });
    expect(run.output).not.toMatch(/A3|RAM/);
    expect(run.refuses({ type: 'slide_in', server: 'app05' })).not.toMatch(/A3|RAM/);
  });
});
