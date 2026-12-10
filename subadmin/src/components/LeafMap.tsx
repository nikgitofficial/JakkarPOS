'use client';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useRef } from 'react';

export type MapMarker = { id: string; lat: number; lng: number; color: string; radius?: number; label?: string; popup?: string; ring?: boolean };
export type MapLine = { points: [number, number][]; color?: string };

/** Plain-leaflet map. Markers are circleMarkers so no image assets are needed. `popup` is trusted HTML (callers escape). */
export default function LeafMap({ markers, line, focusId, fitKey, onSelect, height = 480 }: { markers: MapMarker[]; line?: MapLine; focusId?: string | null; fitKey?: string; onSelect?: (id: string) => void; height?: number | string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const byId = useRef(new Map<string, L.CircleMarker>());
  const fitted = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true }).setView([14.5995, 120.9842], 11); // Metro Manila
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    setTimeout(() => m.invalidateSize(), 50);
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, g = layer.current; if (!m || !g) return;
    g.clearLayers(); byId.current.clear();
    const bounds: L.LatLngExpression[] = [];
    if (line && line.points.length > 1) { L.polyline(line.points, { color: line.color ?? '#2563eb', weight: 4, opacity: 0.8 }).addTo(g); bounds.push(...line.points); }
    for (const k of markers) {
      const c = L.circleMarker([k.lat, k.lng], { radius: k.radius ?? 9, color: '#fff', weight: 2, fillColor: k.color, fillOpacity: 0.95 }).addTo(g);
      if (k.label) c.bindTooltip(k.label, { direction: 'top' });
      if (k.popup) c.bindPopup(k.popup);
      if (onSelect) c.on('click', () => onSelect(k.id));
      byId.current.set(k.id, c); bounds.push([k.lat, k.lng]);
    }
    if (bounds.length && fitted.current !== fitKey) { m.fitBounds(L.latLngBounds(bounds), { padding: [40, 40], maxZoom: 16 }); fitted.current = fitKey; }
  }, [markers, line, fitKey, onSelect]);

  useEffect(() => {
    const m = map.current; if (!m || !focusId) return;
    const c = byId.current.get(focusId); if (!c) return;
    m.setView(c.getLatLng(), Math.max(m.getZoom(), 15), { animate: true }); c.openPopup();
  }, [focusId]);

  return <div ref={el} style={{ height, width: '100%' }} className="z-0 overflow-hidden rounded-lg border border-ink-200" />;
}
