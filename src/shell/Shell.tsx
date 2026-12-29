import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LessonDefinition, LessonCommandResult } from '../lessons/types';
import { lessonA } from '../lessons/a';
import { lessonB } from '../lessons/b';
import { lessonC } from '../lessons/c';
import { lessonD } from '../lessons/d';
import { lessonE } from '../lessons/e';
import { lessonF } from '../lessons/f';
import { lessonG } from '../lessons/g';
import { lessonH } from '../lessons/h';
import { lessonI } from '../lessons/i';
import { LessonMenu } from './LessonMenu';
import { hintSetKey, loadProgress, saveProgress, type HintLevels } from './progress';
import { ResultScreen } from './ResultScreen';

const lessons = [lessonA, lessonB, lessonC, lessonD, lessonE, lessonF, lessonG, lessonH, lessonI] as Array<LessonDefinition<any, any>>;
type Route = '' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i';

function routeFromHash(hash: string): Route {
  const match = hash.match(/^#\/bai\/([abcdefghi])$/);
  return match ? match[1] as Route : '';
}

function goTo(route: Route): void {
  window.location.hash = route ? `#/bai/${route}` : '';
}

function opensFullscreen(id: string): boolean {
  return new Set(['c', 'd', 'e', 'f', 'g', 'h', 'i']).has(id);
}

export default function Shell() {
  const [route, setRoute] = useState<Route>(() => routeFromHash(window.location.hash));
  useEffect(() => {
    const onHashChange = () => setRoute(routeFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const lesson = lessons.find((item) => item.id === route);
  return <main className="app-shell"><header className="topbar"><div className="brand-lockup"><span className="brand-sigil">N</span><span><b>NEBULA</b><small>HỆ THỐNG HUẤN LUYỆN</small></span></div><div className="topbar-status"><span className="signal"><i /> MÔ PHỎNG ONLINE</span><span>BẢN DỰNG A.02</span></div></header><div className="page-wrap">{!lesson ? <LessonMenu lessons={lessons} onSelect={(id) => goTo(id as Route)} /> : <LessonRoute key={lesson.id} lesson={lesson} onBack={() => goTo('')} />}</div></main>;
}

function LessonRoute({ lesson, onBack }: { lesson: LessonDefinition<any, any>; onBack: () => void }) {
  const initial = useMemo(() => loadProgress(lesson), [lesson]);
  const [state, setState] = useState(initial.state);
  const [actions, setActions] = useState<any[]>(initial.actions);
  const [hintsUsed, setHintsUsed] = useState(initial.hintsUsed);
  const [hintLevels, setHintLevels] = useState<HintLevels>(initial.hintLevels);
  const [lessonFullscreen, setLessonFullscreen] = useState(() => {
    if (!opensFullscreen(lesson.id)) return false;
    try { return window.localStorage.getItem(`nebula-lesson-${lesson.id}-fullscreen`) !== 'false'; } catch { return true; }
  });
  const [feedback, setFeedback] = useState('Sẵn sàng nhận ticket.');
  const [pendingReset, setPendingReset] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const stateRef = useRef(state);
  const actionsRef = useRef(actions);
  const hintsTotalRef = useRef(hintsUsed);
  const hintLevelsRef = useRef<HintLevels>(hintLevels);
  const hints = lesson.hints(state);
  const currentHintKey = hintSetKey(hints);
  const currentHintLevel = hintLevels[currentHintKey] ?? 0;

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { actionsRef.current = actions; }, [actions]);
  useEffect(() => { hintsTotalRef.current = hintsUsed; }, [hintsUsed]);
  useEffect(() => { hintLevelsRef.current = hintLevels; }, [hintLevels]);

  const persist = useCallback((nextActions: any[], nextHints: number, nextHintLevels: HintLevels) => {
    saveProgress(lesson, nextActions, nextHints, undefined, nextHintLevels);
  }, [lesson]);

  const commit = useCallback((transition: { state: any; events: unknown[]; ok: boolean }, action: any): boolean => {
    const event = transition.events.at(-1) as { message?: string } | undefined;
    if (!transition.ok) {
      setFeedback(event?.message ?? 'Thao tác bị từ chối.');
      return false;
    }
    const nextActions = [...actionsRef.current, action];
    stateRef.current = transition.state;
    actionsRef.current = nextActions;
    setState(transition.state);
    setActions(nextActions);
    persist(nextActions, hintsTotalRef.current, hintLevelsRef.current);
    setFeedback(event?.message ?? 'Đã ghi nhận thao tác.');
    return true;
  }, [persist]);

  const dispatch = useCallback((action: any) => {
    commit(lesson.apply(stateRef.current, action), action);
  }, [commit, lesson]);

  const command = useCallback((line: string): LessonCommandResult<any, any> => {
    const result = lesson.runCommand ? lesson.runCommand(stateRef.current, line) : { state: stateRef.current, output: '', events: [], ok: false };
    if (result.ok && result.action) commit(result, result.action);
    else if (!result.ok) setFeedback(result.output || 'Lệnh bị từ chối.');
    return { ...result, prompt: lesson.prompt(result.state) };
  }, [commit, lesson]);

  const reset = useCallback(() => {
    try { window.localStorage.removeItem(lesson.storageKey); } catch { /* no-op */ }
    const fresh = lesson.createState();
    stateRef.current = fresh;
    actionsRef.current = [];
    hintsTotalRef.current = 0;
    hintLevelsRef.current = {};
    setState(fresh);
    setActions([]);
    setHintsUsed(0);
    setHintLevels({});
    setFeedback('Đã làm lại từ đầu.');
    setPendingReset(false);
    setRunKey((value) => value + 1);
  }, [lesson]);

  const revealHint = () => {
    const next = Math.min(hints.length, (hintLevelsRef.current[currentHintKey] ?? 0) + 1);
    if (next === (hintLevelsRef.current[currentHintKey] ?? 0)) return;
    const nextLevels = { ...hintLevelsRef.current, [currentHintKey]: next };
    const nextTotal = hintsTotalRef.current + 1;
    hintLevelsRef.current = nextLevels;
    hintsTotalRef.current = nextTotal;
    setHintLevels(nextLevels);
    setHintsUsed(nextTotal);
    persist(actionsRef.current, nextTotal, nextLevels);
  };

  const closed = lesson.isClosed(state);
  const toggleLessonFullscreen = () => {
    setLessonFullscreen((current) => {
      const next = !current;
      try { window.localStorage.setItem(`nebula-lesson-${lesson.id}-fullscreen`, String(next)); } catch { /* no-op */ }
      return next;
    });
  };
  const hintContent = <>
    <div className="drawer-hint-summary"><span className="eyebrow">HỖ TRỢ THEO TRẠNG THÁI</span><strong>Gợi ý</strong><p>{currentHintLevel ? `${currentHintLevel}/${hints.length} mức đã mở` : 'Chỉ hiện khi bạn chủ động yêu cầu.'}</p></div>
    <button className="button button-quiet" onClick={revealHint} disabled={currentHintLevel >= hints.length}>Gợi ý ({Math.min(currentHintLevel + 1, hints.length)}/{hints.length})</button>
    {currentHintLevel > 0 ? <ol>{hints.slice(0, currentHintLevel).map((hint: string) => <li key={hint}>{hint}</li>)}</ol> : null}
  </>;
  const workbench = <div key={runKey}><lesson.Workbench
    state={state}
    prompt={lesson.prompt(state)}
    feedback={feedback}
    ticket={lesson.ticket?.(state)}
    dispatch={dispatch}
    command={command}
    notify={setFeedback}
    onRequestReset={() => setPendingReset(true)}
    fullscreen={opensFullscreen(lesson.id) ? lessonFullscreen : false}
    onToggleFullscreen={opensFullscreen(lesson.id) ? toggleLessonFullscreen : undefined}
    onBackToLessons={opensFullscreen(lesson.id) ? onBack : undefined}
    hintContent={opensFullscreen(lesson.id) ? hintContent : undefined}
  /></div>;
  const fullscreenLesson = opensFullscreen(lesson.id) && lessonFullscreen && !closed;
  return <>
    <div className={`lesson-route ${fullscreenLesson ? 'is-fullscreen-route' : ''}`}>
      {fullscreenLesson ? <div className="sr-only"><h1>{lesson.heroTitle ?? lesson.title}</h1><p>{lesson.heroSummary ?? lesson.shortSummary}</p></div> : null}
      {!fullscreenLesson ? <>
        <div className="lesson-nav"><button className="button button-quiet" onClick={onBack}>← Danh sách bài</button><span className="lesson-route-label">BÀI {lesson.id.toUpperCase()}</span></div>
        <section className="hero"><div><span className="eyebrow">PHÒNG HELPDESK / THỰC HÀNH</span><h1>{lesson.heroTitle ?? lesson.title}</h1><p>{lesson.heroSummary ?? lesson.shortSummary}</p></div>{lesson.heroReadout?.(state) ? <div className="hero-readout"><span>{lesson.heroReadout(state)?.label}</span><strong>{lesson.heroReadout(state)?.value}</strong><small>{lesson.heroReadout(state)?.detail}</small></div> : null}</section>
      </> : null}
      {closed ? <ResultScreen lesson={lesson} state={state} hintsUsed={hintsUsed} onReset={() => setPendingReset(true)} /> : <>
        {!fullscreenLesson ? <div className="hint-panel"><div><span className="eyebrow">HỖ TRỢ THEO TRẠNG THÁI</span><strong>Gợi ý</strong><p>{currentHintLevel ? `${currentHintLevel}/${hints.length} mức đã mở` : 'Chỉ hiện khi bạn chủ động yêu cầu.'}</p></div><button className="button button-quiet" onClick={revealHint} disabled={currentHintLevel >= hints.length}>Gợi ý ({Math.min(currentHintLevel + 1, hints.length)}/{hints.length})</button>{currentHintLevel > 0 ? <ol>{hints.slice(0, currentHintLevel).map((hint: string) => <li key={hint}>{hint}</li>)}</ol> : null}</div> : null}
        {workbench}
      </>}
    </div>
    {pendingReset ? <div className="modal-backdrop" role="presentation"><div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="shell-reset-title"><span className="modal-mark">↺</span><h2 id="shell-reset-title">Làm lại mô phỏng?</h2><p>Tiến độ và các gợi ý đã mở sẽ bị xóa.</p><div className="modal-actions"><button className="button button-quiet" onClick={() => setPendingReset(false)}>Hủy</button><button className="button button-danger" onClick={reset}>Xác nhận làm lại</button></div></div></div> : null}
  </>;
}
