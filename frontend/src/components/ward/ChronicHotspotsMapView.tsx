import React, { useState, useMemo, useEffect } from 'react';
import {
  MapContainer,
  TileLayer,
  Circle,
  Polygon,
  Marker,
  Tooltip,
  useMap
} from 'react-leaflet';
import L from 'leaflet';
import {
  MapPin,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Plus,
  Navigation,
  Flame,
  RotateCcw
} from 'lucide-react';
import { ChronicHotspotSuggestion } from '../../types/index.js';
import { getCategoryColor } from './categoryColors.js';
import { OFFICIAL_NAVSARI_WARDS_GEOJSON } from '../../config/mapConfig.js';
import { getWardLandmarks, createGeographicLandmarkIcon } from '../../config/wardLandmarks.js';

interface ChronicHotspotsMapViewProps {
  wardNumber: number;
  hotspots: ChronicHotspotSuggestion[];
  onCreateCommunityProblem: (
    title: string,
    category: string,
    location: string,
    landmark: string,
    diagnosis: string,
    remediation: string,
    lat: number,
    lng: number
  ) => void;
  actionLoadingId?: string;
}

const WORLD_MASK_RING: [number, number][] = [
  [85, -180],
  [85, 180],
  [-85, 180],
  [-85, -180]
];

function toSafeNavsariLatLng(a: number, b: number): [number, number] | null {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) return null;
  if (Math.abs(a) > 50 && Math.abs(b) < 50) return [b, a];
  return [a, b];
}

function getPolygonLatLngs(wardFeature: any): [number, number][] {
  const ring = wardFeature?.geometry?.coordinates?.[0];
  if (!Array.isArray(ring)) return [];
  const pts = ring
    .map((pt: number[]) => toSafeNavsariLatLng(Number(pt?.[1]), Number(pt?.[0])))
    .filter((pt): pt is [number, number] => pt !== null);
  if (pts.length >= 4 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) {
    return pts.slice(0, -1);
  }
  return pts;
}

function isPointInLatLngPolygon(lat: number, lng: number, polygon: [number, number][]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i][0];
    const xi = polygon[i][1];
    const yj = polygon[j][0];
    const xj = polygon[j][1];
    const intersect = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function projectPointIntoWard(
  rawLat: any,
  rawLng: any,
  polygon: [number, number][],
  center: [number, number],
  fallbackIdx: number
): [number, number] {
  const parsed = toSafeNavsariLatLng(Number(rawLat), Number(rawLng));
  if (parsed) {
    const [lat, lng] = parsed;
    if (lat >= 20.85 && lat <= 21.05 && lng >= 72.85 && lng <= 73.05) {
      if (polygon.length < 3 || isPointInLatLngPolygon(lat, lng, polygon)) {
        return [lat, lng];
      }
    }
  }
  const angle = fallbackIdx * 2.39996 + 0.7;
  const step = 0.0012 + (fallbackIdx % 4) * 0.00075;
  const candLat = center[0] + Math.sin(angle) * step;
  const candLng = center[1] + Math.cos(angle) * step;
  if (polygon.length >= 3 && isPointInLatLngPolygon(candLat, candLng, polygon)) {
    return [candLat, candLng];
  }
  return [center[0] + Math.sin(angle) * 0.0006, center[1] + Math.cos(angle) * 0.0006];
}

function getSeverityVisual(severity: ChronicHotspotSuggestion['severity']) {
  if (severity === 'CRITICAL_CHRONIC') {
    return {
      level: 'high' as const,
      label: 'High Hotspot',
      shortLabel: 'HIGH',
      hex: '#ef4444',
      radius: 180,
      fillOpacity: 0.32
    };
  }
  if (severity === 'RECURRENT') {
    return {
      level: 'medium' as const,
      label: 'Medium Hotspot',
      shortLabel: 'MED',
      hex: '#f59e0b',
      radius: 140,
      fillOpacity: 0.26
    };
  }
  return {
    level: 'emerging' as const,
    label: 'Emerging Hotspot',
    shortLabel: 'EMERGING',
    hex: '#10b981',
    radius: 110,
    fillOpacity: 0.22
  };
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortenAreaName(name: string): string {
  const cleaned = String(name || 'Ward Zone')
    .replace(/,?\s*Navsari.*$/i, '')
    .replace(/\s*·\s*Ward\s*\d+/i, '')
    .trim();
  return cleaned.length > 22 ? `${cleaned.slice(0, 20)}...` : cleaned || 'Ward Zone';
}

function createAreaReopenMarkerIcon(
  areaName: string,
  incidentCount: number,
  reopenRatePct: number,
  severityHex: string,
  isSelected: boolean
): L.DivIcon {
  const rateBg =
    reopenRatePct >= 40
      ? '#be123c'
      : reopenRatePct >= 15
      ? '#d97706'
      : '#0f766e';
  const ring = isSelected ? 'box-shadow: 0 0 0 3px rgba(9,92,84,0.35), 0 6px 14px rgba(15,23,42,0.28);' : 'box-shadow: 0 4px 10px rgba(15,23,42,0.22);';

  return L.divIcon({
    className: 'chronic-area-reopen-pin',
    html: `
      <div style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.96);border:2px solid ${severityHex};border-radius:9999px;padding:3px 9px 3px 4px;white-space:nowrap;${ring}transform:${isSelected ? 'scale(1.08)' : 'scale(1)'};transition:transform 0.15s ease;">
        <span style="width:22px;height:22px;border-radius:9999px;background:${severityHex};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:900;font-size:11px;font-family:system-ui,sans-serif;">
          ${incidentCount}
        </span>
        <span style="font-size:11px;font-weight:800;color:#0f172a;font-family:system-ui,sans-serif;line-height:1;">
          ${escapeHtml(shortenAreaName(areaName))}
        </span>
        <span style="background:${rateBg};color:#fff;font-size:10px;font-weight:900;padding:2px 6px;border-radius:9999px;font-family:system-ui,sans-serif;line-height:1;">
          ${reopenRatePct}% Reopen
        </span>
      </div>
    `,
    iconSize: [185, 30],
    iconAnchor: [92, 15]
  });
}

function ChronicWardViewportController({
  wardNumber,
  wardPolygon,
  focusCoord,
  fitTick,
  focusTick
}: {
  wardNumber: number;
  wardPolygon: [number, number][];
  focusCoord: [number, number] | null;
  fitTick: number;
  focusTick: number;
}) {
  const map = useMap();
  const polyKey = wardPolygon.map(p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('|');

  useEffect(() => {
    const fitWard = (animate: boolean) => {
      if (wardPolygon.length < 3) return;
      map.invalidateSize(false);
      const bounds = L.latLngBounds(wardPolygon.map(pt => L.latLng(pt[0], pt[1])));
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [26, 26], maxZoom: 16, animate });
      }
    };
    fitWard(fitTick > 0);
    const t = setTimeout(() => fitWard(false), 160);
    return () => clearTimeout(t);
  }, [wardNumber, polyKey, fitTick, map]);

  useEffect(() => {
    if (focusTick > 0 && focusCoord) {
      map.flyTo(focusCoord, Math.max(map.getZoom(), 16), { animate: true, duration: 0.7 });
    }
  }, [focusTick, focusCoord, map]);

  return null;
}

function ChronicZoomControls({ onFitWard }: { onFitWard: () => void }) {
  const map = useMap();
  return (
    <div className="absolute top-3 right-3 z-[400] flex flex-col gap-1.5">
      <div className="flex flex-col rounded-xl overflow-hidden bg-white/95 backdrop-blur-xs border border-slate-200 shadow-md">
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            map.zoomIn();
          }}
          className="w-8 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 font-black text-base border-b border-slate-200"
          title="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            map.zoomOut();
          }}
          className="w-8 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 font-black text-base"
          title="Zoom out"
        >
          -
        </button>
      </div>
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          onFitWard();
        }}
        className="px-2.5 py-1.5 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white font-black text-[11px] shadow-md flex items-center gap-1"
        title="Fit Assigned Ward Area"
      >
        <Navigation className="w-3 h-3" />
        <span>Fit Ward</span>
      </button>
    </div>
  );
}

export const ChronicHotspotsMapView: React.FC<ChronicHotspotsMapViewProps> = ({
  wardNumber,
  hotspots,
  onCreateCommunityProblem,
  actionLoadingId
}) => {
  const [selectedSpot, setSelectedSpot] = useState<ChronicHotspotSuggestion | null>(null);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'high' | 'medium' | 'emerging'>('all');
  const [showHotspotZones, setShowHotspotZones] = useState<boolean>(true);
  const [showReopenLabels, setShowReopenLabels] = useState<boolean>(true);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [fitTick, setFitTick] = useState(0);
  const [focusTick, setFocusTick] = useState(0);

  const toggleCardExpansion = (id: string) => {
    setExpandedCardIds(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  // Resolve assigned ward GeoJSON boundary identical to Ward Map
  const wardFeature = useMemo(() => {
    const features = OFFICIAL_NAVSARI_WARDS_GEOJSON.features || [];
    return features.find((f: any) => Number(f?.properties?.ward_number) === Number(wardNumber)) || features[0];
  }, [wardNumber]);

  const wardPolygon = useMemo(() => getPolygonLatLngs(wardFeature), [wardFeature]);
  const wardName = wardFeature?.properties?.ward_name || `Ward ${wardNumber}`;

  const wardCenter = useMemo<[number, number]>(() => {
    if (wardPolygon.length >= 3) {
      const bounds = L.latLngBounds(wardPolygon.map(p => L.latLng(p[0], p[1])));
      const c = bounds.getCenter();
      return [c.lat, c.lng];
    }
    return [20.9250 + wardNumber * 0.002, 72.9220 + wardNumber * 0.002];
  }, [wardPolygon, wardNumber]);

  // Project hotspot coordinates strictly inside assigned ward polygon
  const mappedHotspots = useMemo(() => {
    return hotspots.map((spot, idx) => {
      const [lat, lng] = projectPointIntoWard(spot.latitude, spot.longitude, wardPolygon, wardCenter, idx);
      return {
        ...spot,
        latitude: lat,
        longitude: lng
      };
    });
  }, [hotspots, wardPolygon, wardCenter]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const h of mappedHotspots) {
      const cat = h.primary_category || 'Civic Sanitation';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [mappedHotspots]);

  const filteredHotspots = useMemo(() => {
    return mappedHotspots.filter(h => {
      if (selectedCategoryFilter !== 'all' && h.primary_category.toLowerCase() !== selectedCategoryFilter.toLowerCase()) {
        return false;
      }
      if (severityFilter !== 'all') {
        const vis = getSeverityVisual(h.severity);
        if (vis.level !== severityFilter) return false;
      }
      return true;
    });
  }, [mappedHotspots, selectedCategoryFilter, severityFilter]);

  const overallReopenStats = useMemo(() => {
    const totalReports = mappedHotspots.reduce((s, h) => s + Number(h.incident_count || 0), 0);
    const totalReopens = mappedHotspots.reduce((s, h) => s + Number(h.reopen_count || 0), 0);
    const overallPct = totalReports > 0 ? Number(((totalReopens / totalReports) * 100).toFixed(1)) : 0;
    return { totalReports, totalReopens, overallPct };
  }, [mappedHotspots]);

  const focusCoord = useMemo<[number, number] | null>(() => {
    if (!selectedSpot) return null;
    const match = mappedHotspots.find(h => h.id === selectedSpot.id);
    return match ? [match.latitude, match.longitude] : [selectedSpot.latitude, selectedSpot.longitude];
  }, [selectedSpot, mappedHotspots]);

  const selectAndFocusSpot = (spot: ChronicHotspotSuggestion) => {
    setSelectedSpot(spot);
    setFocusTick(v => v + 1);
  };

  return (
    <div className="space-y-4">
      {/* 1. Ward Hotspot & Area Reopen Header + Filters */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-[#e2e8f0] shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
              <span>Ward {wardNumber} Chronic Hotspots & Area Reopen Rates</span>
              <span className="px-2 py-0.5 rounded-full bg-teal-50 text-[#095c54] border border-teal-200 text-[11px] font-black">
                {wardName}
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Same Ward Map hotspot highlights (High / Medium / Emerging) paired with known area reopen rates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-black flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{overallReopenStats.totalReopens} Reopens ({overallReopenStats.overallPct}%)</span>
            </span>

            <button
              type="button"
              onClick={() => setShowHotspotZones(v => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-black border transition flex items-center gap-1.5 ${
                showHotspotZones
                  ? 'bg-[#095c54] text-white border-[#095c54]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Hotspot Zones</span>
            </button>

            <button
              type="button"
              onClick={() => setShowReopenLabels(v => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-black border transition flex items-center gap-1.5 ${
                showReopenLabels
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Area Reopen Labels</span>
            </button>
          </div>
        </div>

        {/* Known Areas Quick Strip with Reopen Rates */}
        {mappedHotspots.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1.5">
              Known Ward Areas & Reopen Rates (Click to Locate)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {mappedHotspots.map(spot => {
                const vis = getSeverityVisual(spot.severity);
                const isSel = selectedSpot?.id === spot.id;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    onClick={() => selectAndFocusSpot(spot)}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                      isSel
                        ? 'bg-[#095c54] text-white border-[#095c54] shadow-xs'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-[#095c54]/50'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: vis.hex }} />
                    <span>{shortenAreaName(spot.location_name)}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                        isSel
                          ? 'bg-white/20 text-white'
                          : spot.reopen_rate_pct > 0
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {spot.reopen_rate_pct}% Reopen
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Severity & Category Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All Severities', dot: '#64748b' },
              { id: 'high', label: 'High Hotspot', dot: '#ef4444' },
              { id: 'medium', label: 'Medium Hotspot', dot: '#f59e0b' },
              { id: 'emerging', label: 'Emerging Hotspot', dot: '#10b981' }
            ].map(sev => (
              <button
                key={sev.id}
                type="button"
                onClick={() => setSeverityFilter(sev.id as any)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black border transition flex items-center gap-1.5 ${
                  severityFilter === sev.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sev.dot }} />
                <span>{sev.label}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategoryFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition ${
                selectedCategoryFilter === 'all'
                  ? 'bg-[#095c54] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Categories ({mappedHotspots.length})
            </button>
            {Object.entries(categoryCounts).map(([cat, count]) => {
              const colorCfg = getCategoryColor(cat);
              const isSelected = selectedCategoryFilter.toLowerCase() === cat.toLowerCase();
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1 border ${
                    isSelected
                      ? `${colorCfg.bg} text-white border-transparent`
                      : 'bg-white text-slate-700 hover:bg-slate-50 border-slate-200'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: colorCfg.hex }} />
                  <span>{cat} ({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Ward-Isolated Interactive Leaflet Map (Same style as Ward Map) */}
      <div className="bg-white rounded-3xl border border-[#e2e8f0] shadow-sm overflow-hidden relative">
        <div className="h-[440px] w-full relative z-0">
          <MapContainer
            center={wardCenter}
            zoom={15}
            minZoom={13}
            maxZoom={19}
            scrollWheelZoom={true}
            zoomControl={false}
            style={{ background: '#f8fafc' }}
            className="h-full w-full"
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            {/* Crisp Ward-Only Cutout (Zero blurry outer map) + Areas, Roads & Circles */}
            {wardPolygon.length >= 3 && (
              <>
                <Polygon
                  key={`chronic-mask-${wardNumber}-${wardPolygon.length}`}
                  positions={[WORLD_MASK_RING, wardPolygon]}
                  interactive={false}
                  pathOptions={{
                    color: 'transparent',
                    weight: 0,
                    fillColor: '#f8fafc',
                    fillOpacity: 1
                  }}
                />
                <Polygon
                  key={`chronic-border-${wardNumber}-${wardPolygon.length}`}
                  positions={wardPolygon}
                  interactive={false}
                  pathOptions={{
                    color: '#095c54',
                    weight: 3.5,
                    fillColor: '#10b981',
                    fillOpacity: 0.04
                  }}
                />
              </>
            )}

            {getWardLandmarks(wardNumber).map((lm, lmIdx) => (
              <Marker
                key={`chronic-lm-${wardNumber}-${lmIdx}`}
                position={[lm.lat, lm.lng]}
                icon={createGeographicLandmarkIcon(lm)}
                interactive={false}
                zIndexOffset={100}
              />
            ))}

            <ChronicWardViewportController
              wardNumber={wardNumber}
              wardPolygon={wardPolygon}
              focusCoord={focusCoord}
              fitTick={fitTick}
              focusTick={focusTick}
            />
            <ChronicZoomControls onFitWard={() => setFitTick(v => v + 1)} />

            {filteredHotspots.map(spot => {
              const colorCfg = getCategoryColor(spot.primary_category);
              const vis = getSeverityVisual(spot.severity);
              const isSelected = selectedSpot?.id === spot.id;

              return (
                <React.Fragment key={spot.id}>
                  {/* Same color-filled hotspot circle highlights as Ward Map */}
                  {showHotspotZones && (
                    <Circle
                      center={[spot.latitude, spot.longitude]}
                      radius={vis.radius}
                      pathOptions={{
                        color: isSelected ? '#0f172a' : vis.hex,
                        fillColor: vis.hex,
                        fillOpacity: isSelected ? 0.44 : vis.fillOpacity,
                        weight: isSelected ? 3 : 2
                      }}
                      eventHandlers={{
                        click: () => selectAndFocusSpot(spot)
                      }}
                    >
                      <Tooltip direction="top" sticky opacity={0.98}>
                        <div className="p-1.5 text-xs font-sans min-w-[215px] space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black text-slate-900">{spot.location_name}</span>
                            <span
                              className="px-1.5 py-0.5 rounded-sm text-[9px] font-black text-white"
                              style={{ backgroundColor: vis.hex }}
                            >
                              {vis.shortLabel}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 font-bold">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                              style={{ backgroundColor: colorCfg.hex }}
                            />
                            <span className="text-slate-800">{spot.primary_category}</span>
                          </div>
                          <div className="text-slate-600 font-medium">
                            {spot.incident_count} Reports · {spot.reopen_count} Reopened ({spot.reopen_rate_pct}% Rate)
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Repeats ~{spot.avg_days_between_recurrence} days · Click for area breakdown
                          </div>
                        </div>
                      </Tooltip>
                    </Circle>
                  )}

                  {/* Known Area Name + Reopen Rate % Marker Pill on the Map */}
                  {showReopenLabels && (
                    <Marker
                      position={[spot.latitude, spot.longitude]}
                      icon={createAreaReopenMarkerIcon(
                        spot.location_name,
                        spot.incident_count,
                        spot.reopen_rate_pct,
                        vis.hex,
                        isSelected
                      )}
                      zIndexOffset={isSelected ? 900 : 600}
                      eventHandlers={{
                        click: () => selectAndFocusSpot(spot)
                      }}
                    >
                      <Tooltip direction="top" offset={[0, -14]} opacity={0.98}>
                        <div className="p-1.5 text-xs font-sans min-w-[215px] space-y-1">
                          <div className="font-black text-slate-900 text-sm leading-snug">
                            {spot.location_name}
                          </div>
                          <div className="text-[11px] font-bold" style={{ color: vis.hex }}>
                            {vis.label} · {spot.primary_category}
                          </div>
                          <div className="text-slate-600 font-medium">
                            {spot.incident_count} Total Reports · {spot.reopen_count} Reopened
                          </div>
                          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200">
                            <span className="font-black text-rose-600">
                              Area Reopen Rate: {spot.reopen_rate_pct}%
                            </span>
                            <span className="text-slate-400 font-bold text-[10px]">Ward {spot.ward_number}</span>
                          </div>
                        </div>
                      </Tooltip>
                    </Marker>
                  )}
                </React.Fragment>
              );
            })}
          </MapContainer>
        </div>

        {/* Legend Footer matching Ward Map */}
        <div className="p-3 bg-white/95 backdrop-blur-xs border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-black text-slate-700">Hotspot Intensity & Reopen Key:</span>
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 text-[11px]">
              <span className="w-3 h-3 rounded-full bg-[#ef4444]/40 border-2 border-[#ef4444]" />
              High (4+ reports or 2+ reopens)
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 text-[11px]">
              <span className="w-3 h-3 rounded-full bg-[#f59e0b]/40 border-2 border-[#f59e0b]" />
              Medium (2–3 reports)
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 text-[11px]">
              <span className="w-3 h-3 rounded-full bg-[#10b981]/40 border-2 border-[#10b981]" />
              Emerging (1 report / watch area)
            </span>
          </div>
          <span className="text-[11px] text-slate-500 font-semibold">
            Ward {wardNumber} Isolated View · Showing {filteredHotspots.length} cluster{filteredHotspots.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* 3. Hotspot Cards Grid (with Map Highlight Sync) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider">
            Detailed Hotspot Remediation Cards ({filteredHotspots.length})
          </h4>
          <span className="text-xs text-slate-500 font-medium">
            Click "Highlight on Map" to navigate map directly to the recurring cluster
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredHotspots.map(spot => {
            const isExpanded = !!expandedCardIds[spot.id];
            const isSelected = selectedSpot?.id === spot.id;
            const colorCfg = getCategoryColor(spot.primary_category);
            const vis = getSeverityVisual(spot.severity);

            return (
              <div
                key={spot.id}
                className={`bg-white rounded-2xl border p-4 sm:p-5 space-y-3.5 flex flex-col justify-between transition shadow-2xs ${
                  isSelected ? 'border-[#095c54] ring-2 ring-[#095c54]/20 shadow-md' : 'border-[#e2e8f0] hover:border-slate-300'
                }`}
              >
                <div className="space-y-3">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[10px] font-black border border-slate-200">
                          Ward {spot.ward_number}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded-md text-[10px] font-black text-white"
                          style={{ backgroundColor: vis.hex }}
                        >
                          {vis.label}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${colorCfg.badgeBg}`}
                        >
                          {spot.primary_category}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-[#0f2925] tracking-tight leading-snug">
                        {spot.location_name}
                      </h3>
                    </div>

                    <button
                      onClick={() => selectAndFocusSpot(spot)}
                      className={`px-2.5 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 ${
                        isSelected
                          ? 'bg-[#095c54] text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                      title="Fly to marker on map"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{isSelected ? 'Highlighted' : 'Highlight on Map'}</span>
                    </button>
                  </div>

                  {/* Landmark & Coordinates */}
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                    <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span className="font-bold text-slate-700 truncate">{spot.landmark}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500 text-[11px]">Repeats ~{spot.avg_days_between_recurrence} days</span>
                  </div>

                  {/* Metrics Row */}
                  <div className="grid grid-cols-3 gap-2 text-center p-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div>
                      <span className="text-[9px] text-slate-400 font-bold block uppercase">Total Reports</span>
                      <span className="font-extrabold text-slate-800">{spot.incident_count} Incidents</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 font-bold block uppercase">Reopened</span>
                      <span className="font-extrabold text-rose-600">{spot.reopen_count} Reopens</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-400 font-bold block uppercase">Reopen Rate</span>
                      <span className="font-extrabold text-rose-700">{spot.reopen_rate_pct}%</span>
                    </div>
                  </div>

                  {/* Progressive Disclosure Toggle */}
                  <button
                    onClick={() => toggleCardExpansion(spot.id)}
                    className="w-full flex items-center justify-between py-1 px-1 text-xs font-bold text-[#095c54] hover:text-[#074741] transition"
                  >
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                      {isExpanded ? 'Hide Diagnosis & Fixes' : 'View Root-Cause Diagnosis & Permanent Fixes'}
                    </span>
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>

                  {/* Expanded Diagnosis */}
                  {isExpanded && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 animate-fadeIn">
                      <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 text-xs text-rose-950 font-medium leading-relaxed">
                        <strong className="font-black text-rose-900 block mb-1">Why It Recurs (Diagnosis):</strong>
                        {spot.ai_root_cause_diagnosis}
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-black text-slate-700 uppercase tracking-wider block">Permanent Remediation Steps:</span>
                        <ul className="space-y-1 text-xs text-slate-600">
                          {spot.ai_permanent_remediation.map((rem, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5">
                                {idx + 1}
                              </span>
                              <span>{rem}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Footer */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 font-medium">
                    Squad: <strong className="text-slate-800">{spot.recommended_work_type}</strong>
                  </span>

                  <button
                    onClick={() => onCreateCommunityProblem(
                      `Chronic Cleanliness Solution: ${spot.location_name}`,
                      spot.primary_category,
                      spot.location_name,
                      spot.landmark,
                      `[AI Chronic Hotspot Warning - ${spot.reopen_rate_pct}% Reopen Rate] ${spot.ai_root_cause_diagnosis}`,
                      spot.ai_permanent_remediation.join(' '),
                      spot.latitude,
                      spot.longitude
                    )}
                    disabled={actionLoadingId === `prob-${spot.location_name}`}
                    className="px-3.5 py-2 rounded-xl bg-[#095c54] text-white font-black text-xs hover:bg-[#074741] transition shadow-xs flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                    <span>{actionLoadingId === `prob-${spot.location_name}` ? 'Posting...' : 'Create Community Problem'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
