import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
} from 'chart.js';
import { haversineMeters, type TrackPoint } from '../lib/geo';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip);

export function ElevationChart({ route }: { route: { points: TrackPoint[] } | null }) {
  if (!route || route.points.length < 2) {
    return <div className="chart-empty">Select a loop to see its elevation profile.</div>;
  }

  // Cumulative distance (km) along the route for the x-axis.
  const labels: string[] = [];
  const elevations: number[] = [];
  let cum = 0;
  for (let i = 0; i < route.points.length; i++) {
    if (i > 0) cum += haversineMeters(route.points[i - 1], route.points[i]);
    labels.push((cum / 1000).toFixed(2));
    elevations.push(route.points[i].ele);
  }

  return (
    <Line
      data={{
        labels,
        datasets: [
          {
            label: 'Elevation (m)',
            data: elevations,
            borderColor: '#38bdf8',
            backgroundColor: 'rgba(56, 189, 248, 0.15)',
            fill: true,
            pointRadius: 0,
            borderWidth: 2,
            tension: 0.3,
          },
        ],
      }}
      options={{
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: (items) => `${items[0].label} km`,
              label: (item) => `${Number(item.raw).toFixed(0)} m`,
            },
          },
        },
        scales: {
          x: {
            title: { display: true, text: 'Distance (km)', color: '#94a3b8' },
            ticks: { color: '#94a3b8', maxTicksLimit: 8 },
            grid: { color: 'rgba(148,163,184,0.1)' },
          },
          y: {
            title: { display: true, text: 'Elevation (m)', color: '#94a3b8' },
            ticks: { color: '#94a3b8' },
            grid: { color: 'rgba(148,163,184,0.1)' },
          },
        },
      }}
    />
  );
}
