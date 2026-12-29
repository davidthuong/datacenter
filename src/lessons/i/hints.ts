import { dimmIn, heldDimm, isLocked, isRecordedPart, layoutFaults, startSawLayout } from './checks';
import { FAULTY_DIMM, serverIds, serverRecords, slotIds, whiteSlots } from './scenario';
import type { Action, BmcPage, Dimm, Psu, ServerId, State } from './types';

/** One move of the learner: three hints, each more direct, and what the third one says to do. */
export interface Step { hints: [string, string, string]; actions: Action[] }

const NOTES = 'SRV-APP05 tự khởi động lại vì thanh RAM ở khe A3 hỏng. Đã thay thanh NB-M32R mới, máy nhận đủ 256 GB và đã vào lại cụm web.';
const app05 = serverRecords.app05;

const step = (look: string, narrow: string, exact: string, ...actions: Action[]): Step => ({ hints: [look, narrow, exact], actions });
const typed = (look: string, narrow: string, line: string): Step => step(look, narrow, `Trong Terminal, gõ:\n${line}`, { type: 'command', line });

const leaveServer = typed('Lệnh tiếp theo chạy trên laptop, không phải trên server.', 'Terminal đang ở trong phiên SSH. Thoát ra để về laptop.', 'exit');
const onLaptop = (state: State, next: Step): Step => (state.shell === 'laptop' ? next : leaveServer);

/** Opens a page of the BMC of one server; the learner may have to open that BMC first. */
function onBmcPage(state: State, server: ServerId, page: BmcPage, look: string, narrow: string, exact: string, ...actions: Action[]): Step {
  const { bmcIp, name } = serverRecords[server];
  if (state.bmc?.server !== server) return step(look, narrow, `Mở tab BMC, nhập ${bmcIp} (BMC của ${name}) vào thanh địa chỉ rồi bấm Mở.`, { type: 'open_bmc', ip: bmcIp });
  if (state.bmc.page === page) return step(look, narrow, exact, ...actions);
  return step(look, narrow, exact, { type: 'view_bmc', page }, ...actions);
}

/** SRV-APP06 carries the users while SRV-APP05 is open, so it comes first. */
function restoreApp06(state: State): Step | null {
  const { cords, power, inPool } = state.servers.app06;
  const missing = ([1, 2] as Psu[]).find((psu) => !cords[psu]);
  if (missing) return step('Kiểm tra lại máy không có trong phiếu.', 'SRV-APP06 đang thiếu dây nguồn.', `Sang góc nhìn Mặt sau, bấm vào dây PSU${missing} của SRV-APP06 (U5–U6) để cắm lại.`, { type: 'plug_cord', server: 'app06', psu: missing });
  if (power !== 'running') return step('Kiểm tra lại máy không có trong phiếu.', 'SRV-APP06 không chạy, cụm web mất một máy.', 'Sang góc nhìn Mặt trước, bấm nút nguồn của SRV-APP06.', { type: 'press_power', server: 'app06' });
  if (!inPool) return onLaptop(state, typed('Xem lại cụm web đang có máy nào nhận phiên.', 'SRV-APP06 đang ở ngoài cụm, cần nó nhận khách trong lúc làm SRV-APP05.', 'lb enable srv-app06'));
  return null;
}

function diagnose(state: State): Step | null {
  const { readLog, readSlots, diagnosedBeforeStop } = state.facts;
  if (diagnosedBeforeStop !== null || !state.servers.app05.cords[1] && !state.servers.app05.cords[2]) return null;
  if (!readLog) return onBmcPage(state, 'app05', 'log', 'Máy tự khởi động lại thì phần cứng thường có ghi lại. Xem ở đâu?', 'BMC giữ nhật ký phần cứng. Địa chỉ BMC của SRV-APP05 nằm trong tab Hồ sơ.', 'Trên trang BMC của SRV-APP05, mở mục Nhật ký.');
  if (!readSlots) return onBmcPage(state, 'app05', 'memory', 'Nhật ký nói về hai thanh RAM. Thanh nào còn lỗi?', 'Một thanh đã tự sửa được, thanh kia thì không. Xem tình trạng từng khe để chắc chắn.', 'Trên trang BMC của SRV-APP05, mở mục Bộ nhớ.');
  return null;
}

/** Takes SRV-APP05 out of service, down and off the power, with the lid open. */
function openUp(state: State): Step | null {
  const server = state.servers.app05;
  const hasPower = server.cords[1] || server.cords[2];
  if (server.power === 'running') {
    if (server.inPool) return onLaptop(state, typed('Máy đang phục vụ khách. Tắt ngay thì chuyện gì xảy ra?', 'Rút SRV-APP05 khỏi cụm web trước, để khách mới sang SRV-APP06.', 'lb drain srv-app05'));
    if (server.sessions) return typed('Khách cũ còn trên máy không?', 'Xem số phiên bằng lb status. Chờ tới khi SRV-APP05 còn 0 phiên.', 'wait 10');
    if (!server.locator && !state.railOut) return step('Hai máy giống hệt nhau, mặt sau không có nhãn tên. Làm sao khỏi rút nhầm dây?', 'Bật đèn định vị của SRV-APP05 khi máy còn điện, để nhận ra nó từ mặt sau.', 'Sang góc nhìn Mặt trước, bấm nút định vị trên SRV-APP05.', { type: 'set_locator', server: 'app05', on: true });
    if (state.shell === 'app06') return leaveServer;
    if (state.shell === 'laptop') return typed('Đã hết khách. Tắt máy thế nào cho hệ điều hành kịp ghi xong?', 'Tắt từ bên trong hệ điều hành của SRV-APP05, vào máy bằng SSH.', 'ssh srv-app05');
    return typed('Đã hết khách. Tắt máy thế nào cho hệ điều hành kịp ghi xong?', 'Bạn đang ở trong SRV-APP05. Tắt máy bằng lệnh.', 'sudo shutdown -h now');
  }
  if (server.power === 'halted') return step('Máy dừng ở bước kiểm tra, chưa có hệ điều hành nào chạy.', 'Đọc nhật ký BMC để biết máy vướng gì. Muốn sửa thì tắt máy trước.', 'Sang góc nhìn Mặt trước, bấm nút nguồn của SRV-APP05 để tắt.', { type: 'press_power', server: 'app05' });
  if (hasPower) {
    const why = 'Máy tắt rồi nhưng còn dây nguồn thì trong máy vẫn còn điện.';
    if (state.railOut) return backIntoRack(state, 'Trong máy còn điện không?', `${why} Đẩy máy vào mới với tới dây ở mặt sau.`);
    const psu: Psu = server.cords[1] ? 1 : 2;
    return step('Máy đã tắt. Bên trong đã hết điện chưa?', why, `Sang góc nhìn Mặt sau, bấm vào dây PSU${psu} của SRV-APP05 (U7–U8${server.locator ? ', máy có đèn định vị nhấp nháy' : ''}) để rút.`, { type: 'unplug_cord', server: 'app05', psu });
  }
  if (!state.railOut) return emptyHand(state) ?? step('Làm sao với tới bên trong máy?', 'Máy nằm trên ray trượt, kéo ra được mà không cần tháo khỏi rack.', 'Sang góc nhìn Mặt trước, bấm tay kéo của SRV-APP05.', { type: 'slide_out', server: 'app05' });
  if (state.lidOn) return emptyHand(state) ?? step('Máy đã kéo ra và hết điện.', 'Linh kiện nằm dưới nắp.', 'Sang góc nhìn Bên trong, bấm vào nắp máy để mở.', { type: 'remove_lid' });
  return null;
}

/** Closes the lid and pushes the server back. */
function backIntoRack(state: State, look: string, narrow: string): Step {
  const hand = emptyHand(state);
  if (hand) return hand;
  if (!state.lidOn) return step(look, narrow, 'Sang góc nhìn Bàn linh kiện, bấm vào nắp máy để đậy lại.', { type: 'replace_lid' });
  return step(look, narrow, 'Sang góc nhìn Mặt trước, bấm tay kéo của SRV-APP05 để đẩy máy vào.', { type: 'slide_in', server: 'app05' });
}

function putDown(dimm: Dimm): Step {
  return dimm.faulty
    ? step('Thanh RAM hỏng đang trên tay.', 'Để riêng thanh hỏng, đừng lẫn với hàng mới.', 'Sang góc nhìn Bàn linh kiện, bấm vào khay linh kiện hỏng.', { type: 'put_dimm', place: 'faulty-bin' })
    : step('Tay đang cầm một thanh RAM.', 'Thanh này chưa cần tới, đặt nó xuống bàn trước.', 'Sang góc nhìn Bàn linh kiện, bấm vào mặt bàn.', { type: 'put_dimm', place: 'table' });
}

const emptyHand = (state: State): Step | null => { const held = heldDimm(state); return held ? putDown(held) : null; };

const strap = (state: State): Step | null => (state.strapOn ? null : step(
  'Trước khi chạm vào thanh RAM cần gì?',
  'Tĩnh điện trên người có thể làm hỏng linh kiện mà không thấy ngay.',
  'Sang góc nhìn Bàn linh kiện, bấm vào vòng chống tĩnh điện để đeo.',
  { type: 'set_strap', on: true },
));

const closeUp = (slot: string) => `Sang góc nhìn CPU${slot[0] === 'A' ? 1 : 2}`;

/** Puts a healthy NB-M32R, locked, in every white slot and nothing in the black ones. */
function fixModules(state: State): Step | null {
  if (!layoutFaults(state).length) return null;
  const wrist = strap(state);
  if (wrist) return wrist;
  if (state.shroudOn) return emptyHand(state) ?? step('Các khe RAM bị che bởi thứ gì?', 'Tấm nhựa lớn phía trên hai CPU là tấm dẫn gió, nhấc ra được.', 'Sang góc nhìn Bên trong, bấm vào tấm dẫn gió để nhấc ra.', { type: 'remove_shroud' });

  const held = heldDimm(state);
  if (held) {
    const slot = whiteSlots.find((item) => !dimmIn(state, item) && `dimm-${item.toLowerCase()}` === held.id) ?? whiteSlots.find((item) => !dimmIn(state, item));
    if (!isRecordedPart(held) || !slot) return putDown(held);
    return step('Thanh RAM trên tay lắp vào khe nào?', 'Hồ sơ ghi RAM nằm ở các khe lẫy trắng, A1–A4 và B1–B4. Khe nào trong số đó đang trống?', `${closeUp(slot)}, bấm vào khe ${slot}.`, { type: 'insert_dimm', slot });
  }
  for (const slot of slotIds) {
    const dimm = dimmIn(state, slot);
    if (!dimm) continue;
    const fits = isRecordedPart(dimm) && whiteSlots.includes(slot);
    if (!isLocked(dimm)) {
      return fits
        ? step('Có thanh RAM nào còn nằm hờ không?', `Thanh ở khe ${slot} chưa vào hết, hai lẫy còn mở.`, `${closeUp(slot)}, bấm vào khe ${slot} rồi bấm Ấn xuống.`, { type: 'press_dimm', slot })
        : step('Lẫy đã mở, thanh RAM đang nằm hờ.', `Nhấc thanh ở khe ${slot} ra.`, `${closeUp(slot)}, bấm vào khe ${slot} rồi bấm Nhấc ra.`, { type: 'pull_dimm', slot });
    }
    if (!fits) {
      const why = dimm.faulty ? `Nhật ký BMC báo thanh ở khe ${slot} tự sửa không được.` : `Thanh ở khe ${slot} khác hồ sơ (${whiteSlots.includes(slot) ? 'sai mã linh kiện' : 'khe lẫy đen phải để trống'}).`;
      return step(dimm.faulty ? 'Thanh RAM nào hỏng? Tìm đúng nhãn khe trên bo mạch.' : 'So các khe RAM với tab Hồ sơ.', `${why} Các khe không xếp theo thứ tự số, đọc nhãn cạnh khe.`, `${closeUp(slot)}, bấm vào khe ${slot} để mở lẫy.`, { type: 'release_dimm', slot });
    }
  }
  const spare = Object.values(state.dimms).find((dimm) => isRecordedPart(dimm) && dimm.id !== 'new-r32' && dimm.place.type !== 'slot') ?? state.dimms['new-r32'];
  return step('Lấy thanh RAM nào để lắp?', 'Mã linh kiện trong hồ sơ là NB-M32R. Cùng 32 GB nhưng khác loại thì không chạy chung được.', `Sang góc nhìn Bàn linh kiện, bấm vào thanh có nhãn “${spare.label}”.`, { type: 'take_dimm', dimm: spare.id });
}

/** Sorts the red tray: the bad module in it, nothing else. */
function sortTray(state: State): Step | null {
  const wrong = Object.values(state.dimms).find((dimm) => (dimm.id === FAULTY_DIMM) !== (dimm.place.type === 'faulty-bin'));
  if (!wrong || wrong.id !== FAULTY_DIMM && wrong.place.type !== 'faulty-bin') return null;
  return emptyHand(state) ?? strap(state) ?? step(
    'Xem lại khay linh kiện hỏng.',
    wrong.id === FAULTY_DIMM ? 'Thanh RAM hỏng đang nằm lẫn trên bàn.' : 'Trong khay có thanh RAM còn tốt.',
    `Sang góc nhìn Bàn linh kiện, bấm vào thanh có nhãn “${wrong.label}” để cầm lên.`,
    { type: 'take_dimm', dimm: wrong.id },
  );
}

/** From modules in place to a closed server with both cords in. */
function closeServer(state: State): Step | null {
  const hand = emptyHand(state);
  if (hand) return hand;
  if (!state.shroudOn) return step('Trên bàn còn món nào của máy không?', 'Thiếu tấm dẫn gió thì gió không đi qua CPU và RAM, máy sẽ nóng.', 'Sang góc nhìn Bàn linh kiện, bấm vào tấm dẫn gió để đặt lại.', { type: 'replace_shroud' });
  if (!state.lidOn || state.railOut) return backIntoRack(state, 'Bên trong đã xong. Trả máy về như cũ.', 'Đậy nắp rồi mới đẩy máy vào rack được.');
  const psu = ([1, 2] as Psu[]).find((item) => !state.servers.app05.cords[item]);
  return psu ? step('Máy đã nằm trong rack. Còn thiếu gì để chạy?', 'Cắm lại đủ hai dây nguồn để máy có dự phòng.', `Sang góc nhìn Mặt sau, bấm vào dây PSU${psu} của SRV-APP05 (U7–U8).`, { type: 'plug_cord', server: 'app05', psu }) : null;
}

function start(state: State): Step | null {
  const { power } = state.servers.app05;
  if (power === 'halted') return step('Máy vẫn dừng ở bước kiểm tra của lần bật trước.', 'Linh kiện đã đúng, chỉ cần tắt rồi bật lại.', 'Sang góc nhìn Mặt trước, bấm nút nguồn của SRV-APP05 để tắt.', { type: 'press_power', server: 'app05' });
  if (power === 'off') return step('Mọi thứ đã về chỗ cũ.', 'Bật máy. Sau khi đổi RAM, lần khởi động đầu lâu hơn bình thường.', 'Sang góc nhìn Mặt trước, bấm nút nguồn của SRV-APP05.', { type: 'press_power', server: 'app05' });
  return null;
}

function backInService(state: State): Step | null {
  const server = state.servers.app05;
  if (!state.facts.memoryChecked) return onBmcPage(state, 'app05', 'memory', 'Máy đã chạy. Đã chắc là nó nhận đủ RAM chưa?', 'Xem lại tình trạng các khe và tổng dung lượng trước khi cho khách vào.', 'Trên trang BMC của SRV-APP05, mở mục Bộ nhớ và xem cả 16 khe.');
  if (server.log.some((entry) => entry.open)) return onBmcPage(state, 'app05', 'log', 'Đèn tình trạng của máy còn hổ phách. Vì sao?', 'Các lỗi cũ trong nhật ký BMC vẫn ở trạng thái chờ xử lý.', 'Trên trang BMC của SRV-APP05, mở mục Nhật ký và bấm Đánh dấu đã xử lý.', { type: 'handle_log' });
  if (server.inPool && !state.facts.joinedChecked) return onLaptop(state, typed('Máy vào lại cụm web từ lúc nào? Trước hay sau khi bạn kiểm tra?', 'Máy tự vào cụm lúc chưa ai kiểm tra. Rút ra rồi đưa vào lại, giờ đã biết chắc là đủ RAM.', 'lb drain srv-app05'));
  if (!server.inPool) return onLaptop(state, typed('Máy đã tốt. Khách đã dùng lại được chưa?', 'SRV-APP05 còn ở ngoài cụm web.', 'lb enable srv-app05'));
  return null;
}

function finish(state: State): Step {
  const lit = serverIds.find((id) => state.servers[id].locator);
  if (lit) return step('Nhìn lại mặt trước rack. Còn gì đang bật mà không cần nữa?', `Đèn định vị của ${serverRecords[lit].name} vẫn nhấp nháy, người sau sẽ tưởng máy đang được sửa.`, `Sang góc nhìn Mặt trước, bấm nút định vị trên ${serverRecords[lit].name} để tắt.`, { type: 'set_locator', server: lit, on: false });
  return step('Việc kỹ thuật đã xong. Còn phần ghi lại.', 'Ghi chú cần nêu loại linh kiện và khe đã thay.', `Mở tab Phiếu, ghi: “${NOTES}” rồi bấm Đóng ticket.`, { type: 'close_ticket', note: NOTES });
}

export function nextStep(state: State): Step {
  if (state.ticket.status === 'closed') return step('Phiếu đã đóng.', 'Xem phần kết quả để biết mục nào chưa đạt.', `Muốn làm lại ${app05.name} từ đầu thì bấm Làm lại.`);
  const inside = layoutFaults(state).length > 0 || !state.shroudOn;
  const app06 = restoreApp06(state);
  if (app06) return app06;
  if (inside) return (layoutFaults(state).length ? diagnose(state) : null) ?? openUp(state) ?? fixModules(state) ?? closeServer(state)!;
  if (state.servers.app05.power !== 'running' || !startSawLayout(state)) return closeServer(state) ?? start(state)!;
  return closeServer(state) ?? sortTray(state) ?? backInService(state) ?? finish(state);
}

export const hints = (state: State): string[] => nextStep(state).hints;
