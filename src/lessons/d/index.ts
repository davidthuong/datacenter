import { cableLabelOptions, newServerLabelOptions, newServers, scenario, targetPlacements } from './scenario';

export * from './engine';
export * from './scenario';

export const ticket = () => ({
  id: 'CHG-2026-0142',
  title: 'Lắp một đợt bốn server mới vào rack R01',
  description: 'Lắp bốn server Nebula, nối đúng bảng, bật máy, kiểm tra thông mạng, dán nhãn và đóng phiếu.',
  meta: [
    { label: 'Vị trí', value: Object.entries(targetPlacements).map(([id, u]) => `${newServers[id as keyof typeof newServers].name.split(' · ')[0]} U${u}–U${u + newServers[id as keyof typeof newServers].heightU - 1}`).join(' · ') },
    { label: 'Nguồn', value: 'PSU1 vào PDU A và PSU2 vào PDU B theo ổ 9, 10, 11, 12 của từng server' },
    { label: 'Mạng quản trị', value: 'BMC vào SW-MGMT cổng 15, 16, 17, 18 theo từng dòng server · VLAN 99' },
    { label: 'Mạng dữ liệu', value: 'NIC1 vào SW-CORE cổng 12, 13, 14, 15 theo từng dòng server · VLAN 30' },
    { label: 'Địa chỉ', value: 'IP BMC và IP dữ liệu đã đặt sẵn từ nhà máy; chỉ cần ping kiểm tra' },
    { label: 'Nhãn cáp', value: 'SRV-<tên>:<cổng server> > <thiết bị>:<cổng>' },
    { label: 'Nhãn tên', value: Object.values(newServers).map((server) => server.name.split(' · ')[0]).join(' · ') },
    { label: 'Lựa chọn nhãn', value: `${Object.keys(cableLabelOptions).length} nhãn cáp, mỗi dây có lựa chọn sai gần giống; nhãn đúng không luôn đứng đầu` },
  ],
});

export { cableLabelOptions, newServerLabelOptions };
export const ticketData = ticket;
export const defaultScenario = scenario;
