import { useEffect, useRef, useState } from 'react';
import type { LatLon } from '../lib/geo';
import { geocode } from '../lib/geocode';
import type { RouteCandidate, RouteStyle } from '../lib/routing';
import { DISTANCE_TOLERANCE } from '../lib/routing';
import { estimateSeconds, formatDuration } from '../lib/pace';

type Mode = 'idle' | 'edit' | 'create';

interface Props {
  start: LatLon | null;
  startLabel: string;
  targetKm: number;
  style: RouteStyle;
  paceInput: string;
  paceSecPerKm: number | null;
  loading: boolean;
  progress: string;
  error: string | null;
  note: string | null;
  candidates: RouteCandidate[];
  selectedId: string | null;
  targetM: number;
  mode: Mode;
  isEdited: boolean;
  rerouting: boolean;
  activeDistanceM: number | null;
  activeAscentM: number | null;
  draftClosed: boolean;
  draftVertexCount: number;
  canFinishDraft: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSetStart: (p: LatLon, label: string) => void;
  onTargetChange: (km: number) => void;
  onStyleChange: (s: RouteStyle) => void;
  onPaceChange: (v: string) => void;
  onGenerate: () => void;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDownload: () => void;
  onEnterEdit: () => void;
  onResetEdit: () => void;
  onDoneEdit: () => void;
  onCreate: () => void;
  onClearDraft: () => void;
  onDoneCreate: () => void;
  onToggleClosed: (closed: boolean) => void;
  saved: RouteCandidate[];
  isSaved: (id: string) => boolean;
  onSave: (c: RouteCandidate) => void;
  onUnsave: (id: string) => void;
}

const GEOCODE_DEBOUNCE_MS = 1100; // honour Nominatim's max 1 req/sec policy

const STYLES: { value: RouteStyle; label: string; hint: string }[] = [
  { value: 'balanced', label: 'Balanced', hint: 'Closest to your target distance' },
  { value: 'flattest', label: 'Flattest', hint: 'Least climbing — for easy days' },
  { value: 'riverside', label: 'Riverside', hint: 'Hug nearby water where possible' },
];

export function ControlPanel(props: Props) {
  const {
    start,
    startLabel,
    targetKm,
    style,
    paceInput,
    paceSecPerKm,
    loading,
    progress,
    error,
    note,
    candidates,
    selectedId,
    targetM,
    mode,
    isEdited,
    rerouting,
    activeDistanceM,
    activeAscentM,
    draftClosed,
    draftVertexCount,
    canFinishDraft,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onSetStart,
    onTargetChange,
    onStyleChange,
    onPaceChange,
    onGenerate,
    onNew,
    onSelect,
    onDownload,
    onEnterEdit,
    onResetEdit,
    onDoneEdit,
    onCreate,
    onClearDraft,
    onDoneCreate,
    onToggleClosed,
    saved,
    isSaved,
    onSave,
    onUnsave,
  } = props;

  const [postcode, setPostcode] = useState('');
  const [geoStatus, setGeoStatus] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const locked = mode !== 'idle';

  // Debounced postcode geocoding (max ~1 request/second).
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    abortRef.current?.abort();
    const q = postcode.trim();
    if (q.length < 3) {
      setGeoStatus('');
      return;
    }
    timer.current = setTimeout(async () => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setGeoStatus('Looking up…');
      try {
        const result = await geocode(q, ctrl.signal);
        if (ctrl.signal.aborted) return;
        if (result) {
          onSetStart({ lat: result.lat, lon: result.lon }, result.displayName);
          setGeoStatus(result.displayName);
        } else {
          setGeoStatus('No match found.');
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setGeoStatus('Lookup failed.');
      }
    }, GEOCODE_DEBOUNCE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postcode]);

  const inTolerance = (c: RouteCandidate) =>
    Math.abs(c.distanceM - targetM) / targetM <= DISTANCE_TOLERANCE + 0.01;

  const routeTime = (distanceM: number) =>
    paceSecPerKm != null ? formatDuration(estimateSeconds(distanceM, paceSecPerKm)) : null;

  return (
    <aside className="panel">
      <h1>TowpathLoop</h1>
      <p className="subtitle">Round-trip running routes near Staines-upon-Thames</p>

      <label className="field">
        <span>Start — UK postcode</span>
        <input
          type="text"
          placeholder="e.g. TW18 4RH"
          value={postcode}
          disabled={locked}
          onChange={(e) => setPostcode(e.target.value)}
        />
      </label>
      <p className="hint">…or click the map to set your start point.</p>
      {geoStatus && <p className="geo-status">{geoStatus}</p>}
      {start && (
        <p className="start-coords">
          Start: {start.lat.toFixed(5)}, {start.lon.toFixed(5)}
          {startLabel ? ` — ${startLabel.split(',').slice(0, 2).join(',')}` : ''}
        </p>
      )}

      <div className="field-row">
        <label className="field">
          <span>Target (km)</span>
          <input
            type="number"
            min={1}
            max={42}
            step={0.5}
            value={targetKm}
            disabled={locked}
            onChange={(e) => onTargetChange(parseFloat(e.target.value) || 0)}
          />
        </label>
        <label className="field">
          <span>Pace (min/km)</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="5:30"
            value={paceInput}
            className={paceSecPerKm == null ? 'invalid' : ''}
            onChange={(e) => onPaceChange(e.target.value)}
          />
        </label>
      </div>

      <div className="field">
        <span>Route style</span>
        <div className="segmented" role="radiogroup" aria-label="Route style">
          {STYLES.map((s) => (
            <button
              key={s.value}
              type="button"
              role="radio"
              aria-checked={style === s.value}
              className={`seg${style === s.value ? ' active' : ''}`}
              disabled={locked}
              title={s.hint}
              onClick={() => onStyleChange(s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="hint seg-hint">{STYLES.find((s) => s.value === style)?.hint}</p>
      </div>

      <button className="generate" onClick={onGenerate} disabled={loading || !start || locked}>
        {loading ? 'Generating…' : 'Generate loops'}
      </button>

      {mode === 'idle' && (
        <div className="toolbar">
          <button className="secondary" onClick={onCreate}>
            ✏️ Create route
          </button>
          {candidates.length > 0 && (
            <button className="secondary" onClick={onNew}>
              New
            </button>
          )}
        </div>
      )}

      {loading && <p className="progress">{progress}</p>}
      {error && <p className="error">{error}</p>}
      {note && <p className="note">{note}</p>}

      {mode === 'create' && (
        <div className="builder">
          <h2>New route</h2>
          <p className="edit-hint">
            Click the map to add points. Drag a point to adjust, click it to remove.
            Clicked wrong? Use Undo (⌘Z / Ctrl+Z).
          </p>
          <label className="toggle">
            <input
              type="checkbox"
              checked={draftClosed}
              onChange={(e) => onToggleClosed(e.target.checked)}
            />
            <span>Close loop (return to start)</span>
          </label>
          <p className="builder-readout">
            {draftVertexCount} point{draftVertexCount === 1 ? '' : 's'}
            {canFinishDraft && activeDistanceM != null
              ? ` · ${(activeDistanceM / 1000).toFixed(2)} km · ↗ ${Math.round(activeAscentM ?? 0)} m`
              : ''}
            {canFinishDraft && activeDistanceM != null && routeTime(activeDistanceM)
              ? ` · ⏱ ${routeTime(activeDistanceM)}`
              : ''}
          </p>
          {rerouting && <p className="progress">Re-routing…</p>}
          <div className="edit-actions">
            <button className="secondary" onClick={onUndo} disabled={!canUndo} title="Undo (⌘Z / Ctrl+Z)">
              ↶ Undo
            </button>
            <button className="secondary" onClick={onRedo} disabled={!canRedo} title="Redo (⌘⇧Z / Ctrl+Y)">
              ↷ Redo
            </button>
          </div>
          <div className="edit-actions">
            <button className="secondary" onClick={onClearDraft} disabled={rerouting}>
              Clear
            </button>
            <button className="secondary" onClick={onDoneCreate} disabled={rerouting || !canFinishDraft}>
              Done
            </button>
          </div>
          <button className="download" onClick={onDownload} disabled={!canFinishDraft}>
            Download GPX
          </button>
        </div>
      )}

      {saved.length > 0 && mode !== 'create' && (
        <div className="candidates saved-section">
          <h2>Saved</h2>
          <ul>
            {saved.map((c) => (
              <li
                key={c.id}
                className={`candidate${c.id === selectedId ? ' selected' : ''}`}
                onClick={() => onSelect(c.id)}
              >
                <div className="candidate-rank">★</div>
                <div className="candidate-stats">
                  <div className="dist">{(c.distanceM / 1000).toFixed(2)} km</div>
                  <div className="ascent">↗ {Math.round(c.ascentM)} m ascent</div>
                  {routeTime(c.distanceM) && (
                    <div className="time">⏱ {routeTime(c.distanceM)} at {paceInput}/km</div>
                  )}
                  {c.riversideFraction != null && (
                    <div className="riverside">🌊 {Math.round(c.riversideFraction * 100)}% riverside</div>
                  )}
                </div>
                <button
                  className="star starred"
                  title="Remove from saved"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnsave(c.id);
                  }}
                >
                  ★
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {mode !== 'create' && candidates.length > 0 && (
        <div className="candidates">
          <h2>Routes</h2>
          <ul>
            {candidates.map((c, i) => (
              <li
                key={c.id}
                className={`candidate${c.id === selectedId ? ' selected' : ''}`}
                onClick={() => onSelect(c.id)}
              >
                <div className="candidate-header">
                  <div className="candidate-rank">{c.kind === 'created' ? '✏️' : `#${i + 1}`}</div>
                  <div className="candidate-stats">
                    <div className="dist">
                      {(c.distanceM / 1000).toFixed(2)} km
                      {c.kind === 'created' && <span className="tag"> created</span>}
                      {c.kind !== 'created' && !inTolerance(c) && <span className="off"> (off target)</span>}
                    </div>
                    <div className="ascent">↗ {Math.round(c.ascentM)} m ascent</div>
                    {routeTime(c.distanceM) && (
                      <div className="time">⏱ {routeTime(c.distanceM)} at {paceInput}/km</div>
                    )}
                    {c.riversideFraction != null && (
                      <div className="riverside">🌊 {Math.round(c.riversideFraction * 100)}% riverside</div>
                    )}
                    <div className="profile">via {c.profile}</div>
                  </div>
                  <button
                    className={`star${isSaved(c.id) ? ' starred' : ''}`}
                    title={isSaved(c.id) ? 'Remove from saved' : 'Save route'}
                    onClick={(e) => {
                      e.stopPropagation();
                      isSaved(c.id) ? onUnsave(c.id) : onSave(c);
                    }}
                  >
                    {isSaved(c.id) ? '★' : '☆'}
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {selectedId && (
            <div className="edit-box">
              {isEdited && (
                <p className="edited-summary">
                  ✏️ Edited route — {((activeDistanceM ?? 0) / 1000).toFixed(2)} km · ↗{' '}
                  {Math.round(activeAscentM ?? 0)} m
                  {routeTime(activeDistanceM ?? 0) ? ` · ⏱ ${routeTime(activeDistanceM ?? 0)}` : ''}
                </p>
              )}
              {mode !== 'edit' ? (
                <button className="secondary" onClick={onEnterEdit}>
                  Edit route
                </button>
              ) : (
                <div className="edit-active">
                  <p className="edit-hint">
                    Drag a pin to reshape · click the map to add a point · click a pin to remove it.
                  </p>
                  {rerouting && <p className="progress">Re-routing…</p>}
                  <div className="edit-actions">
                    <button className="secondary" onClick={onResetEdit} disabled={rerouting}>
                      Reset
                    </button>
                    <button className="secondary" onClick={onDoneEdit} disabled={rerouting}>
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button className="download" onClick={onDownload} disabled={!selectedId}>
            Download GPX{isEdited ? ' (edited)' : ''}
          </button>
        </div>
      )}
    </aside>
  );
}
