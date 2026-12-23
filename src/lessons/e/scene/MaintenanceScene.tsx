import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { State } from '../types';
import { actionForClickTarget } from '../interaction';
import { framing, TABLE_CENTER, TRAY_CENTER, type ViewName } from './framing';
import { COLORS, disposeScene, drawLabel, makeScene, PART_ORDER, type SceneData, updateHands } from './model';

type Props = {
  state: State;
  feedback: string;
  onAction: (action: any) => void;
  onNotify?: (message: string) => void;
  onWait?: () => void;
};

type PointerState = { x: number; y: number; moved: boolean } | null;

type TargetObject = THREE.Object3D & { userData: { maintenanceTarget?: string } };

function targetId(object: THREE.Object3D | undefined): string | null {
  let current = object;
  while (current) {
    const id = (current as TargetObject).userData.maintenanceTarget;
    if (typeof id === 'string') return id;
    current = current.parent ?? undefined;
  }
  return null;
}

function applyCameraFrame(camera: THREE.PerspectiveCamera, view: ViewName, width: number, height: number): void {
  const frame = framing(view, width / Math.max(height, 1));
  camera.fov = frame.fov;
  camera.aspect = width / Math.max(height, 1);
  camera.position.copy(frame.position);
  camera.userData.maintenanceTarget = frame.target.clone();
  camera.lookAt(frame.target);
  camera.updateProjectionMatrix();
}

function pointInCanvas(vector: THREE.Vector3): boolean {
  return vector.z > -1 && vector.z < 1 && vector.x >= -1 && vector.x <= 1 && vector.y >= -1 && vector.y <= 1;
}

function objectIsVisible(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (!current.visible) return false;
    current = current.parent;
  }
  return true;
}

function installedPart(state: State, slot: 1 | 2) {
  return Object.values(state.parts).find((part) => part.location.type === 'psu-slot' && part.location.slot === slot);
}

function driveAtBay(state: State, bay: number) {
  return Object.values(state.parts).find((part) => part.location.type === 'bay' && part.location.bay === bay);
}

function isStorageLocation(type: string): boolean {
  return type === 'table' || type === 'faulty-bin';
}

const UNPLUGGED_PLUG_Y = 6.2;

function cordGeometry(slot: 1 | 2, plugged: boolean): THREE.TubeGeometry {
  const x = slot === 1 ? -6.3 : 6.3;
  const pduX = slot === 1 ? -14 : 14;
  const start = new THREE.Vector3(x, 8.7, -14.9);
  const points = plugged
    ? [start, new THREE.Vector3(x, 6, -15.8), new THREE.Vector3(pduX, 3.95, -9.05)]
    : [new THREE.Vector3(x, UNPLUGGED_PLUG_Y, -15.4), new THREE.Vector3(x, 3.9, -15.8), new THREE.Vector3(pduX, 3.95, -9.05)];
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 22, 0.12, 8, false);
}

export default function MaintenanceScene({ state, feedback, onAction, onNotify, onWait }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneData | null>(null);
  const stateRef = useRef(state);
  const viewRef = useRef<ViewName>('front');
  const pointerRef = useRef<PointerState>(null);
  const renderRef = useRef<() => void>(() => undefined);
  const animationRef = useRef<number | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [view, setView] = useState<ViewName>('front');
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => { stateRef.current = state; renderRef.current(); }, [state]);
  useEffect(() => { viewRef.current = view; renderRef.current(); }, [view]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let data: SceneData;
    let renderer: THREE.WebGLRenderer;
    try {
      data = makeScene();
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglUnavailable(true);
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    sceneRef.current = data;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const orbitTarget = new THREE.Vector3();
    const spherical = new THREE.Spherical();
    const pointerMap = new Map<number, { x: number; y: number }>();
    let pinchDistance: number | null = null;
    const blockers: THREE.Object3D[] = [];
    const pulseLights: THREE.Mesh[] = [];
    const blinkLights: THREE.Mesh[] = [];
    let lastVisualSignature = '';

    const setTargetVisibility = (current: State) => {
      const currentView = viewRef.current;
      const frontView = currentView === 'front' || currentView === 'all';
      const rearView = currentView === 'rear' || currentView === 'psu1' || currentView === 'psu2';
      const storageView = currentView === 'table' || currentView === 'all';
      const closeSlot = currentView === 'psu1' ? 1 : currentView === 'psu2' ? 2 : null;
      data.table.visible = storageView;
      data.tray.visible = storageView;
      data.rack.visible = !storageView || currentView === 'all';
      data.server.visible = !storageView || currentView === 'all';

      for (const target of data.targets.values()) target.visible = false;
      for (let bay = 0; bay < 8; bay += 1) {
        const drive = driveAtBay(current, bay);
        const open = current.handles.includes(bay);
        data.targets.get(`bay-${bay}-release`)!.visible = frontView && Boolean(drive) && !open;
        data.targets.get(`bay-${bay}-handle`)!.visible = frontView && Boolean(drive) && open;
        data.targets.get(`bay-${bay}-slot`)!.visible = frontView && !drive && current.hand !== null && current.parts[current.hand]?.kind === 'drive';
        const caddy = data.bayCaddies.get(bay);
        if (caddy) {
          caddy.visible = bay >= 8 || Boolean(drive);
          caddy.position.z = open ? 0.6 : 0;
          const handle = caddy.getObjectByName('caddy-handle');
          if (handle) {
            // Swing the lever out so an opened caddy reads clearly from straight on.
            handle.rotation.y = open ? -1.2 : 0;
            handle.position.x = (handle.userData.closedX as number) - (open ? 0.45 : 0);
          }
        }
      }
      for (const slot of [1, 2] as const) {
        const installed = installedPart(current, slot);
        const allowed = closeSlot === null || closeSlot === slot;
        data.targets.get(`psu${slot}-cord`)!.visible = rearView && allowed && Boolean(installed);
        data.targets.get(`psu${slot}-latch`)!.visible = rearView && allowed && Boolean(installed && !current.cords[slot]);
        data.targets.get(`psu${slot}-handle`)!.visible = rearView && allowed && Boolean(installed && !current.cords[slot] && current.latches[slot]);
        data.targets.get(`psu${slot}-slot`)!.visible = rearView && allowed && !installed && current.hand !== null && current.parts[current.hand]?.kind === 'psu';
        const module = data.psuModules.get(slot);
        if (module) module.visible = Boolean(installed);
        const cord = data.cords.get(slot);
        const plug = data.cordPlugs.get(slot);
        const plugged = current.cords[slot];
        const x = slot === 1 ? -6.3 : 6.3;
        if (cord) {
          (cord.material as THREE.MeshStandardMaterial).color.set(plugged ? COLORS.amber : COLORS.red);
          cord.geometry.dispose();
          cord.geometry = cordGeometry(slot, plugged);
          cord.visible = rearView;
        }
        if (plug) {
          plug.visible = rearView;
          plug.position.set(x, plugged ? 8.7 : UNPLUGGED_PLUG_Y, plugged ? -14.9 : -15.4);
        }
        data.targets.get(`psu${slot}-cord`)!.position.set(x, plugged ? -0.05 : UNPLUGGED_PLUG_Y - 8.75, plugged ? -14.9 : -15.5);
      }
      // Lay out whatever is on the table or in the tray, in a stable order.
      const counts = { table: 0, 'faulty-bin': 0 };
      for (const id of PART_ORDER) {
        const group = data.parts.get(id)!;
        const location = current.parts[id]?.location.type;
        const target = data.targets.get(`part-${id}`)!;
        const stored = location !== undefined && isStorageLocation(location);
        group.visible = storageView && stored;
        target.visible = storageView && stored;
        if (location !== 'table' && location !== 'faulty-bin') continue;
        const index = counts[location]; counts[location] += 1;
        if (location === 'table') group.position.set(TABLE_CENTER.x - 7.2 + (index % 4) * 4.8, TABLE_CENTER.y + 1.2, TABLE_CENTER.z - 2.6 + Math.floor(index / 4) * 3.4);
        else group.position.set(TRAY_CENTER.x - 3.9 + (index % 3) * 3.9, TRAY_CENTER.y + 1.2, TRAY_CENTER.z - 2 + Math.floor(index / 3) * 2.6);
        target.position.copy(group.position);
      }
      data.targets.get('parts-table')!.visible = storageView && Boolean(current.hand);
      data.targets.get('faulty-bin')!.visible = storageView && Boolean(current.hand);
      const held = current.hand ? current.parts[current.hand] : undefined;
      data.held.visible = Boolean(held);
      if (held) {
        const body = data.held.children[0] as THREE.Mesh;
        (body.material as THREE.MeshStandardMaterial).color.set(held.kind === 'psu' ? COLORS.amber : COLORS.cyan);
        const label = data.held.getObjectByName('held-label') as THREE.Sprite | undefined;
        if (label) {
          const texture = (label.material as THREE.SpriteMaterial).map;
          if (texture) { drawLabel(texture.image as HTMLCanvasElement, held.label, '#f1b85a'); texture.needsUpdate = true; }
        }
      }
      updateHands(data, current, host.clientWidth || 640);
    };

    const visualState = (current: State) => {
      pulseLights.length = 0; blinkLights.length = 0;
      for (let bay = 0; bay < 12; bay += 1) {
        const light = data.bayLights.get(bay);
        if (!light) continue;
        const part = driveAtBay(current, bay);
        const material = light.material as THREE.MeshStandardMaterial;
        const located = current.locate.includes(bay);
        light.scale.setScalar(1);
        const failed = Boolean(part?.failed || part?.status === 'failed');
        const powered = current.server.powered;
        const color = !powered ? COLORS.frameDark : located ? COLORS.cyan : failed ? COLORS.amber : part ? COLORS.mint : COLORS.frame;
        material.color.set(color); material.emissive.set(color); material.emissiveIntensity = !powered ? 0 : located || failed ? 0.9 : 0.45;
        if (powered && located) blinkLights.push(light); else if (powered && failed) pulseLights.push(light);
      }
      for (const slot of [1, 2] as const) {
        const light = data.psuLights.get(slot);
        if (!light) continue;
        const part = installedPart(current, slot);
        const material = light.material as THREE.MeshStandardMaterial;
        // A supply with no cord has no power, so its lamp is dark.
        const live = Boolean(part) && current.cords[slot];
        const color = !live ? COLORS.frameDark : part?.failed ? COLORS.amber : COLORS.mint;
        material.color.set(color); material.emissive.set(color); material.emissiveIntensity = !live ? 0 : part?.failed ? 0.9 : 0.65;
        if (live && part?.failed) pulseLights.push(light);
      }
      const powerLed = data.server.getObjectByName('server-power-led') as THREE.Mesh | undefined;
      if (powerLed) {
        const material = powerLed.material as THREE.MeshStandardMaterial;
        const color = current.server.powered ? COLORS.mint : COLORS.frame;
        material.color.set(color); material.emissive.set(color); material.emissiveIntensity = current.server.powered ? 0.8 : 0;
      }
    };

    const render = () => renderer.render(data.scene, data.camera);
    const updateVisuals = () => {
      const current = stateRef.current;
      const signature = JSON.stringify({ view: viewRef.current, cords: current.cords, handles: current.handles, hand: current.hand, parts: Object.fromEntries(Object.entries(current.parts).map(([id, part]) => [id, part.location])), locate: current.locate, powered: current.server.powered, latches: current.latches });
      if (signature !== lastVisualSignature) {
        lastVisualSignature = signature;
        setTargetVisibility(current);
        visualState(current);
      }
      render();
    };
    renderRef.current = updateVisuals;

    const animate = (now: number) => {
      const blink = 0.12 + ((Math.sin(now * 0.012) + 1) * 0.5) * 1.8;
      const pulse = 0.5 + ((Math.sin(now * 0.004) + 1) * 0.5) * 1.2;
      for (const light of blinkLights) {
        (light.material as THREE.MeshStandardMaterial).emissiveIntensity = blink;
        light.scale.setScalar(1 + blink * 0.35);
      }
      for (const light of pulseLights) (light.material as THREE.MeshStandardMaterial).emissiveIntensity = pulse;
      renderer.render(data.scene, data.camera);
      animationRef.current = requestAnimationFrame(animate);
    };

    const resize = () => {
      const width = host.clientWidth || 640; const height = host.clientHeight || 520;
      renderer.setSize(width, height, false);
      applyCameraFrame(data.camera, viewRef.current, width, height);
      updateVisuals();
    };

    const setViewFrame = (next: ViewName) => {
      viewRef.current = next; setView(next);
      const width = host.clientWidth || 640; const height = host.clientHeight || 520;
      applyCameraFrame(data.camera, next, width, height);
      updateVisuals();
    };

    const pointFromEvent = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
    };

    const visibleTargets = () => [...data.targets.values()].filter((item) => item.visible && objectIsVisible(item));
    const down = (event: PointerEvent) => {
      pointerMap.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointerMap.size >= 2) {
        const points = [...pointerMap.values()];
        pinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        pointerRef.current = null;
        return;
      }
      pointerRef.current = { x: event.clientX, y: event.clientY, moved: false };
      renderer.domElement.setPointerCapture?.(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      if (pointerMap.has(event.pointerId)) pointerMap.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointerMap.size >= 2 && pinchDistance !== null) {
        const points = [...pointerMap.values()];
        const distance = Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y));
        const frameTarget = data.camera.userData.maintenanceTarget as THREE.Vector3 | undefined;
        if (frameTarget) orbitTarget.copy(frameTarget); else orbitTarget.copy(framing(viewRef.current, (host.clientWidth || 640) / Math.max(host.clientHeight || 520, 1)).target);
        spherical.setFromVector3(data.camera.position.clone().sub(orbitTarget));
        spherical.radius = THREE.MathUtils.clamp(spherical.radius * (pinchDistance / distance), 8, 240);
        data.camera.position.setFromSpherical(spherical).add(orbitTarget);
        data.camera.lookAt(orbitTarget);
        pinchDistance = distance;
        render();
        return;
      }
      const pointerState = pointerRef.current;
      if (!pointerState) return;
      if (Math.hypot(event.clientX - pointerState.x, event.clientY - pointerState.y) > 5) pointerState.moved = true;
      if (!pointerState.moved) return;
      const dx = event.clientX - pointerState.x; const dy = event.clientY - pointerState.y;
      const frameTarget = data.camera.userData.maintenanceTarget as THREE.Vector3 | undefined;
      if (frameTarget) orbitTarget.copy(frameTarget); else orbitTarget.copy(framing(viewRef.current, (host.clientWidth || 640) / Math.max(host.clientHeight || 520, 1)).target);
      spherical.setFromVector3(data.camera.position.clone().sub(orbitTarget));
      spherical.theta -= dx * 0.008;
      spherical.phi = THREE.MathUtils.clamp(spherical.phi + dy * 0.006, 0.38, 2.76);
      data.camera.position.setFromSpherical(spherical).add(orbitTarget);
      data.camera.lookAt(orbitTarget);
      pointerState.x = event.clientX; pointerState.y = event.clientY;
      render();
    };
    const up = (event: PointerEvent) => {
      pointerMap.delete(event.pointerId);
      if (pointerMap.size < 2) pinchDistance = null;
      const pointerState = pointerRef.current; pointerRef.current = null;
      renderer.domElement.releasePointerCapture?.(event.pointerId);
      if (!pointerState || pointerState.moved) return;
      pointFromEvent(event); raycaster.setFromCamera(pointer, data.camera);
      const hit = raycaster.intersectObjects(visibleTargets(), true)[0];
      const id = targetId(hit?.object);
      if (!id) return;
      const result = actionForClickTarget(id, stateRef.current);
      if (result.action) onAction(result.action); else if (result.reason) onNotify?.(result.reason);
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const frameTarget = data.camera.userData.maintenanceTarget as THREE.Vector3 | undefined;
      if (frameTarget) orbitTarget.copy(frameTarget); else orbitTarget.copy(framing(viewRef.current, (host.clientWidth || 640) / Math.max(host.clientHeight || 520, 1)).target);
      const direction = data.camera.position.clone().sub(orbitTarget).normalize();
      data.camera.position.addScaledVector(direction, event.deltaY * 0.055);
      data.camera.lookAt(orbitTarget);
      render();
    };

    const audit = () => {
      const rect = renderer.domElement.getBoundingClientRect();
      const offScreen: string[] = []; const covered: string[] = [];
      blockers.length = 0;
      data.scene.traverse((node) => {
        if (node instanceof THREE.Mesh && node.visible && !node.userData.maintenanceTarget && !node.userData.raycastExcluded) blockers.push(node);
      });
      const occlusionRay = new THREE.Raycaster();
      for (const [id, object] of data.targets) {
        if (!object.visible || !objectIsVisible(object)) continue;
        const world = object.getWorldPosition(new THREE.Vector3()); const projected = world.clone().project(data.camera);
        if (!pointInCanvas(projected)) { offScreen.push(id); continue; }
        const direction = world.clone().sub(data.camera.position); const distance = direction.length();
        occlusionRay.set(data.camera.position, direction.normalize());
        const ownRoot = id.startsWith('part-')
          ? data.parts.get(id.slice(5))
          : id.match(/^psu([12])-cord$/) ? data.cords.get(Number(id[3]) as 1 | 2) : undefined;
        const belongsToOwnVisual = (node: THREE.Object3D): boolean => {
          if (!ownRoot) return false;
          let current: THREE.Object3D | null = node;
          while (current) { if (current === ownRoot) return true; current = current.parent; }
          return false;
        };
        const blocker = occlusionRay.intersectObjects(blockers, true).find((hit) => !belongsToOwnVisual(hit.object));
        if (blocker && blocker.distance < distance - 0.1) covered.push(id);
      }
      return { view: viewRef.current, offScreen, covered, canvasWidth: rect.width, canvasHeight: rect.height };
    };

    const rectForTarget = (id: string) => {
      const target = data.targets.get(id); if (!target) return null;
      const world = target.getWorldPosition(new THREE.Vector3()).project(data.camera); const rect = renderer.domElement.getBoundingClientRect();
      return { x: rect.left + ((world.x + 1) / 2) * rect.width, y: rect.top + ((-world.y + 1) / 2) * rect.height };
    };

    if (import.meta.env.DEV) {
      window.__maint3d = { targets: () => [...data.targets.keys()].filter((id) => data.targets.get(id)?.visible), screenPos: rectForTarget, audit };
    }

    renderer.domElement.addEventListener('pointerdown', down); renderer.domElement.addEventListener('pointermove', move); renderer.domElement.addEventListener('pointerup', up); renderer.domElement.addEventListener('pointercancel', up); renderer.domElement.addEventListener('wheel', wheel, { passive: false }); window.addEventListener('resize', resize);
    resize(); setViewFrame(viewRef.current); animationRef.current = requestAnimationFrame(animate);
    return () => {
      renderer.domElement.removeEventListener('pointerdown', down); renderer.domElement.removeEventListener('pointermove', move); renderer.domElement.removeEventListener('pointerup', up); renderer.domElement.removeEventListener('pointercancel', up); renderer.domElement.removeEventListener('wheel', wheel); window.removeEventListener('resize', resize);
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current); animationRef.current = null;
      disposeScene(data.scene); renderer.dispose(); renderer.domElement.remove(); sceneRef.current = null; renderRef.current = () => undefined;
      if (import.meta.env.DEV) delete window.__maint3d;
    };
  }, [onAction, onNotify]);

  const setPreset = (next: ViewName) => {
    viewRef.current = next; setView(next);
    const scene = sceneRef.current; const host = hostRef.current;
    if (!scene || !host) return;
    applyCameraFrame(scene.camera, next, host.clientWidth || 640, host.clientHeight || 520);
    renderRef.current();
  };

  return <section className="rack-scene panel maintenance-scene" aria-label="Mô phỏng bảo trì nóng SRV-DB01">
    <div className="rack-scene-head"><div><span className="eyebrow">RACK R01 · BẢO TRÌ NÓNG</span><h2>SRV-DB01 · thay linh kiện hỏng</h2></div><div className="rack-scene-head-actions"><span className="rack-note">{state.hand ? `Đang cầm: ${state.parts[state.hand]?.label}` : 'Tay đang trống'}</span></div></div>
    <div className="rack-scene-toolbar maintenance-toolbar"><div className="rack-camera-controls" aria-label="Góc nhìn"><button type="button" onClick={() => setPreset('front')}>Mặt trước</button><button type="button" onClick={() => setPreset('rear')}>Mặt sau</button><button type="button" onClick={() => setPreset('psu1')}>PSU1</button><button type="button" onClick={() => setPreset('psu2')}>PSU2</button><button type="button" onClick={() => setPreset('table')}>Bàn linh kiện</button><button type="button" onClick={() => setPreset('all')}>Toàn cảnh</button><button type="button" onClick={() => setGuideOpen(true)}>Hướng dẫn thao tác</button><button type="button" className="button-primary" onClick={() => onWait?.()}>Chờ 15 phút</button></div></div>
    <div className="rack-scene-feedback" role="status" aria-live="polite"><span aria-hidden="true">↳</span>{feedback}{state.hand ? <strong> · {state.parts[state.hand]?.label} đang ở trên tay</strong> : null}</div>
    <div className="rack-scene-stage" ref={hostRef}>{webglUnavailable ? <div className="rack-webgl-error" role="alert"><strong>Không mở được WebGL</strong><span>Trình duyệt hiện tại không hỗ trợ canvas 3D. Hãy dùng terminal để tiếp tục mô phỏng.</span></div> : null}</div>
    <div className="rack-stage-hint">Chạm mục tiêu để thao tác · kéo nền để xoay quanh góc nhìn · lăn chuột hoặc chụm để zoom.</div>
    {guideOpen ? <div className="modal-backdrop rack-guide-backdrop" role="presentation"><section className="guide-dialog" role="dialog" aria-modal="true" aria-labelledby="maintenance-guide-title"><div className="guide-dialog-head"><div><span className="eyebrow">THAO TÁC BẢO TRÌ</span><h2 id="maintenance-guide-title">Hướng dẫn thao tác</h2></div><button className="button button-quiet" type="button" onClick={() => setGuideOpen(false)}>Đóng</button></div><div className="guide-dialog-content"><details open><summary>Cách cầm linh kiện</summary><div>Chạm vào một linh kiện trên bàn hoặc trong khay hỏng để cầm. Khi đang cầm, chạm vị trí đích để đặt hoặc lắp.</div></details><details><summary>Cách tháo linh kiện</summary><div>Chạm vào mục tiêu theo thứ tự hiển thị trên cảnh. Nếu chưa đủ điều kiện, thanh trạng thái sẽ giải thích lý do.</div></details><details><summary>Xoay và phóng to</summary><div>Kéo nền để xoay góc nhìn; lăn chuột hoặc chụm hai ngón để zoom. Các nút góc nhìn đưa bạn tới mặt tương ứng.</div></details></div></section></div> : null}
  </section>;
}

declare global {
  interface Window {
    __maint3d?: { targets: () => string[]; screenPos: (id: string) => { x: number; y: number } | null; audit: () => Record<string, unknown> };
  }
}
