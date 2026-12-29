import { checkMemory } from './memory-check';
import { addIncident, advance, changeService, cutSessions } from './pool';
import { clock, serverRecords } from './scenario';
import type { LogEntry, ServerId, State } from './types';

/** How a machine stops: cleanly, by a power command, by a pulled cord, or because somebody touched its inside. */
export type StopKind = 'soft' | 'force' | 'reset' | 'unplugged' | 'crash';

const dirtyStops: Record<Exclude<StopKind, 'soft'>, string> = {
  force: 'bị ngắt nguồn khi hệ điều hành đang chạy. Lẽ ra phải tắt mềm để máy kịp ghi xong dữ liệu.',
  reset: 'bị khởi động lại cứng khi hệ điều hành đang chạy. Lẽ ra phải tắt mềm để máy kịp ghi xong dữ liệu.',
  unplugged: 'mất hết nguồn khi hệ điều hành đang chạy. Lẽ ra phải tắt máy rồi mới rút dây.',
  crash: 'sập khi đang chạy vì có người chạm vào linh kiện bên trong. Lẽ ra phải tắt máy, rút hết dây rồi mới mở.',
};

export function writeLog(state: State, id: ServerId, level: LogEntry['level'], text: string, open = false): void {
  state.servers[id].log.push({ at: clock(state.minutes).stamp, level, text, open });
}

export const hasPower = (state: State, id: ServerId): boolean => state.servers[id].cords[1] || state.servers[id].cords[2];

/** The only way a machine stops. Takes no time: the caller adds the minutes of its action. */
export function stopServer(state: State, id: ServerId, kind: StopKind): void {
  const server = state.servers[id];
  if (id === 'app05') state.facts.diagnosedBeforeStop ??= state.facts.readLog && state.facts.readSlots;
  else state.facts.app06Stopped = true;

  if (server.power === 'running') {
    cutSessions(state, id);
    if (kind !== 'soft') addIncident(state, 'dirty-off', `${serverRecords[id].name} ${dirtyStops[kind]}`);
    if (kind === 'soft') writeLog(state, id, 'info', 'Hệ điều hành đã tắt.');
    if (kind === 'force' || kind === 'reset') writeLog(state, id, 'warning', 'Nguồn bị ngắt khi hệ điều hành đang chạy.');
    if (kind === 'crash') writeLog(state, id, 'critical', 'Máy sập đột ngột khi đang chạy.', true);
  }
  changeService(state, () => { server.power = 'off'; });
  if (state.shell === id) state.shell = 'laptop';
}

/** Runs one whole start, minutes included. Returns whether the operating system came up. */
export function startServer(state: State, id: ServerId): boolean {
  const server = state.servers[id];
  const { name } = serverRecords[id];
  let halted = false;
  let minutes = 4;
  if (state.bmc?.server === id) state.bmc.page = 'power';
  // The memory of SRV-APP06 never changes; only SRV-APP05 can be opened.
  if (id === 'app05') {
    state.facts.memoryChecked = false;
    if (!state.lidOn) addIncident(state, 'open-run', `${name} được bật khi nắp còn mở. Lẽ ra phải đậy nắp và đẩy máy vào rack trước.`);
    if (!state.shroudOn) {
      addIncident(state, 'no-shroud', `${name} được bật khi thiếu tấm dẫn gió, khí ra nóng 71 °C. Lẽ ra phải đặt lại tấm dẫn gió trước.`);
      writeLog(state, id, 'critical', 'Nhiệt độ khí ra vượt ngưỡng.', true);
    }
    const check = checkMemory(Object.values(state.dimms), server.memory.totalGb);
    if (check.report.layout !== server.memory.layout) minutes = 9;
    server.memory = check.report;
    halted = check.halted;
    for (const { level, text, open } of check.entries) writeLog(state, id, level, text, open);
  }
  advance(state, minutes);
  if (halted) {
    server.power = 'halted';
    return false;
  }
  server.osSince = state.minutes;
  changeService(state, () => { server.power = 'running'; });
  writeLog(state, id, 'info', 'Hệ điều hành đã khởi động.');
  return true;
}
