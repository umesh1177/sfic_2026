import React, { useState, useEffect, useMemo } from 'react';
import {
  MapPin,
  RefreshCw,
  Flame,
  ChevronRight,
  Info,
  Sparkles,
  Search,
  Filter,
  Calendar,
  Users,
  X,
  Eye
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Tooltip, Circle, Polygon, useMap } from 'react-leaflet';
import L from 'leaflet';
import { api } from '../../services/api.js';
import { useRealtimeRefresh } from '../../services/realtime.js';
import { WardHotspot } from '../../types/index.js';
import { Language, translations } from '../../i18n/translations.js';
import { ComplaintDetailsModal } from './ComplaintDetailsModal.js';
import { OFFICIAL_NAVSARI_WARDS_GEOJSON } from '../../config/mapConfig.js';
import { getCategoryColor } from './categoryColors.js';
import { getWardLandmarks, createGeographicLandmarkIcon } from '../../config/wardLandmarks.js';

interface HotspotsMapProps {
  ward?: number;
  lang?: Language;
}

function getCategoryGlyph(categoryName: string = ''): string {
  const c = categoryName.toLowerCase();
  if (c.includes('open') && c.includes('dump')) return 'OD';
  if (c.includes('dustbin') || c.includes('overflow')) return 'DB';
  if (c.includes('drain') || c.includes('sewage')) return 'DR';
  if (c.includes('water') || c.includes('flood')) return 'WL';
  if (c.includes('pothole') || c.includes('road')) return 'PH';
  if (c.includes('animal')) return 'DA';
  if (c.includes('litter') || c.includes('roadside')) return 'LT';
  if (c.includes('tree') || c.includes('branch')) return 'TR';
  if (c.includes('debris') || c.includes('construction')) return 'CD';
  const words = categoryName.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return (categoryName.slice(0, 2) || 'CV').toUpperCase();
}

function getStatusBadgeStyle(status: string = ''): { label: string; badge: string; dot: string } {
  const s = status.toLowerCase();
  if (s === 'resolved' || s === 'verified_complete' || s === 'closed') {
    return { label: s.replace(/_/g, ' '), badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', dot: '#10b981' };
  }
  if (s === 'in_progress') {
    return { label: 'In Progress', badge: 'bg-sky-100 text-sky-800 border-sky-300', dot: '#0284c7' };
  }
  if (s === 'awaiting_verification') {
    return { label: 'Awaiting Verification', badge: 'bg-indigo-100 text-indigo-800 border-indigo-300', dot: '#6366f1' };
  }
  if (s === 'assigned') {
    return { label: 'Assigned', badge: 'bg-amber-100 text-amber-800 border-amber-300', dot: '#f59e0b' };
  }
  if (s === 'reopened') {
    return { label: 'Reopened', badge: 'bg-purple-100 text-purple-800 border-purple-300', dot: '#a855f7' };
  }
  if (s === 'rejected') {
    return { label: 'Rejected', badge: 'bg-rose-100 text-rose-800 border-rose-300', dot: '#ef4444' };
  }
  return { label: s ? s.replace(/_/g, ' ') : 'Submitted', badge: 'bg-slate-100 text-slate-800 border-slate-300', dot: '#64748b' };
}

function createCategoryComplaintIcon(categoryName: string, status: string, isSelected: boolean): L.DivIcon {
  const catCfg = getCategoryColor(categoryName);
  const glyph = getCategoryGlyph(categoryName);
  const statusInfo = getStatusBadgeStyle(status);
  const scale = isSelected ? 'scale(1.22)' : 'scale(1)';
  const ring = isSelected ? 'box-shadow: 0 0 0 4px rgba(9, 92, 84, 0.35), 0 6px 14px rgba(0,0,0,0.38);' : 'box-shadow: 0 4px 10px rgba(0,0,0,0.32);';

  return L.divIcon({
    className: 'ward-complaint-category-pin',
    html: `
      <div style="position: relative; transform: ${scale}; transition: transform 0.18s ease;">
        <div style="
          background-color: ${catCfg.hex};
          width: 30px;
          height: 30px;
          border-radius: 50% 50% 50% 0;
          transform: rotate(-45deg);
          border: 2.5px solid white;
          ${ring}
          display: flex;
          align-items: center;
          justify-content: center;
        ">
          <span style="
            transform: rotate(45deg);
            color: white;
            font-weight: 900;
            font-size: 9.5px;
            letter-spacing: -0.02em;
            font-family: system-ui, sans-serif;
          ">${glyph}</span>
        </div>
        <span style="
          position: absolute;
          top: -2px;
          right: -2px;
          width: 9px;
          height: 9px;
          border-radius: 9999px;
          background: ${statusInfo.dot};
          border: 1.5px solid white;
        "></span>
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -30]
  });
}

function createHotspotBadgeIcon(frequency: string, count: number, isSelected: boolean): L.DivIcon {
  const color = frequency === 'high' ? '#dc2626' : frequency === 'medium' ? '#d97706' : '#059669';
  const scale = isSelected ? 'scale(1.18)' : 'scale(1)';
  return L.divIcon({
    className: 'ward-hotspot-badge-pin',
    html: `
      <div style="
        background: ${color};
        color: white;
        min-width: 28px;
        height: 28px;
        padding: 0 7px;
        border-radius: 9999px;
        border: 2.5px solid white;
        box-shadow: 0 4px 12px rgba(0,0,0,0.35);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 900;
        font-size: 11px;
        transform: ${scale};
      ">${count}</div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
}

const WORLD_MASK_RING: [number, number][] = [
  [85, -180],
  [85, 180],
  [-85, 180],
  [-85, -180]
];

function toSafeNavsariLatLng(a: number, b: number): [number, number] | null {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) return null;
  // Navsari lat ~ 20.8..21.1 (< 50), lng ~ 72.8..73.1 (> 50); auto-correct swapped [lng, lat]
  if (Math.abs(a) > 50 && Math.abs(b) < 50) return [b, a];
  return [a, b];
}

function getPolygonLatLngs(wardFeature: any): [number, number][] {
  const geom = wardFeature?.geometry;
  let ring: any[] | null = null;
  if (geom?.type === 'Polygon') {
    ring = geom.coordinates?.[0] || null;
  } else if (geom?.type === 'MultiPolygon') {
    ring = geom.coordinates?.[0]?.[0] || null;
  }
  if (!Array.isArray(ring)) return [];
  const pts = ring
    .map((pt: number[]) => toSafeNavsariLatLng(Number(pt?.[1]), Number(pt?.[0])))
    .filter((pt): pt is [number, number] => pt !== null);

  // Strip duplicate closing vertex for cleaner Leaflet hole masking if needed
  if (pts.length >= 4) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      return pts.slice(0, -1);
    }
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
    const inNavsari = lat >= 20.85 && lat <= 21.05 && lng >= 72.85 && lng <= 73.05;
    if (inNavsari) {
      if (polygon.length < 3 || isPointInLatLngPolygon(lat, lng, polygon)) {
        return [lat, lng];
      }
      // Allow points right along the ward boundary edge (~300m tolerance)
      const lats = polygon.map(p => p[0]);
      const lngs = polygon.map(p => p[1]);
      const tol = 0.0028;
      if (
        lat >= Math.min(...lats) - tol &&
        lat <= Math.max(...lats) + tol &&
        lng >= Math.min(...lngs) - tol &&
        lng <= Math.max(...lngs) + tol
      ) {
        return [lat, lng];
      }
    }
  }

  // Deterministic spiral offset inside the assigned ward so every ward complaint & hotspot is visibly plotted
  const angle = fallbackIdx * 2.39996;
  const step = 0.0008 + (fallbackIdx % 4) * 0.00055;
  const candLat = center[0] + Math.sin(angle) * step;
  const candLng = center[1] + Math.cos(angle) * step;
  if (polygon.length >= 3 && isPointInLatLngPolygon(candLat, candLng, polygon)) {
    return [candLat, candLng];
  }
  return [
    center[0] + Math.sin(angle) * 0.00045,
    center[1] + Math.cos(angle) * 0.00045
  ];
}

function WardViewportController({
  ward,
  wardPolygon,
  selectedPoint,
  fitWardTick,
  focusTick
}: {
  ward: number;
  wardPolygon: [number, number][];
  selectedPoint: [number, number] | null;
  fitWardTick: number;
  focusTick: number;
}) {
  const map = useMap();
  const polygonKey = wardPolygon.map(p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('|');

  useEffect(() => {
    const fitToWard = (animate: boolean) => {
      if (wardPolygon.length < 3) return;
      map.invalidateSize(false);
      const bounds = L.latLngBounds(wardPolygon.map(pt => L.latLng(pt[0], pt[1])));
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [26, 26], maxZoom: 16, animate });
      }
    };

    fitToWard(fitWardTick > 0);
    const t = setTimeout(() => fitToWard(false), 160);
    return () => clearTimeout(t);
  }, [ward, polygonKey, fitWardTick, map]);

  useEffect(() => {
    if (focusTick === 0 || !selectedPoint) return;
    const targetZoom = Math.max(map.getZoom(), 16);
    map.flyTo(selectedPoint, targetZoom, { duration: 0.5 });
  }, [focusTick, map]);

  return null;
}

function WardMapZoomControls({ onFitWard }: { onFitWard: () => void }) {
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
          className="px-2.5 py-1 text-sm font-black text-[#095c54] hover:bg-emerald-50 transition border-b border-slate-200"
          title="Zoom In"
        >
          +
        </button>
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            map.zoomOut();
          }}
          className="px-2.5 py-1 text-sm font-black text-[#095c54] hover:bg-emerald-50 transition"
          title="Zoom Out"
        >
          −
        </button>
      </div>
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          onFitWard();
        }}
        className="px-2.5 py-1 rounded-xl bg-white/95 backdrop-blur-xs border border-slate-200 text-[10px] font-black text-[#095c54] hover:bg-emerald-50 shadow-md transition whitespace-nowrap"
        title="Fit assigned ward boundary"
      >
        Zoom Out Ward
      </button>
    </div>
  );
}

export const HotspotsMap: React.FC<HotspotsMapProps> = ({ ward = 3, lang = 'en' }) => {
  const [complaints, setComplaints] = useState<any[]>([]);
  const [backendHotspots, setBackendHotspots] = useState<WardHotspot[]>([]);
  const [categoriesList, setCategoriesList] = useState<any[]>([]);
  const [wardsGeoJson, setWardsGeoJson] = useState<any>(OFFICIAL_NAVSARI_WARDS_GEOJSON);
  const [loading, setLoading] = useState<boolean>(true);

  // Mode & Selection
  const [showHotspots, setShowHotspots] = useState<boolean>(false);
  const [selectedComplaint, setSelectedComplaint] = useState<any | null>(null);
  const [selectedHotspot, setSelectedHotspot] = useState<WardHotspot | null>(null);
  const [inspectComplaintId, setInspectComplaintId] = useState<string | null>(null);

  // Viewport triggers
  const [fitWardTick, setFitWardTick] = useState<number>(0);
  const [focusTick, setFocusTick] = useState<number>(0);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [frequencyFilter, setFrequencyFilter] = useState<string>('all');

  const t = translations[lang];

  // Assigned Ward Polygon ONLY (fallback to OFFICIAL_NAVSARI_WARDS_GEOJSON if live GeoJSON omits/corrupts polygon)
  const assignedWardPolygon: [number, number][] = useMemo(() => {
    const liveFeature = (wardsGeoJson?.features || []).find(
      (f: any) => Number(f?.properties?.ward_number) === Number(ward)
    );
    const livePts = getPolygonLatLngs(liveFeature);
    if (livePts.length >= 3) return livePts;

    const fallbackFeature = (OFFICIAL_NAVSARI_WARDS_GEOJSON?.features || []).find(
      (f: any) => Number(f?.properties?.ward_number) === Number(ward)
    );
    return getPolygonLatLngs(fallbackFeature);
  }, [wardsGeoJson, ward]);

  const wardCenterCoords: [number, number] = useMemo(() => {
    if (assignedWardPolygon.length > 0) {
      const avgLat = assignedWardPolygon.reduce((s, p) => s + p[0], 0) / assignedWardPolygon.length;
      const avgLng = assignedWardPolygon.reduce((s, p) => s + p[1], 0) / assignedWardPolygon.length;
      return [avgLat, avgLng];
    }
    return [20.9325, 72.9280];
  }, [assignedWardPolygon]);

  // Load Wards GeoJSON & Categories
  useEffect(() => {
    api.getWardsGeoJson()
      .then((res: any) => {
        if (res?.data?.type === 'FeatureCollection') {
          setWardsGeoJson(res.data);
        }
      })
      .catch(() => {});

    api.getCategories()
      .then((res: any) => {
        if (Array.isArray(res?.data)) setCategoriesList(res.data);
      })
      .catch(() => {});
  }, []);

  const fetchWardMapData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [compRes, hsRes] = await Promise.all([
        api.getWardComplaints({
          ward,
          ward_number: ward,
          limit: 1000
        }),
        api.getWardHotspots({
          ward
        }).catch(() => ({ data: [] }))
      ]);

      const wardComplaints = (compRes?.data || []).filter((c: any) => {
        const cw = Number(c.location?.ward_number ?? c.ward_number ?? ward);
        return cw === Number(ward);
      });
      setComplaints(wardComplaints);

      const wardHs = (hsRes?.data || []).filter(
        (h: WardHotspot) => !h.ward_number || Number(h.ward_number) === Number(ward)
      );
      setBackendHotspots(wardHs);
    } catch (err) {
      console.error('Failed to load ward map data:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchWardMapData();
  }, [ward]);

  useRealtimeRefresh(['complaints', 'assignments', 'teams', 'workers', 'analytics'], () => {
    fetchWardMapData(true);
  });

  // Dynamic Category Filter Options
  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categoriesList) {
      if (c.category_name) map.set(c.category_name.toLowerCase(), c.category_name);
    }
    for (const comp of complaints) {
      if (comp.category_name) map.set(comp.category_name.toLowerCase(), comp.category_name);
    }
    return Array.from(map.values()).sort();
  }, [categoriesList, complaints]);

  // Filtered Ward Complaints (normalized so every ward complaint plots visibly inside the assigned ward map)
  const filteredComplaints = useMemo(() => {
    return complaints
      .map((c, idx) => {
        const rawLat = c.location?.latitude ?? c.latitude;
        const rawLng = c.location?.longitude ?? c.longitude;
        const [lat, lng] = projectPointIntoWard(rawLat, rawLng, assignedWardPolygon, wardCenterCoords, idx);
        return {
          ...c,
          _lat: lat,
          _lng: lng
        };
      })
      .filter(c => {
        if (statusFilter !== 'all') {
          const st = String(c.status || '').toLowerCase();
          if (statusFilter === 'resolved') {
            if (!['resolved', 'verified_complete', 'closed'].includes(st)) return false;
          } else if (st !== statusFilter.toLowerCase()) {
            return false;
          }
        }
        if (categoryFilter !== 'all') {
          if (String(c.category_name || '').toLowerCase() !== categoryFilter.toLowerCase()) {
            return false;
          }
        }
        if (startDate) {
          const startMs = new Date(`${startDate}T00:00:00`).getTime();
          const cTime = new Date(c.submitted_at || c.created_at || 0).getTime();
          if (!isNaN(startMs) && cTime < startMs) return false;
        }
        if (endDate) {
          const endMs = new Date(`${endDate}T23:59:59.999`).getTime();
          const cTime = new Date(c.submitted_at || c.created_at || 0).getTime();
          if (!isNaN(endMs) && cTime > endMs) return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const hay = [
            c.complaint_number,
            c.category_name,
            c.location?.address,
            c.location?.landmark,
            c.assigned_team_name,
            c.team_id,
            c.current_task_code
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [complaints, wardCenterCoords, statusFilter, categoryFilter, startDate, endDate, searchQuery]);

  // Dynamic Hotspots of Assigned Ward computed directly from filteredComplaints (+ non-colliding backend hotspots if unfiltered)
  const wardHotspots = useMemo(() => {
    interface Cluster {
      centerLat: number;
      centerLng: number;
      locality: string;
      address: string;
      items: any[];
    }
    const clusters: Cluster[] = [];

    for (const c of filteredComplaints) {
      const lat = c._lat;
      const lng = c._lng;
      const addr = String(c.location?.address || `Ward ${ward}, Navsari`).trim();
      const landmark = String(c.location?.landmark || '').trim();
      const loc = landmark || (!/^ward\s*\d+/i.test(addr) ? addr.split(',')[0].trim() : addr) || `Ward ${ward}`;

      const match = clusters.find(cl => {
        const dLat = Math.abs(cl.centerLat - lat);
        const dLng = Math.abs(cl.centerLng - lng);
        return Math.sqrt(dLat * dLat + dLng * dLng) < 0.0014; // ~150m clustering radius
      });

      if (match) {
        match.items.push(c);
        const n = match.items.length;
        match.centerLat = (match.centerLat * (n - 1) + lat) / n;
        match.centerLng = (match.centerLng * (n - 1) + lng) / n;
      } else {
        clusters.push({
          centerLat: lat,
          centerLng: lng,
          locality: loc,
          address: addr,
          items: [c]
        });
      }
    }

    const dynamicList: WardHotspot[] = clusters.map((cl, idx) => {
      const total = cl.items.length;
      const active = cl.items.filter(c => !['resolved', 'closed', 'verified_complete', 'rejected'].includes(String(c.status || '').toLowerCase())).length;
      const resolved = cl.items.filter(c => ['resolved', 'closed', 'verified_complete'].includes(String(c.status || '').toLowerCase())).length;
      const reopened = cl.items.filter(c => String(c.status || '').toLowerCase() === 'reopened' || (c.reopen_count || 0) > 0).length;

      const catCounts: Record<string, number> = {};
      for (const c of cl.items) {
        const k = c.category_name || 'Civic Cleanliness';
        catCounts[k] = (catCounts[k] || 0) + 1;
      }
      const primaryCategory = Object.entries(catCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Civic Cleanliness';
      const freq: 'high' | 'medium' | 'low' = total >= 4 ? 'high' : total >= 2 ? 'medium' : 'low';

      return {
        id: `hs-ward-${ward}-${idx + 1}`,
        hotspot_code: `HOT-W${String(ward).padStart(2, '0')}-${String(idx + 1).padStart(2, '0')}`,
        title: `${cl.locality}`,
        locality: cl.locality,
        address: cl.address,
        ward_number: ward,
        latitude: Number(cl.centerLat.toFixed(5)),
        longitude: Number(cl.centerLng.toFixed(5)),
        total_complaints: total,
        active_complaints: active,
        resolved_complaints: resolved,
        reopened_count: reopened,
        primary_category: primaryCategory,
        first_reported_date: '',
        latest_reported_date: '',
        avg_resolution_days: 1.5,
        frequency_level: freq,
        linked_complaint_ids: cl.items.map(i => i.id),
        ai_summary: `${total} complaint${total > 1 ? 's' : ''} clustered near ${cl.locality} (${primaryCategory}).`
      };
    });

    // If no filters are active, merge any historical backend hotspots that don't overlap live clusters
    const hasFilter = statusFilter !== 'all' || categoryFilter !== 'all' || Boolean(startDate) || Boolean(endDate) || Boolean(searchQuery.trim());
    let merged = [...dynamicList];
    if (!hasFilter) {
      backendHotspots.forEach((b, idx) => {
        if (b.id.includes('-default')) return;
        const [hLat, hLng] = projectPointIntoWard(b.latitude, b.longitude, assignedWardPolygon, wardCenterCoords, idx);
        const collides = merged.some(m => {
          const dist = Math.hypot(m.latitude - hLat, m.longitude - hLng);
          return dist < 0.0014;
        });
        if (!collides) {
          merged.push({
            ...b,
            latitude: Number(hLat.toFixed(5)),
            longitude: Number(hLng.toFixed(5))
          });
        }
      });
    }

    if (frequencyFilter !== 'all') {
      merged = merged.filter(h => h.frequency_level === frequencyFilter);
    }

    return merged.sort((a, b) => b.total_complaints - a.total_complaints);
  }, [filteredComplaints, backendHotspots, assignedWardPolygon, wardCenterCoords, ward, statusFilter, categoryFilter, startDate, endDate, searchQuery, frequencyFilter]);

  // Distinct categories visible in map legend
  const visibleCategories = useMemo(() => {
    const set = new Set<string>();
    for (const c of filteredComplaints) {
      if (c.category_name) set.add(c.category_name);
    }
    return Array.from(set);
  }, [filteredComplaints]);

  const hotspotCounts = useMemo(() => ({
    high: wardHotspots.filter(h => h.frequency_level === 'high').length,
    medium: wardHotspots.filter(h => h.frequency_level === 'medium').length,
    low: wardHotspots.filter(h => h.frequency_level === 'low').length
  }), [wardHotspots]);

  const hasAnyFilter = Boolean(
    searchQuery.trim() ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    startDate ||
    endDate ||
    frequencyFilter !== 'all'
  );

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setCategoryFilter('all');
    setStartDate('');
    setEndDate('');
    setFrequencyFilter('all');
  };

  const selectedFocusPoint: [number, number] | null = useMemo(() => {
    if (showHotspots && selectedHotspot) {
      return [selectedHotspot.latitude, selectedHotspot.longitude];
    }
    if (selectedComplaint) {
      return [selectedComplaint._lat, selectedComplaint._lng];
    }
    return null;
  }, [showHotspots, selectedHotspot, selectedComplaint]);

  return (
    <div className="space-y-4 sm:space-y-5 animate-in fade-in duration-200">
      {/* Header + View Hotspots Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h2 className="text-lg sm:text-xl font-extrabold text-[#0f2925] tracking-tight flex items-center gap-2">
            <MapPin className="w-5 h-5 text-[#095c54] shrink-0" />
            <span>{t.hotspots_title || 'Ward Map'}</span>
          </h2>
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#095c54] border border-emerald-200 text-xs font-black">
            Ward {ward} Only
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
            {filteredComplaints.length} Complaint{filteredComplaints.length !== 1 ? 's' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              const next = !showHotspots;
              setShowHotspots(next);
              if (next && wardHotspots.length > 0) {
                setSelectedHotspot(wardHotspots[0]);
              }
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 shadow-2xs border ${
              showHotspots
                ? 'bg-orange-600 text-white border-orange-600 hover:bg-orange-700'
                : 'bg-white text-slate-800 border-slate-200 hover:border-[#095c54] hover:bg-emerald-50/50'
            }`}
          >
            <Flame className={`w-4 h-4 ${showHotspots ? 'text-white' : 'text-orange-600'}`} />
            <span>{showHotspots ? 'Hide Hotspots' : 'View Hotspots'}</span>
            {wardHotspots.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  showHotspots ? 'bg-white/25 text-white' : 'bg-orange-100 text-orange-800'
                }`}
              >
                {wardHotspots.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => fetchWardMapData()}
            className="p-2 rounded-xl bg-white hover:bg-slate-50 text-slate-600 border border-[#e2e8f0] transition shadow-2xs flex items-center gap-1.5 text-xs font-bold"
            title="Refresh Ward Map"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#095c54]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filters Bar: Search, Status, Category, Start Date, End Date (+ Hotspot Severity when View Hotspots active) */}
      <div className="p-3.5 sm:p-4 rounded-3xl bg-white border border-[#e2e8f0] shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          {/* Search */}
          <div className="relative">
            <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Search</span>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="ID, address, team..."
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold outline-none focus:border-[#095c54]"
              />
            </div>
          </div>

          {/* Status Filter */}
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Status</span>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full text-xs font-bold p-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none cursor-pointer focus:border-[#095c54]"
            >
              <option value="all">All Statuses</option>
              <option value="submitted">Submitted</option>
              <option value="under_review">Under Review</option>
              <option value="assigned">Assigned</option>
              <option value="in_progress">In Progress</option>
              <option value="awaiting_verification">Awaiting Verification</option>
              <option value="resolved">Resolved</option>
              <option value="reopened">Reopened</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {/* Category Filter */}
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Category</span>
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="w-full text-xs font-bold p-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none cursor-pointer focus:border-[#095c54]"
            >
              <option value="all">All Categories</option>
              {categoryOptions.map(catName => (
                <option key={catName} value={catName}>
                  {catName}
                </option>
              ))}
            </select>
          </div>

          {/* Start Date */}
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">Start Date</span>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-bold outline-none focus:border-[#095c54]"
              />
            </div>
          </div>

          {/* End Date */}
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block mb-1">End Date</span>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-bold outline-none focus:border-[#095c54]"
              />
            </div>
          </div>
        </div>

        {/* Legends + Hotspot Severity Filter Strip + Clear */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          {showHotspots ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="text-slate-500 uppercase text-[10px] font-black">Hotspot Zones:</span>
              <button
                type="button"
                onClick={() => setFrequencyFilter('all')}
                className={`px-2.5 py-1 rounded-lg border transition ${
                  frequencyFilter === 'all' ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                All ({wardHotspots.length})
              </button>
              <button
                type="button"
                onClick={() => setFrequencyFilter(frequencyFilter === 'high' ? 'all' : 'high')}
                className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition ${
                  frequencyFilter === 'high' ? 'bg-red-600 text-white border-red-600' : 'bg-red-50 text-red-800 border-red-200'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 border border-white" />
                High ({hotspotCounts.high})
              </button>
              <button
                type="button"
                onClick={() => setFrequencyFilter(frequencyFilter === 'medium' ? 'all' : 'medium')}
                className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition ${
                  frequencyFilter === 'medium' ? 'bg-amber-600 text-white border-amber-600' : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 border border-white" />
                Medium ({hotspotCounts.medium})
              </button>
              <button
                type="button"
                onClick={() => setFrequencyFilter(frequencyFilter === 'low' ? 'all' : 'low')}
                className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition ${
                  frequencyFilter === 'low' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white" />
                Emerging ({hotspotCounts.low})
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-600">
              <span className="text-slate-400 uppercase text-[10px] font-black flex items-center gap-1">
                <Filter className="w-3 h-3" /> Category Pins:
              </span>
              {visibleCategories.length === 0 ? (
                <span className="text-slate-400 text-[11px]">No matching complaints</span>
              ) : (
                visibleCategories.map(cat => {
                  const cfg = getCategoryColor(cat);
                  return (
                    <span
                      key={cat}
                      onClick={() => setCategoryFilter(categoryFilter === cat ? 'all' : cat)}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border cursor-pointer transition ${
                        categoryFilter === cat ? 'bg-[#095c54] text-white border-[#095c54]' : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cfg.hex }} />
                      <span>{cat}</span>
                    </span>
                  );
                })
              )}
            </div>
          )}

          {hasAnyFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Grid: Assigned Ward Map + Dossier Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
        {/* Map Container (2 Cols on lg) */}
        <div className="lg:col-span-2 rounded-3xl border border-[#e2e8f0] overflow-hidden bg-white shadow-xs relative flex flex-col h-[420px] sm:h-[520px] min-h-[380px]">
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center bg-slate-50 text-slate-400 text-xs font-bold p-4">
              <RefreshCw className="w-6 h-6 text-[#095c54] animate-spin mb-2" />
              <span>Loading Ward {ward} Map...</span>
            </div>
          ) : (
            <MapContainer
              key={`ward-map-${ward}`}
              center={wardCenterCoords}
              zoom={15}
              minZoom={13}
              maxZoom={19}
              scrollWheelZoom={true}
              style={{ height: '100%', minHeight: '380px', width: '100%', background: '#f8fafc' }}
              className="z-0"
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              {/* Crisp Ward-Only Cutout (No blurry outer map) + Highlighted Areas, Roads & Circles */}
              {assignedWardPolygon.length >= 3 && (
                <>
                  <Polygon
                    key={`ward-mask-${ward}-${assignedWardPolygon.length}`}
                    positions={[WORLD_MASK_RING, assignedWardPolygon]}
                    interactive={false}
                    pathOptions={{
                      color: 'transparent',
                      weight: 0,
                      fillColor: '#f8fafc',
                      fillOpacity: 1
                    }}
                  />
                  <Polygon
                    key={`ward-border-${ward}-${assignedWardPolygon.length}`}
                    positions={assignedWardPolygon}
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

              {getWardLandmarks(ward).map((lm, lmIdx) => (
                <Marker
                  key={`ward-lm-${ward}-${lmIdx}`}
                  position={[lm.lat, lm.lng]}
                  icon={createGeographicLandmarkIcon(lm)}
                  interactive={false}
                  zIndexOffset={100}
                />
              ))}

              <WardViewportController
                ward={ward}
                wardPolygon={assignedWardPolygon}
                selectedPoint={selectedFocusPoint}
                fitWardTick={fitWardTick}
                focusTick={focusTick}
              />

              <WardMapZoomControls onFitWard={() => setFitWardTick(v => v + 1)} />

              {/* Color-Filled Hotspot Zones (Visible when View Hotspots button is toggled ON) */}
              {showHotspots &&
                wardHotspots.map(hs => {
                  const isSel = selectedHotspot?.id === hs.id;
                  const fillColor =
                    hs.frequency_level === 'high'
                      ? '#ef4444'
                      : hs.frequency_level === 'medium'
                      ? '#f59e0b'
                      : '#10b981';
                  const zoneRadius =
                    hs.frequency_level === 'high' ? 180 : hs.frequency_level === 'medium' ? 140 : 110;
                  const severityLabel =
                    hs.frequency_level === 'high'
                      ? 'High Hotspot'
                      : hs.frequency_level === 'medium'
                      ? 'Medium Hotspot'
                      : 'Emerging Hotspot';

                  return (
                    <React.Fragment key={hs.id}>
                      <Circle
                        center={[hs.latitude, hs.longitude]}
                        radius={zoneRadius}
                        pathOptions={{
                          color: fillColor,
                          fillColor,
                          fillOpacity: isSel ? 0.42 : hs.frequency_level === 'high' ? 0.32 : hs.frequency_level === 'medium' ? 0.26 : 0.22,
                          weight: isSel ? 3 : 2
                        }}
                        eventHandlers={{
                          click: () => {
                            setSelectedHotspot(hs);
                            setFocusTick(v => v + 1);
                          }
                        }}
                      >
                        <Tooltip direction="top" sticky>
                          <div className="p-1.5 text-xs space-y-1 min-w-[180px]">
                            <div className="font-black text-slate-900">{severityLabel} · {hs.locality}</div>
                            <div className="text-[11px] text-slate-600">{hs.address}</div>
                            <div className="text-[11px] font-bold" style={{ color: fillColor }}>
                              {hs.total_complaints} complaints ({hs.active_complaints} active)
                            </div>
                          </div>
                        </Tooltip>
                      </Circle>

                      <Marker
                        position={[hs.latitude, hs.longitude]}
                        icon={createHotspotBadgeIcon(hs.frequency_level, hs.total_complaints, isSel)}
                        zIndexOffset={600}
                        eventHandlers={{
                          click: () => {
                            setSelectedHotspot(hs);
                            setFocusTick(v => v + 1);
                          }
                        }}
                      />
                    </React.Fragment>
                  );
                })}

              {/* Render All Filtered Ward Complaints as Category-Colored Pins */}
              {filteredComplaints.map(comp => {
                const isSel = selectedComplaint?.id === comp.id;
                const statusInfo = getStatusBadgeStyle(comp.status);
                const catCfg = getCategoryColor(comp.category_name);
                const teamDisplay =
                  comp.assigned_team_name && comp.assigned_team_name !== 'Unassigned'
                    ? `${comp.assigned_team_name}${comp.current_task_code ? ` (${comp.current_task_code})` : comp.team_id ? ` [${String(comp.team_id).slice(0, 8)}]` : ''}`
                    : 'Unassigned';

                return (
                  <Marker
                    key={comp.id}
                    position={[comp._lat, comp._lng]}
                    icon={createCategoryComplaintIcon(comp.category_name || 'Civic', comp.status || 'submitted', isSel)}
                    zIndexOffset={isSel ? 750 : 450}
                    eventHandlers={{
                      click: () => {
                        setSelectedComplaint(comp);
                        setFocusTick(v => v + 1);
                      }
                    }}
                  >
                    {/* Hover Tooltip: Current Status, Category, Address, Team Name / ID */}
                    <Tooltip direction="top" offset={[0, -28]} opacity={0.98}>
                      <div className="p-1.5 text-xs space-y-1.5 min-w-[220px] max-w-[270px] whitespace-normal">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
                          <span className="font-mono text-[10px] font-black text-slate-600">
                            {comp.complaint_number}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase border ${statusInfo.badge}`}>
                            {statusInfo.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: catCfg.hex }} />
                          <span>{comp.category_name || 'Civic Issue'}</span>
                        </div>

                        <div className="text-[11px] text-slate-700 leading-snug">
                          <span className="font-bold text-slate-500">Address:</span>{' '}
                          {comp.location?.address || `Ward ${ward}, Navsari`}
                          {comp.location?.landmark ? ` (${comp.location.landmark})` : ''}
                        </div>

                        <div className="text-[11px] text-slate-800 pt-1 border-t border-slate-100 flex items-center gap-1.5">
                          <Users className="w-3 h-3 text-[#095c54] shrink-0" />
                          <span>
                            <strong>Team:</strong> {teamDisplay}
                          </span>
                        </div>
                      </div>
                    </Tooltip>
                  </Marker>
                );
              })}
            </MapContainer>
          )}

          {/* Top-Left Map Badge */}
          <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs px-3 py-1.5 rounded-2xl border border-slate-200 text-xs font-bold text-[#0f2925] shadow-md flex items-center gap-2 z-[400] max-w-[70%]">
            <MapPin className="w-3.5 h-3.5 text-[#095c54] shrink-0" />
            <span className="truncate">
              Ward {ward} · {showHotspots ? 'Hotspots Highlighted' : `${filteredComplaints.length} Complaints`}
            </span>
          </div>
        </div>

        {/* Right Side Panel: Selected Hotspot / Complaint Dossier or Ward List */}
        <div className="p-4 sm:p-5 rounded-3xl bg-white border border-[#e2e8f0] shadow-xs flex flex-col justify-between space-y-4 max-h-[520px] overflow-y-auto">
          {showHotspots && selectedHotspot ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] font-black text-orange-700 bg-orange-50 px-2 py-0.5 rounded-md border border-orange-200">
                    {selectedHotspot.hotspot_code}
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold text-[#0f2925] mt-1 truncate">
                    {selectedHotspot.title}
                  </h3>
                  <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{selectedHotspot.address}</span>
                  </p>
                </div>
                <span
                  className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase shrink-0 ${
                    selectedHotspot.frequency_level === 'high'
                      ? 'bg-red-50 text-red-800 border border-red-200'
                      : selectedHotspot.frequency_level === 'medium'
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  }`}
                >
                  {selectedHotspot.frequency_level === 'low' ? 'Emerging' : selectedHotspot.frequency_level}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-400 block uppercase">Total Incidents</span>
                  <span className="text-base font-black text-[#0f2925]">{selectedHotspot.total_complaints}</span>
                </div>
                <div className="p-2.5 rounded-2xl bg-red-50 border border-red-200">
                  <span className="text-[10px] font-bold text-red-800 block uppercase">Active</span>
                  <span className="text-base font-black text-red-900">{selectedHotspot.active_complaints}</span>
                </div>
                <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold text-emerald-800 block uppercase">Resolved</span>
                  <span className="text-base font-black text-emerald-900">{selectedHotspot.resolved_complaints}</span>
                </div>
                <div className="p-2.5 rounded-2xl bg-purple-50 border border-purple-200">
                  <span className="text-[10px] font-bold text-purple-800 block uppercase">Reopened</span>
                  <span className="text-base font-black text-purple-900">{selectedHotspot.reopened_count}</span>
                </div>
              </div>

              {selectedHotspot.ai_summary && (
                <div className="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-xs text-emerald-950 font-medium">
                  <div className="flex items-center gap-1.5 font-extrabold text-[#095c54] mb-1 text-[11px]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Hotspot Cluster Summary</span>
                  </div>
                  {selectedHotspot.ai_summary}
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-[10px] font-black uppercase text-slate-500">
                  All Ward Hotspots ({wardHotspots.length})
                </span>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {wardHotspots.map(hs => (
                    <button
                      key={hs.id}
                      type="button"
                      onClick={() => {
                        setSelectedHotspot(hs);
                        setFocusTick(v => v + 1);
                      }}
                      className={`w-full p-2 rounded-xl border text-left text-xs flex items-center justify-between transition ${
                        selectedHotspot?.id === hs.id
                          ? 'bg-[#095c54] text-white border-[#095c54]'
                          : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className="truncate font-bold">{hs.locality}</span>
                      <span className="font-mono text-[10px] shrink-0 ml-2">
                        {hs.total_complaints} ({hs.frequency_level === 'low' ? 'Emerging' : hs.frequency_level})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : selectedComplaint ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] font-black text-[#095c54] bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                    {selectedComplaint.complaint_number}
                  </span>
                  <h3 className="text-sm font-extrabold text-[#0f2925] mt-1">
                    {selectedComplaint.category_name}
                  </h3>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${getStatusBadgeStyle(selectedComplaint.status).badge}`}>
                  {getStatusBadgeStyle(selectedComplaint.status).label}
                </span>
              </div>

              {selectedComplaint.image_url && (
                <div className="rounded-2xl overflow-hidden border border-slate-200 h-36 bg-slate-100">
                  <img
                    src={selectedComplaint.image_url}
                    alt={selectedComplaint.category_name}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="space-y-2 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-400 uppercase block">Address</span>
                  <span className="font-semibold text-slate-800">
                    {selectedComplaint.location?.address || `Ward ${ward}, Navsari`}
                  </span>
                  {selectedComplaint.location?.landmark && (
                    <span className="block text-[11px] text-slate-500 mt-0.5">
                      Landmark: {selectedComplaint.location.landmark}
                    </span>
                  )}
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Assigned Team / ID</span>
                    <span className="font-bold text-slate-800">
                      {selectedComplaint.assigned_team_name || 'Unassigned'}
                    </span>
                    {selectedComplaint.current_task_code && (
                      <span className="block text-[10px] font-mono text-[#095c54]">
                        Task ID: {selectedComplaint.current_task_code}
                      </span>
                    )}
                  </div>
                  <Users className="w-4 h-4 text-[#095c54] shrink-0" />
                </div>

                {selectedComplaint.description && (
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                    {selectedComplaint.description}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInspectComplaintId(selectedComplaint.id)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Inspect Complaint</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedComplaint(null)}
                  className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                >
                  List
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-black text-[#0f2925]">
                  Ward {ward} Complaints ({filteredComplaints.length})
                </h3>
                <span className="text-[10px] font-bold text-slate-400">Click to focus</span>
              </div>

              {filteredComplaints.length === 0 ? (
                <div className="py-10 text-center text-slate-400 space-y-2">
                  <Info className="w-7 h-7 mx-auto opacity-40" />
                  <p className="text-xs font-bold">No complaints match your filters in Ward {ward}.</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[410px] overflow-y-auto pr-1">
                  {filteredComplaints.map(comp => {
                    const catCfg = getCategoryColor(comp.category_name);
                    const statusInfo = getStatusBadgeStyle(comp.status);
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        onClick={() => {
                          setSelectedComplaint(comp);
                          setFocusTick(v => v + 1);
                        }}
                        className="w-full p-2.5 rounded-2xl bg-slate-50 hover:bg-emerald-50/70 border border-slate-200 hover:border-[#095c54] text-left transition space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-black text-slate-500">
                            {comp.complaint_number}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase border ${statusInfo.badge}`}>
                            {statusInfo.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0f2925]">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: catCfg.hex }} />
                          <span className="truncate">{comp.category_name}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 truncate">
                          {comp.location?.address || `Ward ${ward}, Navsari`}
                        </p>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
                          <span className="truncate">
                            Team: <strong className="text-slate-700">{comp.assigned_team_name || 'Unassigned'}</strong>
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-[#095c54] shrink-0" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Complaint Details Modal */}
      {inspectComplaintId && (
        <ComplaintDetailsModal
          complaintId={inspectComplaintId}
          onClose={() => setInspectComplaintId(null)}
          onComplaintUpdated={() => fetchWardMapData(true)}
        />
      )}
    </div>
  );
};
