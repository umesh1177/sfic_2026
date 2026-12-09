import L from 'leaflet';
import { useState, useEffect, useCallback } from 'react';
import { OFFICIAL_NAVSARI_WARDS_GEOJSON } from './mapConfig.js';
import { api } from '../services/api.js';
import { useRealtimeRefresh } from '../services/realtime.js';

export type LandmarkKind = 'area' | 'road' | 'circle';

export interface WardLandmark {
  name: string;
  kind: LandmarkKind;
  lat: number;
  lng: number;
}

export function toSafeNavsariLatLng(a: number, b: number): [number, number] | null {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) return null;
  if (Math.abs(a) > 50 && Math.abs(b) < 50) return [b, a];
  return [a, b];
}

export function getPolygonLatLngsFromFeature(wardFeature: any): [number, number][] {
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

/**
 * Strict point-in-polygon OR directly on polygon boundary check.
 * Excludes any coordinate strictly outside the drawn ward boundary.
 */
export function isPointOnOrInsidePolygon(
  lat: number,
  lng: number,
  polygon: [number, number][],
  boundaryEpsDeg = 0.00018
): boolean {
  if (polygon.length < 3 || !Number.isFinite(lat) || !Number.isFinite(lng) || lat === 0 || lng === 0) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const y1 = polygon[i][0];
    const x1 = polygon[i][1];
    const y2 = polygon[j][0];
    const x2 = polygon[j][1];

    // Check proximity to boundary segment so points resting on the drawn border are included
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq > 0) {
      const t = Math.max(0, Math.min(1, ((lng - x1) * dx + (lat - y1) * dy) / lenSq));
      const projLng = x1 + t * dx;
      const projLat = y1 + t * dy;
      if (Math.hypot(lat - projLat, lng - projLng) <= boundaryEpsDeg) {
        return true;
      }
    }

    const intersect = (y1 > lat) !== (y2 > lat) && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1 + 1e-12) + x1;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPointInsidePolygon(lat: number, lng: number, polygon: [number, number][]): boolean {
  return isPointOnOrInsidePolygon(lat, lng, polygon);
}

// Shared live GeoJSON store so edits saved in Super Admin immediately propagate across all maps
let cachedLiveWardsGeoJson: any = OFFICIAL_NAVSARI_WARDS_GEOJSON;
const liveGeoJsonListeners = new Set<(gj: any) => void>();

export function setLiveWardsGeoJsonCache(gj: any): void {
  if (gj && Array.isArray(gj.features) && gj.features.length > 0) {
    cachedLiveWardsGeoJson = gj;
    liveGeoJsonListeners.forEach(fn => fn(cachedLiveWardsGeoJson));
  }
}

export async function refreshLiveWardsGeoJson(): Promise<any> {
  try {
    const res = await api.getWardsGeoJson();
    if (res?.data && Array.isArray(res.data.features) && res.data.features.length > 0) {
      setLiveWardsGeoJsonCache(res.data);
      return res.data;
    }
  } catch {
    // Keep existing cached / fallback GeoJSON
  }
  return cachedLiveWardsGeoJson;
}

export function useLiveWardsGeoJson() {
  const [wardsGeoJson, setWardsGeoJson] = useState<any>(cachedLiveWardsGeoJson);

  const reload = useCallback(() => {
    refreshLiveWardsGeoJson();
  }, []);

  useEffect(() => {
    liveGeoJsonListeners.add(setWardsGeoJson);
    refreshLiveWardsGeoJson();
    return () => {
      liveGeoJsonListeners.delete(setWardsGeoJson);
    };
  }, []);

  useRealtimeRefresh(['admin', 'analytics'], () => {
    refreshLiveWardsGeoJson();
  });

  return { wardsGeoJson, reloadWardsGeoJson: reload };
}

export function getWardPolygonByNumber(
  wardNumber: number,
  geoJsonSource?: any
): {
  feature: any;
  polygon: [number, number][];
  center: [number, number];
  wardName: string;
} {
  const source =
    geoJsonSource && Array.isArray(geoJsonSource.features) && geoJsonSource.features.length > 0
      ? geoJsonSource
      : cachedLiveWardsGeoJson || OFFICIAL_NAVSARI_WARDS_GEOJSON;
  const features = source.features || [];
  let feature = features.find((f: any) => Number(f?.properties?.ward_number) === Number(wardNumber));
  let polygon = getPolygonLatLngsFromFeature(feature);

  if (polygon.length < 3) {
    const fb = (OFFICIAL_NAVSARI_WARDS_GEOJSON.features || []).find(
      (f: any) => Number(f?.properties?.ward_number) === Number(wardNumber)
    ) || OFFICIAL_NAVSARI_WARDS_GEOJSON.features?.[0];
    feature = feature || fb;
    polygon = getPolygonLatLngsFromFeature(fb);
  }

  const wardName = feature?.properties?.ward_name || `Ward ${wardNumber}`;

  if (polygon.length >= 3) {
    const bounds = L.latLngBounds(polygon.map(p => L.latLng(p[0], p[1])));
    const c = bounds.getCenter();
    return { feature, polygon, center: [c.lat, c.lng], wardName };
  }
  return {
    feature,
    polygon: [],
    center: [20.9250 + wardNumber * 0.002, 72.9220 + wardNumber * 0.002],
    wardName
  };
}

const RAW_WARD_LANDMARKS: Record<number, WardLandmark[]> = {
  1: [
    { name: 'Lunsikui Ground Area', kind: 'area', lat: 20.9508, lng: 72.9212 },
    { name: 'Tower Road', kind: 'road', lat: 20.9462, lng: 72.9278 },
    { name: 'Clock Tower Circle', kind: 'circle', lat: 20.9428, lng: 72.9245 },
    { name: 'Kabilpore Gate Area', kind: 'area', lat: 20.9495, lng: 72.9310 }
  ],
  2: [
    { name: 'Railway Station Road', kind: 'road', lat: 20.9445, lng: 72.9410 },
    { name: 'Fuwara Circle', kind: 'circle', lat: 20.9488, lng: 72.9455 },
    { name: 'Golwad Bazar Area', kind: 'area', lat: 20.9422, lng: 72.9488 },
    { name: 'Mota Bazar Road', kind: 'road', lat: 20.9510, lng: 72.9395 }
  ],
  3: [
    { name: 'Dudhiya Talao Lake Area', kind: 'area', lat: 20.9348, lng: 72.9275 },
    { name: 'Ashapuri Mandir Circle', kind: 'circle', lat: 20.9292, lng: 72.9245 },
    { name: 'Dudhiya Talao Promenade Rd', kind: 'road', lat: 20.9315, lng: 72.9312 },
    { name: 'Asha Nagar Area', kind: 'area', lat: 20.9235, lng: 72.9285 },
    { name: 'Lunsikui Link Road', kind: 'road', lat: 20.9372, lng: 72.9230 }
  ],
  4: [
    { name: 'Sayaji Road', kind: 'road', lat: 20.9332, lng: 72.9435 },
    { name: 'Kaliawadi Circle', kind: 'circle', lat: 20.9280, lng: 72.9408 },
    { name: 'Sayaji Library Area', kind: 'area', lat: 20.9350, lng: 72.9490 },
    { name: 'Moti Talav Road', kind: 'road', lat: 20.9268, lng: 72.9495 }
  ],
  5: [
    { name: 'Jalalpore Main Road', kind: 'road', lat: 20.9425, lng: 72.9090 },
    { name: 'Jalalpore Bus Circle', kind: 'circle', lat: 20.9480, lng: 72.9052 },
    { name: 'Chhapra Commercial Area', kind: 'area', lat: 20.9382, lng: 72.9142 },
    { name: 'Chhapra Octroi Road', kind: 'road', lat: 20.9540, lng: 72.9102 }
  ],
  6: [
    { name: 'Shantadevi Road', kind: 'road', lat: 20.9438, lng: 72.9575 },
    { name: 'Vijalpore Crossing Circle', kind: 'circle', lat: 20.9365, lng: 72.9615 },
    { name: 'Shantadevi Market Area', kind: 'area', lat: 20.9495, lng: 72.9648 },
    { name: 'Vijalpore Main Road', kind: 'road', lat: 20.9345, lng: 72.9685 }
  ],
  7: [
    { name: 'Gandevi Main Road', kind: 'road', lat: 20.9155, lng: 72.9410 },
    { name: 'GIDC Sector 2 Circle', kind: 'circle', lat: 20.9088, lng: 72.9455 },
    { name: 'GIDC Industrial Area', kind: 'area', lat: 20.9195, lng: 72.9482 },
    { name: 'Fire Station Approach Rd', kind: 'road', lat: 20.9035, lng: 72.9428 }
  ],
  8: [
    { name: 'Madhumati Riverfront Area', kind: 'area', lat: 20.9645, lng: 72.9225 },
    { name: 'Tata Hall Circle', kind: 'circle', lat: 20.9592, lng: 72.9278 },
    { name: 'Parsi Wad Heritage Rd', kind: 'road', lat: 20.9682, lng: 72.9310 }
  ],
  9: [
    { name: 'Sandhkuva Circle', kind: 'circle', lat: 20.9585, lng: 72.9445 },
    { name: 'Junathana Market Area', kind: 'area', lat: 20.9632, lng: 72.9522 },
    { name: 'Sandhkuva-Station Road', kind: 'road', lat: 20.9685, lng: 72.9440 }
  ],
  10: [
    { name: 'Vejalpore Extension Area', kind: 'area', lat: 20.9225, lng: 72.9635 },
    { name: 'South Bypass Circle', kind: 'circle', lat: 20.9145, lng: 72.9602 },
    { name: 'Vejalpore Ring Road', kind: 'road', lat: 20.9265, lng: 72.9575 }
  ],
  11: [
    { name: 'Sarbhan Chokdi Circle', kind: 'circle', lat: 20.9192, lng: 72.9078 },
    { name: 'Aru Gram Road', kind: 'road', lat: 20.9125, lng: 72.9152 },
    { name: 'Sarbhan Residential Area', kind: 'area', lat: 20.9248, lng: 72.9175 }
  ],
  12: [
    { name: 'Eru Char Rasta Circle', kind: 'circle', lat: 20.9035, lng: 72.9195 },
    { name: 'NAU Campus Road', kind: 'road', lat: 20.8968, lng: 72.9135 },
    { name: 'Tariacolony Area', kind: 'area', lat: 20.9062, lng: 72.9295 },
    { name: 'Mahuva Highway Road', kind: 'road', lat: 20.8935, lng: 72.9285 },
    { name: 'Chikhli Approach Circle', kind: 'circle', lat: 20.8995, lng: 72.9345 }
  ],
  13: [
    { name: 'Dandi Coastal Road', kind: 'road', lat: 20.9295, lng: 72.8885 },
    { name: 'Matwad Creek Circle', kind: 'circle', lat: 20.9212, lng: 72.8932 },
    { name: 'Dandi Heritage Area', kind: 'area', lat: 20.9375, lng: 72.8950 }
  ]
};

export function getWardLandmarks(
  wardNumber: number,
  customPolygon?: [number, number][]
): WardLandmark[] {
  const { polygon: livePolygon, center: liveCenter } = getWardPolygonByNumber(wardNumber);
  const polygon = customPolygon && customPolygon.length >= 3 ? customPolygon : livePolygon;
  const center: [number, number] =
    polygon.length >= 3
      ? (() => {
          const b = L.latLngBounds(polygon.map(p => L.latLng(p[0], p[1])));
          const c = b.getCenter();
          return [c.lat, c.lng];
        })()
      : liveCenter;
  const raw = RAW_WARD_LANDMARKS[Number(wardNumber)] || [
    { name: `Ward ${wardNumber} Civic Center`, kind: 'area', lat: center[0], lng: center[1] },
    { name: `Ward ${wardNumber} Main Road`, kind: 'road', lat: center[0] + 0.002, lng: center[1] - 0.002 },
    { name: `Ward ${wardNumber} Chowk Circle`, kind: 'circle', lat: center[0] - 0.002, lng: center[1] + 0.002 }
  ];

  return raw.map((item, idx) => {
    if (polygon.length < 3 || isPointOnOrInsidePolygon(item.lat, item.lng, polygon)) {
      return item;
    }
    // Pull proportionally toward ward centroid until strictly inside
    for (let t = 0.25; t <= 0.9; t += 0.2) {
      const nLat = item.lat + (center[0] - item.lat) * t;
      const nLng = item.lng + (center[1] - item.lng) * t;
      if (isPointOnOrInsidePolygon(nLat, nLng, polygon)) {
        return { ...item, lat: nLat, lng: nLng };
      }
    }
    const angle = idx * 2.1;
    return {
      ...item,
      lat: center[0] + Math.sin(angle) * 0.0014,
      lng: center[1] + Math.cos(angle) * 0.0014
    };
  });
}

function escapeLabel(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function createGeographicLandmarkIcon(landmark: WardLandmark): L.DivIcon {
  const palette =
    landmark.kind === 'circle'
      ? { bg: '#eef2ff', border: '#6366f1', text: '#312e81', tag: 'CIRCLE' }
      : landmark.kind === 'road'
      ? { bg: '#fffbeb', border: '#f59e0b', text: '#78350f', tag: 'ROAD' }
      : { bg: '#ecfdf5', border: '#10b981', text: '#064e3b', tag: 'AREA' };

  return L.divIcon({
    className: 'ward-geo-label',
    html: `
      <div style="
        display:inline-flex;
        align-items:center;
        gap:4px;
        background:${palette.bg};
        border:1px solid ${palette.border};
        border-radius:9999px;
        padding:2px 7px;
        box-shadow:0 2px 6px rgba(15,23,42,0.12);
        white-space:nowrap;
        pointer-events:none;
      ">
        <span style="font-size:8px;font-weight:900;color:${palette.border};letter-spacing:0.04em;font-family:system-ui,sans-serif;">${palette.tag}</span>
        <span style="font-size:10px;font-weight:800;color:${palette.text};font-family:system-ui,sans-serif;">${escapeLabel(landmark.name)}</span>
      </div>
    `,
    iconSize: [140, 22],
    iconAnchor: [70, 11]
  });
}
