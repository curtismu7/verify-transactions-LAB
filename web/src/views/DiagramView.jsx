// The Diagram view: the verify-flow diagram from diagram-studio/1 data (rule 17), rendered with
// the shared diagram-kit pieces (ArrowNoLabel edges, EdgeLabels, StepperBar + useRunStepper:
// movable boxes, Simulate, Reset restores positions, speed control). No hand-built layout engine.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import StepperBar from '../diagram-kit/controls/StepperBar.jsx';
import { useRunStepper } from '../diagram-kit/controls/useRunStepper.js';
import { REFIT_EVENT, useFitOnResize } from '../hooks/useFitOnResize.js';
import { ArrowNoLabel, EdgeLabels, FitOpen } from '../diagram-kit/DiagramKit.jsx';
import { sidePoint } from '../diagram-kit/diagramKit.js';
import { api } from '../api.js';
import './PatternDiagram.css';

const FIT = { padding: 0.08 };
const HANDLES = [['t', Position.Top], ['b', Position.Bottom], ['l', Position.Left], ['r', Position.Right]];

function Box({ data }) {
  return (
    <div className={`pat-node pat-node--${data.kind}${data.on ? ' pat-node--on' : ''}`} data-testid={`pat-node-${data.id}`}>
      {HANDLES.map(([k, pos]) => (
        <span key={k}>
          <Handle id={`s-${k}`} type="source" position={pos} className="pat-handle" />
          <Handle id={`t-${k}`} type="target" position={pos} className="pat-handle" />
        </span>
      ))}
      {data.label}
    </div>
  );
}
const nodeTypes = { box: Box };
const edgeTypes = { arrow: ArrowNoLabel };

function sides(a, b) {
  if (!a || !b) return ['r', 'l']; // a box with no position yet: a safe horizontal default, never a crash
  const dx = b.x - a.x; const dy = b.y - a.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? ['r', 'l'] : ['l', 'r']) : (dy > 0 ? ['b', 't'] : ['t', 'b']);
}

function Canvas({ pattern, positions, onMove, stepper }) {
  const ref = useRef(null);
  useFitOnResize(ref, FIT);
  const active = stepper.step >= 0 ? pattern.steps[stepper.step] : null;
  const posOf = (id) => positions[id] || pattern.nodes.find((n) => n.id === id) || { x: 0, y: 0 };
  const nodes = pattern.nodes.map((n) => ({
    id: n.id, type: 'box', position: posOf(n.id), draggable: true,
    data: { id: n.id, label: n.label, kind: n.kind, on: !!active && (active.from === n.id || active.to === n.id) },
  }));
  const edges = pattern.steps.map((s, i) => {
    const [a, b] = sides(posOf(s.from), posOf(s.to));
    const now = stepper.step === i;
    const seen = stepper.step >= 0 && i <= stepper.step;
    return {
      id: `e${i}`, source: s.from, target: s.to, sourceHandle: `s-${a}`, targetHandle: `t-${b}`, type: 'arrow',
      animated: now,
      className: `pat-edge${now ? ' pat-edge--now' : ''}${stepper.step >= 0 && !seen ? ' pat-edge--dim' : ''}`,
      markerEnd: { type: MarkerType.ArrowClosed },
    };
  });
  const labels = pattern.steps.map((s, i) => ({
    id: `e${i}`, text: `${i + 1}. ${s.label}`, source: s.from, target: s.to,
    sourceHandle: edges[i].sourceHandle, targetHandle: edges[i].targetHandle,
    active: stepper.step === i, dim: stepper.step >= 0 && !(i <= stepper.step), prefer: 0,
  }));
  return (
    <div ref={ref} className="pat-canvas" data-testid="pattern-canvas">
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        fitView fitViewOptions={FIT} nodesConnectable={false} minZoom={0.3}
        onNodeDragStop={(_, n) => onMove(n.id, n.position)}
        onNodeDrag={(_, n) => onMove(n.id, n.position)}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} />
        <Controls showInteractive={false} />
        <EdgeLabels items={labels} pointFor={(box, handle) => sidePoint(box, String(handle).split('-')[1])} fallback={{ w: 150, h: 56 }} />
        <FitOpen open={null} closePadding={FIT.padding} />
      </ReactFlow>
    </div>
  );
}

export default function DiagramView({ vertical, present = false }) {
  const [diagram, setDiagram] = useState(null);
  const [error, setError] = useState(null);
  const [resetSignal, setResetSignal] = useState(0);

  useEffect(() => {
    let alive = true;
    api.diagram(vertical).then((d) => { if (alive) { setDiagram(d); setError(null); } }).catch((e) => setError(String(e.message)));
    const onReset = () => setResetSignal((s) => s + 1);
    window.addEventListener('vtl:reset', onReset);
    return () => { alive = false; window.removeEventListener('vtl:reset', onReset); };
  }, [vertical]);

  // Positions initialize WITH the diagram (never an empty map): the canvas renders the same tick
  // the diagram arrives, so no render sees an undefined box position (Step 2 review, finding 1).
  const [positions, setPositions] = useState(() => (diagram ? Object.fromEntries(diagram.nodes.map((n) => [n.id, { x: n.x, y: n.y }])) : {}));
  useEffect(() => {
    if (diagram) setPositions(Object.fromEntries(diagram.nodes.map((n) => [n.id, { x: n.x, y: n.y }])));
  }, [diagram]);

  const pattern = useMemo(() => {
    if (!diagram) return null;
    return {
      title: diagram.title,
      intro: diagram.intro,
      nodes: diagram.nodes.map((n) => {
        const p = positions[n.id] || { x: n.x, y: n.y }; // defensive: a node the map lacks falls back to its data position
        return { id: n.id, label: n.label, kind: n.kind || 'app', x: p.x, y: p.y };
      }),
      steps: diagram.steps,
    };
  }, [diagram, positions]);

  const hopSteps = useMemo(() => (diagram ? diagram.steps.map((s, i) => ({ ...s, n: i + 1, kind: 'tool-call', verdict: 'ok' })) : []), [diagram]);
  const onResetPositions = useCallback(() => {
    if (diagram) setPositions(Object.fromEntries(diagram.nodes.map((n) => [n.id, { x: n.x, y: n.y }])));
    setTimeout(() => window.dispatchEvent(new Event(REFIT_EVENT)), 0);
  }, [diagram]);
  const stepper = useRunStepper(hopSteps, null, onResetPositions);

  // Presenter mode: arrow keys walk the diagram steps (the cimd pattern). Keys typed into a field
  // are ignored, so the run form on another tab never moves the walkthrough.
  useEffect(() => {
    if (!present) return undefined;
    const onKey = (event) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select')) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); stepper.next(); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); stepper.prev(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [present, stepper.next, stepper.prev]);

  if (error) return <div className="notice" data-tone="error" role="alert"><p className="errorPane">{error}</p></div>;
  if (!diagram || !pattern) return <p className="empty">Loading the diagram…</p>;

  const step = stepper.step >= 0 ? pattern.steps[stepper.step] : null;

  return (
    <section className="pat" aria-label={pattern.title} data-testid="diagram-view">
      <h2 className="pat__title">{pattern.title}</h2>
      <p className="intro">{pattern.intro}</p>
      {/* ui-pattern: allow P9 the shared StepperBar's go button is this view's red primary action (diagram-controls.css) */}
      <StepperBar stepper={stepper} live />
      {step && (
        <article className="track__now" data-testid="pattern-now">
          <h3>Step {stepper.step + 1}: {step.label}</h3>
          <p>{step.say}</p>
        </article>
      )}
      <ReactFlowProvider>
        <Canvas pattern={pattern} positions={positions} onMove={(id, p) => setPositions((cur) => ({ ...cur, [id]: { x: p.x, y: p.y } }))} stepper={stepper} />
      </ReactFlowProvider>
      <p className="keys">
        Drag any box.
        {/* ui-pattern: allow P9 the shared StepperBar's Simulate button is this view's primary; this text-link Reset is not an action button */}
        <button type="button" className="link" onClick={onResetPositions} data-testid="pattern-reset">Reset positions</button>
      </p>
    </section>
  );
}
