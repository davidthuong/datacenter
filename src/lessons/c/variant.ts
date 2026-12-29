import { devicePowerState as cDevicePowerState, linkStatus as cLinkStatus } from './engine';
import { devicePowerState as dDevicePowerState, linkStatus as dLinkStatus } from '../d/engine';
import { cableActionsFor as fCableActionsFor, cableFault as fCableFault, devicePowerState as fDevicePowerState, linkStatus as fLinkStatus } from '../f/engine';
import { devicePowerState as gDevicePowerState, linkStatus as gLinkStatus, loosePlug as gLoosePlug } from '../g/engine';
import { pduStatus as gPduStatus, psuStatus as gPsuStatus } from '../g/power';

export type RackLessonVariant = 'c' | 'd' | 'f' | 'g';

export type RackFeatureTab = {
  id: string;
  label: string;
};

export type RackViewButton = {
  id: string;
  label: string;
};

/** A title and either a paragraph or numbered steps. */
export type RackGuideSection = readonly [string, string | readonly string[]];

export interface RackLessonFeatures {
  fourServers: boolean;
  opensAtRear: boolean;
  trimmedToolTray: boolean;
  allServerRearList: boolean;
  crashCart: boolean;
  networkPlugs: boolean;
  linkLeds: boolean;
  powerPlugs: boolean;
  powerLeds: boolean;
  pduIndicators: boolean;
  cableTestReplace: boolean;
  /** Which pulled cables stay in the learner's hand, ready for another port. */
  pulledCableKinds: 'network' | 'both' | 'none';
  profile: boolean;
  electrician: boolean;
  cleanEndpointNames: boolean;
  /** New machines wait on tables: count them and always show the machine picker. */
  deliversNewServers: boolean;
  labelMode: 'f' | 'd' | 'default';
  unlabeledCableText: string | null;
  tabs: readonly RackFeatureTab[];
  viewButtons: readonly RackViewButton[];
  headline: string;
  note: string;
  footer: string;
  ariaLabel: string;
  notesPlaceholder: string;
  notesId: string;
  /** Commands go between backticks. */
  terminalHelp: string;
  quickCommands: readonly string[];
  guide: readonly RackGuideSection[];
}

const VIEW = {
  front: { id: 'front', label: 'Trước' }, rear: { id: 'rear', label: 'Sau' }, side: { id: 'side', label: 'Bên' },
  close: { id: 'close', label: 'Cận cảnh' }, rack: { id: 'rack', label: 'Toàn rack' },
  pduA: { id: 'pdu-a', label: 'PDU A' }, pduB: { id: 'pdu-b', label: 'PDU B' },
  swMgmt: { id: 'sw-mgmt', label: 'SW-MGMT' }, swCore: { id: 'sw-core', label: 'SW-CORE' },
} as const;

const mountingViews: readonly RackViewButton[] = [
  VIEW.front, VIEW.rear, VIEW.side, VIEW.close, VIEW.rack, VIEW.pduA, VIEW.pduB, VIEW.swMgmt, VIEW.swCore,
  { id: 'server-rear', label: 'Server sau' }, { id: 'fs01-rear', label: 'FS01 sau' }, { id: 'db01-rear', label: 'DB01 sau' },
];

const generalTabs: readonly RackFeatureTab[] = [
  { id: 'ticket', label: 'Phiếu' },
  { id: 'hints', label: 'Gợi ý' },
  { id: 'cabling', label: 'Cổng & ổ cắm' },
  { id: 'bmc', label: 'BMC' },
  { id: 'labels', label: 'Nhãn dây' },
  { id: 'terminal', label: 'Terminal' },
];

const fTabs: readonly RackFeatureTab[] = [
  { id: 'ticket', label: 'Phiếu' },
  { id: 'hints', label: 'Gợi ý' },
  { id: 'profile', label: 'Hồ sơ' },
  { id: 'cabling', label: 'Cổng & ổ cắm' },
  { id: 'labels', label: 'Nhãn dây' },
  { id: 'terminal', label: 'Terminal' },
];

const gTabs: readonly RackFeatureTab[] = [
  { id: 'ticket', label: 'Phiếu' },
  { id: 'hints', label: 'Gợi ý' },
  { id: 'profile', label: 'Hồ sơ' },
  { id: 'electrician', label: 'Thợ điện' },
  { id: 'cabling', label: 'Cổng & ổ cắm' },
  { id: 'terminal', label: 'Terminal' },
];

const generalGuide: readonly RackGuideSection[] = [
  ['Hai góc nhìn và di chuyển', 'Góc nhìn xoay dùng kéo nền, lăn chuột hoặc chụm hai ngón để xoay và zoom. Góc nhìn đứng dùng kéo chỗ trống để nhìn quanh, W A S D để đi, lăn chuột hoặc chụm hai ngón để tiến lùi; mũi tên trái/phải bước ngang, mũi tên lên/xuống đứng lên hoặc ngồi xuống. Nút Góc nhìn đứng/Góc nhìn xoay đổi chế độ, lựa chọn được nhớ riêng.'],
  ['Cage nut', 'Chọn "Cage nut" rồi chạm vào lỗ vuông trên trụ (có cả trụ trước và trụ sau). Gắn nhầm thì chọn "Tháo" và chạm vào cage nut. Cage nut đang có vít thì tháo ray hoặc vít tai trước.'],
  ['Ray', 'Chọn "Ray trái" hoặc "Ray phải" rồi chạm vào vị trí U bên đó. Cage nut phải có sẵn ở các lỗ ghi trong tờ hướng dẫn ray của phiếu. Muốn gỡ ray: chọn "Tháo" và chạm vào ray; chỉ gỡ được khi server không nằm trên ray.'],
  ['Nâng, đặt và đẩy server', 'Bấm "Gọi đồng nghiệp". Kéo server từ xe đẩy hoặc giá thả lên hai ray, rồi kéo server về phía trong rack để đẩy vào. Chọn "Tua vít" và chạm vào từng tai ở mặt trước để vặn.'],
  ['Cắm và rút dây', 'Chạm một đầu (cổng trên server, ổ PDU hoặc cổng switch), đổi góc nhìn nếu cần, rồi chạm đầu còn lại. Ở góc nhìn Sau có thể kéo thẳng từ đầu này sang đầu kia. "Bỏ chọn" để thả dây đang cầm. Muốn rút: chạm cổng đang có dây rồi bấm "Rút dây"; dây của máy đang chạy sẽ hỏi xác nhận.'],
  ['Nguồn và cấu hình', 'Nút nguồn ở mặt trước tất cả server: bấm để bật, bấm lần nữa để tắt; UPS không có nút nguồn. Nút crash cart ở mặt sau mở màn hình cấu hình BMC; "Rút màn hình" để đóng. Trong terminal gõ help để xem các lệnh.'],
  ['Dán nhãn', 'Chọn nhãn trong bảng "Nhãn sau khi lắp". Chọn lại "Chọn nhãn…" để gỡ.'],
  ['Tháo thiết bị xuống', [
    'Bấm nút nguồn để tắt server (FS01 và DB01 sẽ hỏi xác nhận); UPS không có nút nguồn.',
    'Rút hết dây của đúng thiết bị.',
    'Chọn "Tháo", chạm vào hai tai để mở vít.',
    'Kéo thân thiết bị về phía mình (ở khung hẹp là kéo xuống) để trượt nó ra khỏi rack.',
    'Gọi đồng nghiệp nếu muốn nâng an toàn hơn.',
    'Bấm "Nhấc khỏi ray".',
    'Kéo FS01, DB01 hoặc UPS thả vào đúng tầng trên giá; SRV-APP02 về xe đẩy.',
    'Chọn "Tháo", chạm vào từng ray thuộc thiết bị.',
    'Chọn "Tháo", chạm vào từng cage nut còn lại.',
  ]],
  ['Switch và PDU', [
    'Rút dây của switch hoặc PDU trước.',
    'Chọn "Tháo", chạm vít tai trái/phải của switch ở trụ sau, hoặc vít kẹp trên/dưới của PDU.',
    'Khi đủ hai vít đã mở, kéo thân thiết bị ra và thả lên giá; có thể bấm nút đặt lên giá.',
    'Nhấc thiết bị trên giá rồi kéo về rack. Switch sẽ bám vào U hợp lệ gần nhất; PDU chỉ về đúng bên của nó.',
    'Chọn "Tua vít" và chạm từng vít để vặn lại. "Tháo" mở vít, còn "Tua vít" siết vít.',
  ]],
];

const fGuide: readonly RackGuideSection[] = [
  ['Bài F · Kiểm tra và sửa dây', 'Bắt đầu bằng nms hoặc ping trước khi thay đổi kết nối. Dùng tab Hồ sơ để đối chiếu máy, cổng và nhãn dây.'],
  ['Cắm, rút, thử và thay dây', 'Chạm đầu cắm phía server hoặc switch, rồi chạm đầu còn lại. Nếu dây đã rút, chọn đầu server để dùng Thử dây hoặc Thay dây mới; dây mới cần dán nhãn lại.'],
  ['Terminal và đèn link', 'Gõ help, nms, ping hoặc ssh sw-core / ssh sw-mgmt. Đèn xanh chỉ cho biết link đang lên, không khẳng định dây đúng hồ sơ.'],
];

const gGuide: readonly RackGuideSection[] = [
  ['Bài G · Đối chiếu nguồn', 'Nhìn đèn PSU phía sau từng server, lần dây nguồn về thanh PDU và đối chiếu tab Hồ sơ. Đèn xanh chỉ báo PSU đang có điện.'],
  ['Rút và cắm dây nguồn', 'Chạm đầu cắm, chọn Rút dây rồi chạm ổ PDU trống để cắm lại. Nếu PSU đang có điện, đọc cảnh báo trước khi xác nhận.'],
  ['Đọc trạng thái', 'Dùng pdu a hoặc pdu b để đọc tải và aptomat, ipmi để xem nguồn máy, nms hoặc ping để kiểm tra địa chỉ.'],
  ['Phối hợp thợ điện', 'Mở tab Thợ điện để báo cắt nhánh A sau khi đã chuẩn bị; xác nhận trước khi cắt, rồi kiểm tra rack trong lúc bảo trì và đóng lại khi xong.'],
];

const dGuide: readonly RackGuideSection[] = [
  ['Bài D · Chọn máy và bàn nhận hàng', 'Chọn máy trong ô “Đang lắp” trước khi gắn ray. Máy 4U, 2U, 1U đều bắt ray ở U dưới cùng, còn tai bắt ở U trên cùng của máy. Bốn máy mới nằm trên bốn bàn thấp quanh rack, có bảng tên. Kéo máy từ bàn thả lên ray của nó. Đẩy vào hết rồi mới cắm dây; nút “Máy đang chọn · sau” đưa tới cổng mặt sau, sau đó ping từng IP từ laptop.'],
  ...generalGuide,
];

export const rackFeatures: Record<RackLessonVariant, RackLessonFeatures> = {
  c: {
    fourServers: false, opensAtRear: false, trimmedToolTray: false, allServerRearList: false, crashCart: true,
    networkPlugs: false, linkLeds: false, powerPlugs: false, powerLeds: false, pduIndicators: false,
    deliversNewServers: false, labelMode: 'default', cableTestReplace: false, pulledCableKinds: 'none', profile: false, electrician: false, cleanEndpointNames: false,
    unlabeledCableText: null, tabs: generalTabs,
    viewButtons: mountingViews,
    headline: 'Lắp SRV-APP02 bằng tay', note: '', footer: 'Server nặng 24 kg.', ariaLabel: 'Mô phỏng rack 3D SRV-APP02',
    notesPlaceholder: 'Mô tả lắp đặt, cấp nguồn, nối mạng và kiểm tra', notesId: 'lesson-c-notes', terminalHelp: '`server` chuyển sang console SRV-APP02; `laptop` chuyển về laptop quản trị.', quickCommands: ['help', 'server', 'laptop', 'ping '], guide: generalGuide,
  },
  d: {
    fourServers: true, opensAtRear: false, trimmedToolTray: false, allServerRearList: false, crashCart: true,
    networkPlugs: false, linkLeds: false, powerPlugs: false, powerLeds: false, pduIndicators: false,
    deliversNewServers: true, labelMode: 'd', cableTestReplace: false, pulledCableKinds: 'none', profile: false, electrician: false, cleanEndpointNames: false,
    unlabeledCableText: null, tabs: generalTabs,
    viewButtons: [...mountingViews, { id: 'selected-server-rear', label: 'Máy đang chọn · sau' }],
    headline: 'Lắp bốn server bằng tay', note: '', footer: 'Bài D · chọn đúng máy và chiều cao U trước khi lắp.', ariaLabel: 'Mô phỏng rack 3D bốn server mới',
    notesPlaceholder: 'Mô tả lắp đặt, cấp nguồn, nối mạng và kiểm tra', notesId: 'lesson-c-notes', terminalHelp: '`server` chuyển sang console SRV-APP02; `laptop` chuyển về laptop quản trị.', quickCommands: ['help', 'server', 'laptop', 'ping '], guide: dGuide,
  },
  f: {
    fourServers: true, opensAtRear: true, trimmedToolTray: true, allServerRearList: true, crashCart: false,
    networkPlugs: true, linkLeds: true, powerPlugs: false, powerLeds: false, pduIndicators: false,
    deliversNewServers: false, labelMode: 'f', cableTestReplace: true, pulledCableKinds: 'network', profile: true, electrician: false, cleanEndpointNames: true,
    unlabeledCableText: 'chưa\ncó nhãn', tabs: fTabs,
    viewButtons: [VIEW.front, VIEW.rear, VIEW.rack, VIEW.swCore, VIEW.swMgmt],
    headline: 'Sửa kết nối mạng', note: 'Nhìn từ phía sau rack', footer: 'Hai vạch xanh hai bên cổng là đèn link.', ariaLabel: 'Mô phỏng rack 3D sửa kết nối mạng',
    notesPlaceholder: 'Ghi tên từng máy bị lỗi, nguyên nhân và đã sửa gì', notesId: 'lesson-f-notes', terminalHelp: '`help` xem lệnh; `nms` xem giám sát; `ssh sw-core` hoặc `ssh sw-mgmt` vào switch.', quickCommands: ['help', 'nms', 'ssh sw-core', 'ssh sw-mgmt', 'ping '], guide: fGuide,
  },
  g: {
    fourServers: true, opensAtRear: true, trimmedToolTray: true, allServerRearList: true, crashCart: false,
    networkPlugs: true, linkLeds: true, powerPlugs: true, powerLeds: true, pduIndicators: true,
    deliversNewServers: false, labelMode: 'default', cableTestReplace: false, pulledCableKinds: 'both', profile: true, electrician: true, cleanEndpointNames: true,
    unlabeledCableText: null, tabs: gTabs,
    viewButtons: [VIEW.front, VIEW.rear, VIEW.rack, VIEW.pduA, VIEW.pduB, VIEW.swCore, VIEW.swMgmt],
    headline: 'Cắt điện nhánh A', note: 'Nhìn từ phía sau rack', footer: 'Đèn xanh trên PSU chỉ báo PSU đang có điện.', ariaLabel: 'Mô phỏng rack 3D cắt điện nhánh A',
    notesPlaceholder: 'Ghi từng máy đã sửa gì và máy nào đã tắt trong lúc bảo trì', notesId: 'lesson-g-notes', terminalHelp: '`help` xem lệnh; `pdu a` đọc tải PDU A; `nms` xem giám sát; `ipmi web02` xem nguồn một máy; `ssh backup01` vào máy.', quickCommands: ['help', 'nms', 'pdu a', 'pdu b', 'ipmi ', 'ssh ', 'ping '], guide: gGuide,
  },
};

export function staysInHand(features: RackLessonFeatures, kind: 'psu' | 'network' | 'bmc'): boolean {
  return features.pulledCableKinds === 'both' || features.pulledCableKinds === 'network' && kind !== 'psu';
}

export function featuresFor(variant: RackLessonVariant): RackLessonFeatures {
  return rackFeatures[variant];
}

export function variantPowerState(state: any, variant: RackLessonVariant, deviceId: string): boolean {
  if (variant === 'g') return gDevicePowerState(state, deviceId);
  if (variant === 'f') return fDevicePowerState(state, deviceId);
  if (variant === 'd') return dDevicePowerState(state, deviceId);
  return cDevicePowerState(state, deviceId);
}

export function variantLinkStatus(state: any, variant: RackLessonVariant, endpointId: string): { up: boolean; vlan?: number; connectedTo?: string } {
  if (variant === 'g') return gLinkStatus(state, endpointId);
  if (variant === 'f') return fLinkStatus(state, endpointId);
  if (variant === 'd') return dLinkStatus(state, endpointId);
  return cLinkStatus(state, endpointId);
}

export function variantLoosePlug(state: any, variant: RackLessonVariant, cableId: string): boolean {
  return variant === 'g' ? gLoosePlug(state, cableId) : false;
}

export function variantCableFault(state: any, variant: RackLessonVariant, cableId: string): string | undefined {
  return variant === 'f' ? fCableFault(state, cableId) : undefined;
}

export function variantCableActions(state: any, variant: RackLessonVariant, cableId: string): { canTest: boolean; canReplace: boolean } {
  return variant === 'f' ? fCableActionsFor(state, cableId) : { canTest: false, canReplace: false };
}

export function variantPsuLive(state: any, variant: RackLessonVariant, cableId: string): boolean {
  return variant === 'g' ? gPsuStatus(state, cableId).live : false;
}

export function variantPduStatus(state: any, variant: RackLessonVariant, pduId: 'pdu-a' | 'pdu-b'): { live: boolean; breakerTripped: boolean } {
  return variant === 'g' ? gPduStatus(state, pduId) : { live: false, breakerTripped: false };
}
