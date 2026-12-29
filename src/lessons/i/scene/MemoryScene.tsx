import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { heldDimm, dimmIn, isLocked } from '../checks';
import { allowedView, lampText, resultOfTarget, viewBlocked, viewNames } from '../interaction';
import { clock, serverIds } from '../scenario';
import type { Action, SlotId, State, ViewName } from '../types';
import { aim } from './framing';
import { aimPoint, auditTargets, isShown, makeScene, showHands, showState, targetAt, type SceneData } from './model';
import { dispose } from './parts';

interface Props {
  state: State;
  feedback: string;
  onAction: (action: Action) => void;
  onNotify: (message: string) => void;
}

/** Draws the scene, turns clicks into target names, and lets the learner look around. */
class Stage {
  private data: SceneData = makeScene();
  private renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  private frame = 0;
  private centre = new THREE.Vector3();
  /** Where the view button put the camera, seen from `centre`; the learner can only move around it. */
  private home = new THREE.Spherical();
  private pointers = new Map<number, { x: number; y: number }>();
  private moved = false;
  private pinch = 0;
  private resizing = new ResizeObserver(() => this.reframe());

  constructor(private host: HTMLElement, private state: State, private view: ViewName, private onTarget: (id: string) => void) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(this.renderer.domElement);
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.cancel);
    canvas.addEventListener('wheel', this.wheel, { passive: false });
    this.resizing.observe(host);
    this.show(state, view);
    this.reframe();
    this.frame = requestAnimationFrame(this.draw);
    if (import.meta.env.DEV) window.__memory3d = {
      targets: () => [...this.data.targets].filter(([, item]) => isShown(item)).map(([id]) => id),
      screenPos: (id) => {
        const item = this.data.targets.get(id);
        const point = item && aimPoint(this.data, item)?.project(this.data.camera);
        if (!point) return null;
        const rect = canvas.getBoundingClientRect();
        return { x: rect.left + (point.x + 1) / 2 * rect.width, y: rect.top + (1 - point.y) / 2 * rect.height };
      },
      audit: () => auditTargets(this.data),
    };
  }

  show(state: State, view: ViewName): void {
    const turned = view !== this.view || state.railOut !== this.state.railOut;
    this.state = state;
    this.view = view;
    showState(this.data, state, view);
    if (turned) this.reframe();
    showHands(this.data, state, this.host.clientWidth);
  }

  reframe(): void {
    const width = Math.max(this.host.clientWidth, 1);
    const height = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(width, height, false);
    this.centre = aim(this.data.camera, this.view, width, height, this.state);
    this.home.setFromVector3(this.data.camera.position.clone().sub(this.centre));
    showHands(this.data, this.state, width);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.resizing.disconnect();
    dispose(this.data.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    if (import.meta.env.DEV) delete window.__memory3d;
  }

  private draw = (now: number) => {
    // Lit locator lamps blink; everything else stands still.
    for (const id of serverIds) if (this.state.servers[id].locator) {
      for (const lamp of this.data.servers[id].lamps.locator) (lamp.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(now * 0.009) > 0 ? 2.4 : 0.1;
    }
    this.renderer.render(this.data.scene, this.data.camera);
    this.frame = requestAnimationFrame(this.draw);
  };

  /** Turns and tilts in radians. Close to the machine the reach is short, so the rack never comes in between. */
  private orbit(turn: number, tilt: number, zoom: number): void {
    const { camera } = this.data;
    const { home } = this;
    const reach = this.view === 'all' ? 3 : this.view === 'front' || this.view === 'rear' ? 1.1 : 0.6;
    const place = new THREE.Spherical().setFromVector3(camera.position.clone().sub(this.centre));
    const turned = Math.atan2(Math.sin(place.theta - turn - home.theta), Math.cos(place.theta - turn - home.theta));
    place.theta = home.theta + THREE.MathUtils.clamp(turned, -reach, reach);
    place.phi = THREE.MathUtils.clamp(place.phi - tilt, Math.max(0.12, home.phi - reach), Math.min(1.62, home.phi + reach));
    place.radius = THREE.MathUtils.clamp(place.radius * zoom, home.radius * 0.35, home.radius * 1.8);
    camera.position.setFromSpherical(place).add(this.centre);
    camera.lookAt(this.centre);
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 0;
  }

  private down = (event: PointerEvent) => {
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 1) this.moved = false;
    else { this.moved = true; this.pinch = this.spread(); }
  };

  private move = (event: PointerEvent) => {
    const last = this.pointers.get(event.pointerId);
    if (!last) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    if (!this.moved && Math.hypot(dx, dy) < 6) return;
    this.moved = true;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 1) this.orbit(dx * Math.PI / this.host.clientWidth, dy * Math.PI / 2 / this.host.clientHeight, 1);
    else { const spread = this.spread(); this.orbit(0, 0, this.pinch / spread); this.pinch = spread; }
  };

  private up = (event: PointerEvent) => {
    const clicked = this.pointers.size === 1 && !this.moved;
    this.cancel(event);
    if (!clicked) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const id = targetAt(this.data, new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2));
    if (id) this.onTarget(id);
  };

  private cancel = (event: PointerEvent) => {
    this.pointers.delete(event.pointerId);
    this.pinch = this.spread();
  };

  private wheel = (event: WheelEvent) => {
    event.preventDefault();
    this.orbit(0, 0, Math.exp(THREE.MathUtils.clamp(event.deltaY, -240, 240) * 0.0012));
  };
}

type Question = { loose: SlotId } | { inspect: string };

export default function MemoryScene({ state, feedback, onAction, onNotify }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [wanted, setView] = useState<ViewName>('front');
  const [question, setQuestion] = useState<Question | null>(null);
  const [failed, setFailed] = useState(false);
  const view = allowedView(state, wanted);
  const held = heldDimm(state);

  const look = useCallback((next: ViewName) => { setView(next); setQuestion(null); }, []);
  const choose = (action: Action) => { setQuestion(null); onAction(action); };
  const click = (id: string) => {
    const result = resultOfTarget(state, id);
    setQuestion('loose' in result || 'inspect' in result ? result : null);
    if ('action' in result) onAction(result.action);
    if ('view' in result) look(result.view);
    if ('message' in result) onNotify(result.message);
  };
  const current = useRef({ state, view, click });
  current.current = { state, view, click };

  useEffect(() => {
    try { stage.current = new Stage(host.current!, current.current.state, current.current.view, (id) => current.current.click(id)); } catch { setFailed(true); }
    return () => { stage.current?.stop(); stage.current = null; };
  }, []);
  useEffect(() => { if (wanted !== view) setView(view); stage.current?.show(state, view); }, [state, view, wanted]);

  const looseDimm = question && 'loose' in question ? dimmIn(state, question.loose) : undefined;
  const inspected = question && 'inspect' in question ? state.dimms[question.inspect] : undefined;
  return (
    <section className="rack-scene panel lesson-i-scene" aria-label="Rack R02 với SRV-APP05 và SRV-APP06">
      <div className="rack-scene-toolbar lesson-i-toolbar">
        <div className="lesson-i-clock"><span aria-label="Giờ mô phỏng">{clock(state.minutes).time}</span><button type="button" onClick={() => onAction({ type: 'wait', minutes: 5 })}>Chờ 5 phút</button></div>
        <div className="rack-camera-controls" role="group" aria-label="Góc nhìn">
          {viewNames.map(([id, name]) => {
            const blocked = viewBlocked(state, id);
            return <button key={id} type="button" aria-pressed={view === id} disabled={Boolean(blocked)} title={blocked ?? undefined} onClick={() => { look(id); stage.current?.reframe(); }}>{name}</button>;
          })}
        </div>
      </div>
      <div className="rack-scene-feedback" role="status" aria-live="polite"><span aria-hidden="true">↳</span><p>{feedback}</p><strong>{held ? `Đang cầm ${held.label}` : 'Tay đang trống'}</strong></div>
      <div className="rack-scene-stage" ref={host}>
        {failed ? <div className="rack-webgl-error" role="alert"><strong>Không mở được cảnh 3D</strong><span>Trình duyệt này không chạy được WebGL. Hãy thử trình duyệt khác.</span></div> : null}
        {lampText(state, view).length ? <ul className="lesson-i-lamps">{lampText(state, view).map((line) => <li key={line}>{line}</li>)}</ul> : null}
        {question && 'loose' in question && looseDimm && !isLocked(looseDimm) ? (
          <div className="lesson-i-question" role="group" aria-label={`Khe ${question.loose}`}>
            <span>Thanh ở khe {question.loose} đang nằm hờ, lẫy mở.</span>
            <button type="button" onClick={() => choose({ type: 'pull_dimm', slot: question.loose })}>Nhấc ra</button>
            <button type="button" onClick={() => choose({ type: 'press_dimm', slot: question.loose })}>Ấn xuống</button>
            <button type="button" onClick={() => setQuestion(null)}>Bỏ qua</button>
          </div>
        ) : null}
        {inspected && !held ? (
          <div className="lesson-i-question" role="group" aria-label="Nhãn linh kiện">
            <span>{inspected.label}</span>
            <button type="button" onClick={() => choose({ type: 'take_dimm', dimm: inspected.id })}>Cầm lên</button>
            <button type="button" onClick={() => setQuestion(null)}>Bỏ qua</button>
          </div>
        ) : null}
      </div>
      <div className="rack-stage-hint">Bấm vào vật để thao tác. Kéo nền để xoay, lăn chuột hoặc chụm hai ngón để phóng to.</div>
    </section>
  );
}

declare global {
  interface Window {
    __memory3d?: { targets: () => string[]; screenPos: (id: string) => { x: number; y: number } | null; audit: () => ReturnType<typeof auditTargets> };
  }
}
