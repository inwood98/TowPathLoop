import { MapContainer, TileLayer, Marker, Polyline, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import type { LatLon, TrackPoint } from '../lib/geo';
import { computeKmPositions } from '../lib/geo';
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../config';

// Default Leaflet marker icons reference asset files that Vite won't resolve;
// point them at the CDN copies so the marker actually renders.
const markerIcon = L.icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

// Small draggable dot used for editable via / draft points.
const viaIcon = L.divIcon({
  className: 'via-marker',
  html: '<span></span>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

/** Editable markers shared by edit and create modes. */
export interface MarkerSet {
  points: LatLon[];
  /** Indices within `points` that are draggable / removable. */
  draggable: number[];
  /** Index to render as the big start pin (null = none / shown separately). */
  startIndex: number | null;
}

function MapClicks({ onMapClick }: { onMapClick: (p: LatLon) => void }) {
  useMapEvents({
    click(e) {
      onMapClick({ lat: e.latlng.lat, lon: e.latlng.lng });
    },
  });
  return null;
}

/**
 * Fit the map to the route, but only when `fitKey` changes (a new candidate is
 * generated or selected) — not on every reroute, so editing/building doesn't
 * make the map jump around.
 */
function FitToRoute({ points, fitKey }: { points: TrackPoint[] | null; fitKey: string | null }) {
  const map = useMap();
  useEffect(() => {
    if (!points || points.length === 0) return;
    const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number]));
    map.fitBounds(bounds, { padding: [30, 30] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  return null;
}

function KmMarkers({ points }: { points: TrackPoint[] | null }) {
  if (!points || points.length < 2) return null;
  const positions = computeKmPositions(points);
  return (
    <>
      {positions.map(({ lat, lon, km }) => (
        <Marker
          key={km}
          position={[lat, lon]}
          icon={L.divIcon({
            className: '',
            html: `<div class="km-marker">${km}</div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          })}
          interactive={false}
        />
      ))}
    </>
  );
}

interface Props {
  start: LatLon | null;
  routePoints: TrackPoint[] | null;
  fitKey: string | null;
  markers: MarkerSet | null;
  onMapClick: (p: LatLon) => void;
  onMarkerDrag: (index: number, p: LatLon) => void;
  onMarkerClick: (index: number) => void;
}

export function MapView({
  start,
  routePoints,
  fitKey,
  markers,
  onMapClick,
  onMarkerDrag,
  onMarkerClick,
}: Props) {
  const polyline = routePoints
    ? routePoints.map((p) => [p.lat, p.lon] as [number, number])
    : [];

  return (
    <MapContainer
      center={[DEFAULT_CENTER.lat, DEFAULT_CENTER.lon]}
      zoom={DEFAULT_ZOOM}
      className="map"
      scrollWheelZoom
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapClicks onMapClick={onMapClick} />
      <FitToRoute points={routePoints} fitKey={fitKey} />
      {start && <Marker position={[start.lat, start.lon]} icon={markerIcon} />}
      {polyline.length > 1 && (
        <Polyline positions={polyline} pathOptions={{ color: '#38bdf8', weight: 5, opacity: 0.9 }} />
      )}
      <KmMarkers points={routePoints} />
      {markers?.points.map((pt, i) =>
        markers.draggable.includes(i) ? (
          <Marker
            key={i}
            position={[pt.lat, pt.lon]}
            icon={i === markers.startIndex ? markerIcon : viaIcon}
            draggable
            eventHandlers={{
              dragend: (e) => {
                const ll = (e.target as L.Marker).getLatLng();
                onMarkerDrag(i, { lat: ll.lat, lon: ll.lng });
              },
              click: () => onMarkerClick(i),
            }}
          />
        ) : null,
      )}
    </MapContainer>
  );
}
