import { done, refuse, type Handlers } from './outcome';
import { hasPower, startServer, stopServer } from './power';
import { advance } from './pool';
import { bmcPageNames, serverIds, serverRecords } from './scenario';
import type { BmcPage, ServerId, State } from './types';

export const bmcReachable = hasPower;

export function exhaustTemperature(state: State, id: ServerId): number {
  if (state.servers[id].power !== 'running') return 24;
  return id === 'app05' && !state.shroudOn ? 71 : 34;
}

export function serverHealth(state: State, id: ServerId): 'ok' | 'warning' | 'critical' {
  const { power, cords, log, memory } = state.servers[id];
  const slots = Object.values(memory.slots);
  const waiting = (level: 'warning' | 'critical') => log.some((entry) => entry.open && entry.level === level);
  if (power === 'halted' || slots.some((slot) => slot.status === 'disabled') || exhaustTemperature(state, id) > 60 || waiting('critical')) return 'critical';
  if (!cords[1] || !cords[2] || slots.some((slot) => slot.status === 'misplaced') || waiting('warning')) return 'warning';
  return 'ok';
}

/** The health lamp on the front. */
export function serverLed(state: State, id: ServerId): 'green' | 'amber' | 'off' {
  if (!hasPower(state, id)) return 'off';
  return serverHealth(state, id) === 'ok' ? 'green' : 'amber';
}

export const serverByBmcIp = (ip: string): ServerId | undefined => serverIds.find((id) => serverRecords[id].bmcIp === ip.trim());

/** Showing a page counts as having read it. */
function show(state: State, server: ServerId, page: BmcPage): void {
  state.bmc = { server, page };
  if (server !== 'app05') return;
  if (page === 'log') state.facts.readLog = true;
  if (page === 'memory') state.facts.readSlots = true;
  if (page === 'memory' || page === 'overview') state.facts.memoryChecked = true;
}

const NOT_OPEN = 'Chưa mở trang BMC nào.';

export const bmcHandlers: Handlers<'open_bmc' | 'view_bmc' | 'bmc_power' | 'handle_log'> = {
  open_bmc(state, { ip }) {
    const id = serverByBmcIp(ip);
    if (!id || !hasPower(state, id)) return refuse(`Không kết nối được tới ${ip.trim() || 'địa chỉ trống'}.`);
    show(state, id, 'overview');
    return done(`Đã mở BMC ${serverRecords[id].bmcIp}.`);
  },
  view_bmc(state, { page }) {
    if (!state.bmc) return refuse(NOT_OPEN);
    show(state, state.bmc.server, page);
    return done(`Đã mở mục ${bmcPageNames[page]}.`);
  },
  handle_log(state) {
    if (state.bmc?.page !== 'log') return refuse('Chưa mở mục Nhật ký của BMC nào.');
    const { log } = state.servers[state.bmc.server];
    if (!log.some((entry) => entry.open)) return refuse('Không có mục nào chờ xử lý.');
    for (const entry of log) entry.open = false;
    return done('Đã đánh dấu mọi mục là đã xử lý.');
  },
  bmc_power(state, { op }) {
    if (!state.bmc) return refuse(NOT_OPEN);
    const { server: id } = state.bmc;
    const { power } = state.servers[id];
    if (op === 'on') {
      if (power !== 'off') return refuse('Máy đang bật.');
      return started(startServer(state, id));
    }
    if (power === 'off') return refuse('Máy đang tắt.');
    if (op === 'soft' && power !== 'running') return refuse('Hệ điều hành không chạy nên không nhận được lệnh tắt.');
    stopServer(state, id, op);
    if (op === 'reset') return started(startServer(state, id));
    advance(state, 1);
    return done(op === 'soft' ? 'Hệ điều hành đã tắt, máy đã tắt.' : 'Đã ngắt nguồn máy.');
  },
};

/** What the learner sees after a start: whether the operating system is up, never why it is not. */
export const started = (running: boolean) => done(running ? 'Máy đã khởi động xong.' : 'Máy bật lên nhưng dừng ở bước kiểm tra, hệ điều hành chưa chạy.');
