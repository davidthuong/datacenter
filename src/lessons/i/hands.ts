import { started } from './bmc';
import { dimmIn, heldDimm, isLocked } from './checks';
import { done, refuse, type Handlers, type Outcome } from './outcome';
import { addIncident, advance } from './pool';
import { hasPower, startServer, stopServer, writeLog } from './power';
import { serverRecords } from './scenario';
import type { Dimm, State } from './types';

const HANDS_FULL = 'Tay đang cầm một thanh RAM, đặt xuống trước đã.';
const OUT_OF_REACH = 'Máy đang kéo ra, đầu dây PSU nằm sâu trong rack nên không với tới. Đẩy máy vào rồi làm.';

/** Every move at the rack or the table takes a minute. Whoever stands there hears the fans of a running machine stop. */
function moved(state: State, message: string, crashed = false): Outcome {
  advance(state, 1);
  return done(crashed ? `${message} Quạt vừa ngừng quay, máy tắt phụt.` : message);
}

function touch(state: State): void {
  if (!state.strapOn) addIncident(state, 'no-esd', 'Đã chạm vào thanh RAM khi chưa đeo vòng chống tĩnh điện. Tĩnh điện có thể làm hỏng linh kiện mà không thấy ngay.');
}

/** Returns whether the touch brought the running machine down. */
function touchInside(state: State): boolean {
  touch(state);
  if (!hasPower(state, 'app05')) return false;
  addIncident(state, 'dimm-live', 'Đã chạm vào thanh RAM khi máy còn cắm điện. Lẽ ra phải rút cả hai dây nguồn trước.');
  if (state.servers.app05.power !== 'running') return false;
  stopServer(state, 'app05', 'crash');
  return true;
}

function slotsBlocked(state: State): string | null {
  if (state.lidOn) return 'Nắp máy đang đậy.';
  return state.shroudOn ? 'Tấm dẫn gió đang che các khe RAM.' : null;
}

export const handHandlers: Handlers<
  'press_power' | 'set_locator' | 'unplug_cord' | 'plug_cord' | 'slide_out' | 'slide_in' | 'set_strap' | 'remove_lid' | 'replace_lid' | 'remove_shroud' | 'replace_shroud'
  | 'release_dimm' | 'pull_dimm' | 'insert_dimm' | 'press_dimm' | 'take_dimm' | 'put_dimm'
> = {
  press_power(state, { server: id }) {
    const { power } = state.servers[id];
    const { name } = serverRecords[id];
    if (!hasPower(state, id)) return moved(state, 'Nhấn nút không có phản ứng.');
    if (power === 'off') return started(startServer(state, id));
    stopServer(state, id, power === 'running' ? 'soft' : 'force');
    return moved(state, `${name} đã tắt.`);
  },
  set_locator(state, { server: id, on }) {
    if (!hasPower(state, id)) return refuse('Máy không còn điện, đèn định vị không sáng được.');
    state.servers[id].locator = on;
    return done(`Đã ${on ? 'bật' : 'tắt'} đèn định vị của ${serverRecords[id].name}.`);
  },
  unplug_cord(state, { server: id, psu }) {
    const server = state.servers[id];
    const wasRunning = server.power === 'running';
    if (id === 'app05' && state.railOut) return refuse(OUT_OF_REACH);
    if (!server.cords[psu]) return refuse(`Dây PSU${psu} đã rút rồi.`);
    server.cords[psu] = false;
    if (id === 'app06') addIncident(state, 'wrong-cord', 'Đã rút dây nguồn của SRV-APP06, máy không có trong phiếu và đang phục vụ khách.');
    if (hasPower(state, id)) writeLog(state, id, 'warning', `PSU${psu}: mất điện đầu vào.`);
    else {
      if (server.power !== 'off') stopServer(state, id, 'unplugged');
      server.locator = false;
      if (state.bmc?.server === id) state.bmc = null;
    }
    return moved(state, `Đã rút dây PSU${psu} của ${serverRecords[id].name}.`, wasRunning && server.power !== 'running');
  },
  plug_cord(state, { server: id, psu }) {
    const server = state.servers[id];
    if (id === 'app05' && state.railOut) return refuse(OUT_OF_REACH);
    if (server.cords[psu]) return refuse(`Dây PSU${psu} đang cắm rồi.`);
    writeLog(state, id, 'info', hasPower(state, id) ? `PSU${psu}: có điện trở lại.` : 'BMC khởi động lại sau khi mất điện.');
    server.cords[psu] = true;
    return moved(state, `Đã cắm dây PSU${psu} của ${serverRecords[id].name}.`);
  },

  slide_out(state, { server: id }) {
    if (id === 'app06') return refuse('Nhãn mặt trước ghi SRV-APP06, máy đang phục vụ. Phiếu không yêu cầu mở máy này.');
    if (state.railOut) return refuse('SRV-APP05 đang kéo ra rồi.');
    if (heldDimm(state)) return refuse(HANDS_FULL);
    state.railOut = true;
    return moved(state, 'Đã kéo SRV-APP05 ra trên ray.');
  },
  slide_in(state, { server: id }) {
    if (id === 'app06' || !state.railOut) return refuse('Máy đang nằm trong rack.');
    if (heldDimm(state)) return refuse(HANDS_FULL);
    if (!state.lidOn) return refuse('Nắp còn mở, máy vướng khung rack nên không đẩy vào được.');
    state.railOut = false;
    return moved(state, 'Đã đẩy SRV-APP05 vào rack.');
  },
  set_strap(state, { on }) {
    if (state.strapOn === on) return refuse(on ? 'Vòng chống tĩnh điện đang đeo rồi.' : 'Chưa đeo vòng chống tĩnh điện.');
    state.strapOn = on;
    return moved(state, on ? 'Đã đeo vòng chống tĩnh điện.' : 'Đã tháo vòng chống tĩnh điện.');
  },
  remove_lid(state) {
    if (!state.lidOn) return refuse('Nắp máy đang mở rồi.');
    if (!state.railOut) return refuse('Máy còn nằm trong rack, không mở nắp được.');
    if (heldDimm(state)) return refuse(HANDS_FULL);
    state.lidOn = false;
    if (hasPower(state, 'app05')) {
      addIncident(state, 'lid-live', 'Đã mở nắp SRV-APP05 khi máy còn cắm điện. Lẽ ra phải tắt máy và rút cả hai dây nguồn trước.');
      writeLog(state, 'app05', 'warning', 'Nắp máy mở khi còn điện.');
    }
    return moved(state, 'Đã mở nắp SRV-APP05.');
  },
  replace_lid(state) {
    if (state.lidOn) return refuse('Nắp máy đang đậy rồi.');
    if (heldDimm(state)) return refuse(HANDS_FULL);
    state.lidOn = true;
    return moved(state, 'Nắp đã đậy.');
  },
  remove_shroud(state) {
    if (state.lidOn) return refuse('Nắp máy đang đậy.');
    if (!state.shroudOn) return refuse('Tấm dẫn gió đã nhấc ra rồi.');
    if (heldDimm(state)) return refuse(HANDS_FULL);
    state.shroudOn = false;
    return moved(state, 'Đã nhấc tấm dẫn gió ra.');
  },
  replace_shroud(state) {
    if (state.shroudOn) return refuse('Tấm dẫn gió đang ở trong máy rồi.');
    if (state.lidOn) return refuse('Nắp máy đang đậy.');
    if (heldDimm(state)) return refuse(HANDS_FULL);
    state.shroudOn = true;
    return moved(state, 'Đã đặt tấm dẫn gió vào máy.');
  },

  release_dimm(state, { slot }) {
    const dimm = dimmIn(state, slot);
    const blocked = slotsBlocked(state);
    if (blocked) return refuse(blocked);
    if (!dimm) return refuse(`Khe ${slot} đang trống.`);
    if (!isLocked(dimm)) return refuse(`Lẫy khe ${slot} đang mở rồi.`);
    if (heldDimm(state)) return refuse(HANDS_FULL);
    const crashed = touchInside(state);
    dimm.place = { type: 'slot', slot, locked: false };
    return moved(state, `Đã mở hai lẫy khe ${slot}, thanh nằm hờ.`, crashed);
  },
  pull_dimm(state, { slot }) {
    const dimm = dimmIn(state, slot);
    const blocked = slotsBlocked(state);
    if (blocked) return refuse(blocked);
    if (!dimm) return refuse(`Khe ${slot} đang trống.`);
    if (isLocked(dimm)) return refuse(`Lẫy khe ${slot} còn khóa, thanh không nhấc lên được.`);
    if (heldDimm(state)) return refuse(HANDS_FULL);
    const crashed = touchInside(state);
    dimm.place = { type: 'hand' };
    return moved(state, `Đã nhấc thanh khỏi khe ${slot}.`, crashed);
  },
  insert_dimm(state, { slot }) {
    const held = heldDimm(state);
    const blocked = slotsBlocked(state);
    if (blocked) return refuse(blocked);
    if (!held) return refuse('Tay đang trống.');
    if (dimmIn(state, slot)) return refuse(`Khe ${slot} đang có thanh.`);
    if (held.generation !== 'DDR4') return refuse('Khuyết trên thanh lệch với gờ trong khe. Thanh này khác thế hệ, đừng ấn mạnh.');
    const crashed = touchInside(state);
    held.place = { type: 'slot', slot, locked: false };
    return moved(state, `Đã đặt thanh vào khe ${slot}, thanh nằm hờ.`, crashed);
  },
  press_dimm(state, { slot }) {
    const dimm = dimmIn(state, slot);
    const blocked = slotsBlocked(state);
    if (blocked) return refuse(blocked);
    if (!dimm) return refuse(`Khe ${slot} đang trống.`);
    if (isLocked(dimm)) return refuse(`Thanh ở khe ${slot} đã khóa rồi.`);
    const crashed = touchInside(state);
    dimm.place = { type: 'slot', slot, locked: true };
    return moved(state, 'Hai lẫy bật vào khớp.', crashed);
  },
  take_dimm(state, { dimm: id }) {
    const dimm: Dimm = state.dimms[id];
    if (heldDimm(state)) return refuse(HANDS_FULL);
    if (dimm.place.type !== 'table' && dimm.place.type !== 'faulty-bin') return refuse('Thanh này đang nằm trong máy.');
    touch(state);
    dimm.place = { type: 'hand' };
    return moved(state, `Đã cầm ${dimm.label}.`);
  },
  put_dimm(state, { place }) {
    const held = heldDimm(state);
    if (!held) return refuse('Tay đang trống.');
    held.place = { type: place };
    return moved(state, place === 'table' ? 'Đã đặt thanh lên bàn linh kiện.' : 'Đã đặt thanh vào khay linh kiện hỏng.');
  },
};
