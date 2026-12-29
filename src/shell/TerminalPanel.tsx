import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import type { LessonCommandResult } from '../lessons/types';
import { getTerminalCursorPosition } from '../terminal/cursor-layout';
import { createLineEditor, parseTerminalData, reduceLineEditor, type LineEditorKey, type LineEditorState } from '../terminal/line-editor';

const CLEAR_SCREEN = '\x1b[2J\x1b[3J\x1b[H';

type AnyCommand = LessonCommandResult<unknown, unknown>;

export function TerminalPanel({ prompt, onCommand, quickCommands = ['help', 'clear'], helpText, phoneFontSize = 13 }: { prompt: string; onCommand: (line: string) => AnyCommand; quickCommands?: string[]; helpText?: ReactNode; /** Lessons that print wide tables ask for smaller text on a phone. */ phoneFontSize?: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const editorRef = useRef<LineEditorState>(createLineEditor());
  const renderedEditorRef = useRef<LineEditorState>(editorRef.current);
  const promptRef = useRef(prompt);
  const commandRef = useRef(onCommand);
  useEffect(() => {
    if (promptRef.current === prompt) return;
    const previousPrompt = promptRef.current;
    const terminal = terminalRef.current;
    if (!terminal) {
      promptRef.current = prompt;
      return;
    }
    moveToInputStart(terminal, renderedEditorRef.current, previousPrompt.length);
    promptRef.current = prompt;
    terminal.write(`${prompt}${editorRef.current.line}`);
    placeCursor(terminal, editorRef.current);
    renderedEditorRef.current = editorRef.current;
  }, [prompt]);
  useEffect(() => { commandRef.current = onCommand; }, [onCommand]);

  const terminalColumns = (terminal: Terminal) => Math.max(1, terminal.cols || 80);
  const moveToInputStart = (terminal: Terminal, editor: LineEditorState, promptLength = promptRef.current.length) => {
    const position = getTerminalCursorPosition(promptLength, editor.line.length, editor.cursor, terminalColumns(terminal));
    if (position.row > 0) terminal.write(`\x1b[${position.row}A`);
    terminal.write('\r\x1b[J');
  };
  const placeCursor = (terminal: Terminal, editor: LineEditorState) => {
    const columns = terminalColumns(terminal);
    const end = getTerminalCursorPosition(promptRef.current.length, editor.line.length, editor.line.length, columns);
    const cursor = getTerminalCursorPosition(promptRef.current.length, editor.line.length, editor.cursor, columns);
    const endsAtBoundary = (promptRef.current.length + editor.line.length) > 0 && (promptRef.current.length + editor.line.length) % columns === 0;
    if (endsAtBoundary) terminal.write('\r\n');
    if (end.row > cursor.row) terminal.write(`\x1b[${end.row - cursor.row}A`);
    terminal.write('\r');
    if (cursor.column > 0) terminal.write(`\x1b[${cursor.column}C`);
  };
  const redraw = useCallback(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;
    const previous = renderedEditorRef.current;
    const editor = editorRef.current;
    moveToInputStart(terminal, previous);
    terminal.write(`${promptRef.current}${editor.line}`);
    placeCursor(terminal, editor);
    renderedEditorRef.current = editor;
  }, []);
  const handleEditorKey = useCallback((key: LineEditorKey) => {
    const terminal = terminalRef.current;
    if (key.type === 'clear') {
      editorRef.current = createLineEditor(editorRef.current.history);
      renderedEditorRef.current = editorRef.current;
      terminal?.write(CLEAR_SCREEN + promptRef.current);
      return;
    }
    const result = reduceLineEditor(editorRef.current, key);
    editorRef.current = result.state;
    if (result.submitted !== undefined) {
      if (!terminal) return;
      if (result.submitted.trim() === 'clear') {
        renderedEditorRef.current = result.state;
        terminal.write(CLEAR_SCREEN + promptRef.current);
        return;
      }
      moveToInputStart(terminal, renderedEditorRef.current);
      terminal.write(`${promptRef.current}${result.submitted}\r\n`);
      const commandResult = commandRef.current(result.submitted);
      if (commandResult.output) terminal.write(`${commandResult.output.replace(/\n/g, '\r\n')}\r\n`);
      const nextPrompt = commandResult.prompt ?? promptRef.current;
      promptRef.current = nextPrompt;
      terminal.write(nextPrompt);
      renderedEditorRef.current = result.state;
    } else redraw();
  }, [redraw]);
  useEffect(() => {
    if (!hostRef.current) return undefined;
    const terminal = new Terminal({ convertEol: true, cursorBlink: true, scrollback: 1200, fontFamily: '"IBM Plex Mono", monospace', fontSize: window.innerWidth <= 480 ? phoneFontSize : 13, theme: { background: '#071118', foreground: '#d8efe8', cursor: '#7af0bd', selectionBackground: '#23494b' } });
    const fitAddon = new FitAddon();
    const loadAddon = (terminal as unknown as { loadAddon?: (addon: FitAddon) => void }).loadAddon;
    loadAddon?.call(terminal, fitAddon);
    // xterm turns Ctrl+C and Ctrl+V into control characters. Leave them to the browser when they mean copy and paste.
    terminal.attachCustomKeyEventHandler?.((event) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return true;
      const key = event.key.toLowerCase();
      return !(key === 'v' || (key === 'c' && terminal.hasSelection()));
    });
    terminal.open(hostRef.current);
    terminalRef.current = terminal;
    terminal.write(promptRef.current);
    renderedEditorRef.current = editorRef.current;
    const fit = () => {
      if (!loadAddon || !hostRef.current || hostRef.current.clientWidth === 0 || hostRef.current.clientHeight === 0) return;
      try { fitAddon.fit(); } catch { /* jsdom and hidden containers can have no measurable viewport */ }
    };
    fit();
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    resizeObserver?.observe(hostRef.current);
    const disposable = terminal.onData((data) => parseTerminalData(data).forEach(handleEditorKey));
    return () => { resizeObserver?.disconnect(); disposable.dispose(); fitAddon.dispose(); terminal.dispose(); terminalRef.current = null; };
  }, [handleEditorKey]);
  const quickInsert = (line: string) => {
    editorRef.current = { ...editorRef.current, line, cursor: line.length, historyIndex: editorRef.current.history.length };
    terminalRef.current?.focus();
    redraw();
  };
  return <section className="panel terminal-panel"><div className="panel-title"><div><span className="eyebrow">BẢNG ĐIỀU KHIỂN</span><h2>Terminal</h2></div><span className="terminal-state">● đã kết nối</span></div>{helpText ? <p className="terminal-help-text">{helpText}</p> : null}<div className="terminal-frame"><div ref={hostRef} className="xterm-host" aria-label="Terminal" /></div><div className="quick-commands" aria-label="Lệnh nhanh"><span className="micro-label">CHÈN NHANH</span>{quickCommands.map((line) => <button key={line} onClick={() => quickInsert(line)}>{line}</button>)}</div></section>;
}
