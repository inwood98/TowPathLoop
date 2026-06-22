import { useEffect, useMemo, useRef, useState } from 'react';
import { MapView, type MarkerSet } from './components/MapView';
import { ControlPanel } from './components/ControlPanel';
import { ElevationChart } from './components/ElevationChart';
import type { LatLon, TrackPoint } from './lib/geo';
import {
  generateLoops,
  type RouteCandidate,
  type RouteStyle,
} from './lib/routing';
import {
  reroute,
  insertVia,
  moveVia,
  deleteVia,
  viaIndices,
  appendVertex,
  moveVertex,
  deleteVertex,
  draftControlPoints,
  type EditableRoute,
  type DraftRoute,
} from './lib/editing';
import { fetchNearbyWater, nearestWaterBearing } from './lib/water';
import { parsePaceToSecPerKm } from './lib/pace';
import { useSavedRoutes } from './lib/savedRoutes';
import { buildGpx, downloadGpx } from './lib/gpx';
import { DEFAULT_CENTER, DEFAULT_TARGET_KM } from './config';

type Mode = 'idle' | 'edit' | 'create';

/** A route that can be drawn / charted / exported — candidate, edited, or draft. */
export interface ActiveRoute {
  points: TrackPoint[];
  distanceM: number;
  ascentM: number;
}

/** One step of builder undo/redo history: the draft and its routed result. */
interface DraftSnapshot {
  draft: DraftRoute;
  route: EditableRoute | null;
}

export default function App() {
  const [start, setStart] = useState<LatLon | null>(DEFAULT_CENTER);
  const [startLabel, setStartLabel] = useState('Staines-upon-Thames');
  const [targetKm, setTargetKm] = useState(DEFAULT_TARGET_KM);
  const [style, setStyle] = useState<RouteStyle>('flattest');
  const [paceInput, setPaceInput] = useState('06:00'); // min/km

  const [candidates, setCandidates] = useState<RouteCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Edit / create state.
  const [mode, setMode] = useState<Mode>('idle');
  const [editControlPoints, setEditControlPoints] = useState<LatLon[] | null>(null);
  const [editedRoute, setEditedRoute] = useState<EditableRoute | null>(null);
  const [draft, setDraft] = useState<DraftRoute | null>(null);
  const [draftRoute, setDraftRoute] = useState<EditableRoute | null>(null);
  const [rerouting, setRerouting] = useState(false);

  // Undo/redo history for the route builder. Each committed change pushes a
  // snapshot; historyIndex points at the current one.
  const [draftHistory, setDraftHistory] = useState<DraftSnapshot[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const canUndo = mode === 'create' && historyIndex > 0;
  const canRedo = mode === 'create' && historyIndex < draftHistory.length - 1;

  const abortRef = useRef<AbortController | null>(null);
  const editAbortRef = useRef<AbortController | null>(null);

  const { saved, saveRoute, unsaveRoute, isSaved } = useSavedRoutes();

  const selectedCandidate = useMemo(() => {
    const all = [...candidates, ...saved.filter((s) => !candidates.some((c) => c.id === s.id))];
    return all.find((c) => c.id === selectedId) ?? null;
  }, [candidates, saved, selectedId]);

  // What the map / chart / GPX use.
  const activeRoute: ActiveRoute | null =
    mode === 'create' ? draftRoute : editedRoute ?? selectedCandidate;
  const isEdited = mode !== 'create' && editedRoute != null;

  const resetTransient = () => {
    editAbortRef.current?.abort();
    setMode('idle');
    setEditControlPoints(null);
    setEditedRoute(null);
    setDraft(null);
    setDraftRoute(null);
    setRerouting(false);
    setDraftHistory([]);
    setHistoryIndex(0);
  };

  const handleSetStart = (p: LatLon, label = '') => {
    if (mode !== 'idle') return; // start is locked while editing / building
    setStart(p);
    if (label) setStartLabel(label);
  };

  const handleSelect = (id: string) => {
    if (id === selectedId && mode === 'idle') return;
    resetTransient();
    setSelectedId(id);
  };

  /** Clear results and any draft/edit back to a clean slate (keeps inputs). */
  const handleNew = () => {
    abortRef.current?.abort();
    resetTransient();
    setCandidates([]);
    setSelectedId(null);
    setError(null);
    setNote(null);
  };

  const handleGenerate = async () => {
    if (!start) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    resetTransient();
    setLoading(true);
    setError(null);
    setNote(null);
    setCandidates([]);
    setSelectedId(null);
    setProgress('Starting…');

    try {
      let water = null;
      let waterBearing: number | null = null;
      if (style === 'riverside') {
        setProgress('Finding nearby water…');
        water = await fetchNearbyWater(start, targetKm, undefined, ctrl.signal);
        if (ctrl.signal.aborted) return;
        if (water) {
          waterBearing = nearestWaterBearing(start, water);
        } else {
          setNote('No waterway found nearby — generating standard loops instead.');
        }
      }

      const result = await generateLoops({
        start,
        targetKm,
        style,
        water,
        waterBearing,
        onProgress: setProgress,
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      if (result.length === 0) {
        setError('No valid loop found here. Try a different start point or distance.');
      } else {
        setCandidates(result);
        setSelectedId(result[0].id);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(`Generation failed: ${(err as Error).message}`);
      }
    } finally {
      setLoading(false);
      setProgress('');
    }
  };

  // --- Editing a generated/created route ---

  const handleEnterEdit = () => {
    if (!selectedCandidate) return;
    setNote(null);
    setMode('edit');
    setEditControlPoints(selectedCandidate.controlPoints);
  };

  const handleResetEdit = () => {
    if (!selectedCandidate) return;
    editAbortRef.current?.abort();
    setEditControlPoints(selectedCandidate.controlPoints);
    setEditedRoute(null);
    setRerouting(false);
    setNote(null);
  };

  const handleDoneEdit = () => {
    editAbortRef.current?.abort();
    setMode('idle');
    setRerouting(false);
  };

  const applyEdit = async (nextControlPoints: LatLon[]) => {
    editAbortRef.current?.abort();
    const ctrl = new AbortController();
    editAbortRef.current = ctrl;
    setRerouting(true);
    setNote(null);
    try {
      const result = await reroute(nextControlPoints, undefined, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (!result) {
        setNote("Couldn't route through there — change discarded.");
        return;
      }
      setEditControlPoints(result.controlPoints);
      setEditedRoute(result);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setNote(`Re-routing failed: ${(err as Error).message}`);
      }
    } finally {
      setRerouting(false);
    }
  };

  // --- Creating a route from scratch ---

  const startDraft = () => {
    const empty: DraftRoute = { vertices: [], closed: false };
    setDraft(empty);
    setDraftRoute(null);
    setDraftHistory([{ draft: empty, route: null }]);
    setHistoryIndex(0);
  };

  const handleCreate = () => {
    editAbortRef.current?.abort();
    setEditedRoute(null);
    setEditControlPoints(null);
    setNote(null);
    setRerouting(false);
    startDraft();
    setMode('create');
  };

  const handleClearDraft = () => {
    editAbortRef.current?.abort();
    setRerouting(false);
    setNote(null);
    startDraft();
  };

  const handleDoneCreate = () => {
    if (!draft || !draftRoute) {
      setMode('idle');
      setDraft(null);
      setDraftRoute(null);
      setDraftHistory([]);
      setHistoryIndex(0);
      return;
    }
    const created: RouteCandidate = {
      id: `created-${Date.now()}`,
      kind: 'created',
      seedBearing: 0,
      profile: draftRoute.profile,
      points: draftRoute.points,
      controlPoints: draftRoute.controlPoints,
      distanceM: draftRoute.distanceM,
      ascentM: draftRoute.ascentM,
    };
    setCandidates((prev) => [created, ...prev]);
    setSelectedId(created.id);
    setMode('idle');
    setDraft(null);
    setDraftRoute(null);
    setDraftHistory([]);
    setHistoryIndex(0);
  };

  /** Commit a draft change and push it onto the undo history. */
  const commitDraft = (next: DraftRoute, route: EditableRoute | null) => {
    setDraft(next);
    setDraftRoute(route);
    // Drop any redo branch, then append the new snapshot.
    setDraftHistory((h) => [...h.slice(0, historyIndex + 1), { draft: next, route }]);
    setHistoryIndex((i) => i + 1);
  };

  /** Apply a draft change: reroute when there are 2+ control points. */
  const applyDraft = async (next: DraftRoute) => {
    setNote(null);
    const cps = draftControlPoints(next);
    if (cps.length < 2) {
      commitDraft(next, null);
      return;
    }
    editAbortRef.current?.abort();
    const ctrl = new AbortController();
    editAbortRef.current = ctrl;
    setRerouting(true);
    try {
      const result = await reroute(cps, undefined, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (!result) {
        setNote("Couldn't route through there — point discarded.");
        return;
      }
      commitDraft(next, result);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setNote(`Re-routing failed: ${(err as Error).message}`);
      }
    } finally {
      setRerouting(false);
    }
  };

  const restoreSnapshot = (index: number) => {
    editAbortRef.current?.abort();
    setRerouting(false);
    setNote(null);
    const snap = draftHistory[index];
    setHistoryIndex(index);
    setDraft(snap.draft);
    setDraftRoute(snap.route);
  };

  const handleUndo = () => {
    if (!canUndo) return;
    restoreSnapshot(historyIndex - 1);
  };

  const handleRedo = () => {
    if (!canRedo) return;
    restoreSnapshot(historyIndex + 1);
  };

  // Keyboard shortcuts: ⌘Z / Ctrl+Z to undo, ⌘⇧Z / Ctrl+Y to redo (builder only).
  useEffect(() => {
    if (mode !== 'create') return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, historyIndex, draftHistory]);

  // --- Map interaction routing (depends on mode) ---

  const handleMapClick = (p: LatLon) => {
    if (mode === 'create' && draft) applyDraft(appendVertex(draft, p));
    else if (mode === 'edit' && editControlPoints) applyEdit(insertVia(editControlPoints, p));
    else handleSetStart(p);
  };

  const handleMarkerDrag = (index: number, p: LatLon) => {
    if (mode === 'create' && draft) applyDraft(moveVertex(draft, index, p));
    else if (mode === 'edit' && editControlPoints) applyEdit(moveVia(editControlPoints, index, p));
  };

  const handleMarkerClick = (index: number) => {
    if (mode === 'create' && draft) applyDraft(deleteVertex(draft, index));
    else if (mode === 'edit' && editControlPoints) applyEdit(deleteVia(editControlPoints, index));
  };

  const handleToggleClosed = (closed: boolean) => {
    if (mode === 'create' && draft) applyDraft({ ...draft, closed });
  };

  const handleDownload = () => {
    if (!activeRoute) return;
    const tag = mode === 'create' || isCreated(selectedCandidate) ? 'created' : isEdited ? 'edited' : 'loop';
    const name = `TowpathLoop ${(activeRoute.distanceM / 1000).toFixed(1)}km ${tag}`;
    const gpx = buildGpx(activeRoute.points, name);
    downloadGpx(gpx, name.replace(/\s+/g, '_'));
  };

  // Markers for the map: edit vias, or draft vertices.
  const markers: MarkerSet | null =
    mode === 'edit' && editControlPoints
      ? { points: editControlPoints, draggable: viaIndices(editControlPoints), startIndex: null }
      : mode === 'create' && draft
        ? {
            points: draft.vertices,
            draggable: draft.vertices.map((_, i) => i),
            startIndex: draft.vertices.length ? 0 : null,
          }
        : null;

  return (
    <div className="layout">
      <ControlPanel
        start={start}
        startLabel={startLabel}
        targetKm={targetKm}
        style={style}
        paceInput={paceInput}
        paceSecPerKm={parsePaceToSecPerKm(paceInput)}
        loading={loading}
        progress={progress}
        error={error}
        note={note}
        candidates={candidates}
        selectedId={selectedId}
        targetM={targetKm * 1000}
        mode={mode}
        isEdited={isEdited}
        rerouting={rerouting}
        activeDistanceM={activeRoute?.distanceM ?? null}
        activeAscentM={activeRoute?.ascentM ?? null}
        draftClosed={draft?.closed ?? false}
        draftVertexCount={draft?.vertices.length ?? 0}
        canFinishDraft={draftRoute != null}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSetStart={handleSetStart}
        onTargetChange={setTargetKm}
        onStyleChange={setStyle}
        onPaceChange={setPaceInput}
        onGenerate={handleGenerate}
        onNew={handleNew}
        onSelect={handleSelect}
        onDownload={handleDownload}
        onEnterEdit={handleEnterEdit}
        onResetEdit={handleResetEdit}
        onDoneEdit={handleDoneEdit}
        onCreate={handleCreate}
        onClearDraft={handleClearDraft}
        onDoneCreate={handleDoneCreate}
        onToggleClosed={handleToggleClosed}
        saved={saved}
        isSaved={isSaved}
        onSave={saveRoute}
        onUnsave={unsaveRoute}
      />
      <main className="content">
        <MapView
          start={mode === 'create' ? null : start}
          routePoints={activeRoute?.points ?? null}
          fitKey={selectedId}
          markers={markers}
          onMapClick={handleMapClick}
          onMarkerDrag={handleMarkerDrag}
          onMarkerClick={handleMarkerClick}
        />
        <div className="chart-wrap">
          <ElevationChart route={activeRoute} />
        </div>
      </main>
    </div>
  );
}

function isCreated(c: RouteCandidate | null): boolean {
  return c?.kind === 'created';
}
