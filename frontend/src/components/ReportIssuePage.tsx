import React, { useState, useEffect, useRef } from 'react';
import {
  MapContainer,
  TileLayer,
  GeoJSON,
  useMap,
  useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
import {
  ArrowLeft,
  Camera,
  Upload,
  Mic,
  MicOff,
  MapPin,
  Compass,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  Check,
  X,
  SwitchCamera,
  ThumbsUp,
  ExternalLink,
  AlertCircle,
  Volume2,
  MousePointerClick,
  FileText,
  Users
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { api } from '../services/api.js';
import { enqueueOfflineSubmission, isNetworkError } from '../services/offlineSync.js';
import {
  extractImageVisualFeatures,
  checkLocalCleanlinessRelevance,
  detectCategoryFromVisualFeatures,
  ExtractedVisualFeatures
} from '../utils/imageFeatures.js';
import { checkTextForAbuse } from '../utils/moderation.js';
import { ComplaintCategory, Complaint } from '../types/index.js';
import { Language, translations } from '../i18n/translations.js';
import { MAP_CONFIG, OFFICIAL_NAVSARI_WARDS_GEOJSON } from '../config/mapConfig.js';
import { CategoryVisualSymbol } from './CategoryVisualSymbol.js';

function isPointInPolygon(lngLat: [number, number], ring: number[][]): boolean {
  const [x, y] = lngLat;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function getPolygonCentroid(ring: number[][]): [number, number] {
  if (!ring || ring.length === 0) return MAP_CONFIG.center;
  let sumLat = 0;
  let sumLng = 0;
  const count = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.length - 1
    : ring.length;
  for (let i = 0; i < count; i++) {
    sumLng += Number(ring[i][0]);
    sumLat += Number(ring[i][1]);
  }
  return [Number((sumLat / count).toFixed(6)), Number((sumLng / count).toFixed(6))];
}

function isInsideNavsariCity(lat: number, lng: number): boolean {
  return lat >= 20.84 && lat <= 21.03 && lng >= 72.83 && lng <= 73.04;
}

function clampToNavsariBounds(lat: number, lng: number): [number, number] {
  const cLat = Math.max(20.85, Math.min(21.01, lat));
  const cLng = Math.max(72.84, Math.min(73.02, lng));
  return [Number(cLat.toFixed(6)), Number(cLng.toFixed(6))];
}

interface ReportIssuePageProps {
  onBack: () => void;
  categories: ComplaintCategory[];
  onComplaintSubmitted: (complaint: Complaint) => void;
  lang: Language;
  onNavigateToComplaints: () => void;
}

// Controller component to fly map ONLY on programmatic moves and ensure Leaflet sizes tiles properly on mount
function MapCenterController({ center, moveTick }: { center: [number, number]; moveTick: number }) {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => {
      map.invalidateSize();
    }, 120);
    return () => clearTimeout(t);
  }, [map]);
  useEffect(() => {
    if (moveTick === 0) return;
    const targetZoom = Math.max(map.getZoom(), 13);
    map.flyTo(center, targetZoom, { duration: 0.7 });
  }, [moveTick, map]);
  return null;
}

// Explicit Zoom In / Zoom Out / Full Navsari View controls inside map
function MapZoomControls({ onResetCityView }: { onResetCityView: () => void }) {
  const map = useMap();
  return (
    <div className="absolute top-2.5 right-2.5 z-[25] flex flex-col gap-1.5">
      <div className="flex flex-col rounded-xl overflow-hidden bg-white/95 backdrop-blur-md border border-[#b8e0d7] shadow-md">
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            map.zoomIn();
          }}
          className="px-2.5 py-1.5 text-sm font-black text-[#095c54] hover:bg-[#e6f4f1] transition border-b border-slate-200"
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
          className="px-2.5 py-1.5 text-sm font-black text-[#095c54] hover:bg-[#e6f4f1] transition"
          title="Zoom Out"
        >
          −
        </button>
      </div>
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          map.flyTo(MAP_CONFIG.center, 12, { duration: 0.6 });
          onResetCityView();
        }}
        className="px-2.5 py-1 rounded-xl bg-white/95 backdrop-blur-md border border-[#b8e0d7] text-[10px] font-black text-[#095c54] hover:bg-[#e6f4f1] shadow-md transition whitespace-nowrap"
        title="Zoom out to see all 13 Navsari wards"
      >
        Zoom Out All
      </button>
    </div>
  );
}

// Map event listener: updates picked location as user drags or clicks the map without resetting their zoom level
function MapMoveListener({ onLocationChanged }: { onLocationChanged: (lat: number, lng: number) => void }) {
  const map = useMapEvents({
    dragend() {
      const c = map.getCenter();
      onLocationChanged(c.lat, c.lng);
    },
    click(e) {
      const [cLat, cLng] = clampToNavsariBounds(e.latlng.lat, e.latlng.lng);
      map.panTo([cLat, cLng], { animate: true, duration: 0.4 });
      onLocationChanged(cLat, cLng);
    }
  });
  return null;
}

// Comprehensive civic categories with visual illustrations
export const DEFAULT_CATEGORIES: ComplaintCategory[] = [
  {
    id: 'cat-01',
    category_name: 'Littering',
    category_name_gu: 'કચરો ફેંકવો',
    category_name_hi: 'कचरा फैलाना',
    description: 'Public litter on streets, sidewalks, and market areas',
    icon: 'Trash2',
    is_active: true
  },
  {
    id: 'cat-02',
    category_name: 'Open Garbage Dumping',
    category_name_gu: 'ખુલ્લામાં કચરો ઠાલવવો',
    category_name_hi: 'खुले में कचरा डंपिंग',
    description: 'Unauthorized garbage dump heaps on vacant plots or roadside',
    icon: 'AlertTriangle',
    is_active: true
  },
  {
    id: 'cat-03',
    category_name: 'Overflowing Dustbin',
    category_name_gu: 'ઉભરાતી કચરાપેટી',
    category_name_hi: 'कूड़ेदान का ओवरफ्लो',
    description: 'Community dustbins and municipal bins overflowing with waste',
    icon: 'Archive',
    is_active: true
  },
  {
    id: 'cat-04',
    category_name: 'Roadside Garbage',
    category_name_gu: 'રસ્તા કિનારે કચરો',
    category_name_hi: 'सड़क किनारे कचरा',
    description: 'Accumulated debris, plastic packaging, and leaves along roads',
    icon: 'Truck',
    is_active: true
  },
  {
    id: 'cat-05',
    category_name: 'Drainage / Waste Accumulation',
    category_name_gu: 'ગટર / કચરો જમા થવો',
    category_name_hi: 'नाली या जल जमाव और कचरा',
    description: 'Choked drains, sewage overflow, and stagnant filthy waste water',
    icon: 'Droplets',
    is_active: true
  },
  {
    id: 'cat-06',
    category_name: 'Other Cleanliness Issues',
    category_name_gu: 'અન્ય સ્વચ્છતા સમસ્યાઓ',
    category_name_hi: 'अन्य स्वच्छता समस्याएं',
    description: 'Dead animal disposal, construction debris, or public toilet issues',
    icon: 'HelpCircle',
    is_active: true
  },
  {
    id: 'cat-07',
    category_name: 'Potholes / Degraded Road',
    category_name_gu: 'ખાડા / તૂટેલો રસ્તો',
    category_name_hi: 'सड़क के गड्ढे / खराब सड़क',
    description: 'Potholes, cracks, and degraded road surface causing traffic hazards',
    icon: 'Road',
    is_active: true
  },
  {
    id: 'cat-08',
    category_name: 'Fallen Tree / Blockage',
    category_name_gu: 'પડેલું ઝાડ / માર્ગ અવરોધ',
    category_name_hi: 'गिरा हुआ पेड़ / मार्ग अवरोध',
    description: 'Fallen branches, uprooted trees, or uncollected garden green waste',
    icon: 'TreePine',
    is_active: true
  },
  {
    id: 'cat-09',
    category_name: 'Railing / Parapet Damaged',
    category_name_gu: 'રેલિંગ / પેરાપેટ નુકસાન',
    category_name_hi: 'क्षतिग्रस्त रेलिंग / संरचना',
    description: 'Damaged pedestrian railings, parapet walls, or culvert slabs',
    icon: 'ShieldAlert',
    is_active: true
  },
  {
    id: 'cat-10',
    category_name: 'Road Overtopped / Waterlogging',
    category_name_gu: 'રસ્તા પર પાણી ભરાવું',
    category_name_hi: 'सड़क पर जलभराव / ओवरफ्लो',
    description: 'Severe waterlogging or flood water overtopping the road',
    icon: 'Waves',
    is_active: true
  }
];

// Client-side instant keyword detector for immediate responsive category assignment
const detectCategoryFromText = (text: string, filename: string): string => {
  const combined = `${text} ${filename}`.toLowerCase();
  if (
    combined.includes('pothole') ||
    combined.includes('crater') ||
    combined.includes('khada') ||
    combined.includes('degraded') ||
    combined.includes('ખાડા') ||
    combined.includes('गड्ढा')
  ) {
    return 'cat-07'; // Potholes / Degraded Road
  }
  if (
    combined.includes('tree') ||
    combined.includes('branch') ||
    combined.includes('ઝાડ') ||
    combined.includes('વૃક્ષ') ||
    combined.includes('पेड़')
  ) {
    return 'cat-08'; // Fallen Tree
  }
  if (
    combined.includes('railing') ||
    combined.includes('parapet') ||
    combined.includes('bridge') ||
    combined.includes('રેલિંગ') ||
    combined.includes('પુલ')
  ) {
    return 'cat-09'; // Railing / Parapet Damaged
  }
  if (
    combined.includes('overtop') ||
    combined.includes('waterlog') ||
    combined.includes('flood') ||
    combined.includes('ભરાયેલું પાણી')
  ) {
    return 'cat-10'; // Road Overtopped
  }
  if (
    combined.includes('drain') ||
    combined.includes('gutter') ||
    combined.includes('water') ||
    combined.includes('sewage') ||
    combined.includes('sewer') ||
    combined.includes('stagnant') ||
    combined.includes('ગટર') ||
    combined.includes('નાલી')
  ) {
    return 'cat-05'; // Drainage / Waste Accumulation
  }
  if (
    combined.includes('bin') ||
    combined.includes('dustbin') ||
    combined.includes('container') ||
    combined.includes('box') ||
    combined.includes('can') ||
    combined.includes('overfill') ||
    combined.includes('overflow') ||
    combined.includes('કચરાપેટી') ||
    combined.includes('कूड़ेदान')
  ) {
    return 'cat-03'; // Overflowing Dustbin
  }
  if (
    combined.includes('dump') ||
    combined.includes('heap') ||
    combined.includes('pile') ||
    combined.includes('plot') ||
    combined.includes('open') ||
    combined.includes('mound') ||
    combined.includes('ઢગલો') ||
    combined.includes('ढेर')
  ) {
    return 'cat-02'; // Open Garbage Dumping
  }
  if (
    combined.includes('road') ||
    combined.includes('street') ||
    combined.includes('footpath') ||
    combined.includes('side') ||
    combined.includes('divider') ||
    combined.includes('pavement') ||
    combined.includes('ફૂટપાથ') ||
    combined.includes('સડક') ||
    combined.includes('सड़क')
  ) {
    return 'cat-04'; // Roadside Garbage
  }
  if (
    combined.includes('litter') ||
    combined.includes('plastic') ||
    combined.includes('bottle') ||
    combined.includes('cup') ||
    combined.includes('wrapper') ||
    combined.includes('pouch') ||
    combined.includes('પ્લાસ્ટિક')
  ) {
    return 'cat-01'; // Littering
  }
  return 'cat-06'; // Other
};

export const ReportIssuePage: React.FC<ReportIssuePageProps> = ({
  onBack,
  categories,
  onComplaintSubmitted,
  lang,
  onNavigateToComplaints
}) => {
  const t = translations[lang];

  // 1. Photo & Evidence State (Starts empty - no prefilled dummy photo)
  const [imageUrl, setImageUrl] = useState<string>('');
  const [imageFileName, setImageFileName] = useState<string>('');
  const [imageValidationStatus, setImageValidationStatus] = useState<string>('');
  const [isLiveCameraOpen, setIsLiveCameraOpen] = useState<boolean>(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Hidden native camera & gallery inputs
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // 2. Form & Category State (Starts empty - citizen enters their own issue)
  const [description, setDescription] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('cat-03');
  const [aiIdentifiedCategory, setAiIdentifiedCategory] = useState<{ id: string; name: string; confidence: number } | null>(null);
  const [isCategoryManuallyOverridden, setIsCategoryManuallyOverridden] = useState<boolean>(false);
  const [pendingCategoryChange, setPendingCategoryChange] = useState<string | null>(null);
  const [isUrgent, setIsUrgent] = useState<boolean>(false);

  // 3. Location & Map State (Always anchored to Navsari Municipal Bounds)
  const [selectedWardNumber, setSelectedWardNumber] = useState<number>(3);
  const [isManualWardSelected, setIsManualWardSelected] = useState<boolean>(false);
  const [mapCenter, setMapCenter] = useState<[number, number]>(MAP_CONFIG.center);
  const [programmaticMoveTick, setProgrammaticMoveTick] = useState<number>(0);
  const mapCenterRef = useRef<[number, number]>(MAP_CONFIG.center);
  const hasUserPickedLocationRef = useRef<boolean>(false);
  const reverseGeocodeSeqRef = useRef<number>(0);
  const [isOutsideNavsariGps, setIsOutsideNavsariGps] = useState<boolean>(false);
  const [wardsGeoJson, setWardsGeoJson] = useState<GeoJSON.FeatureCollection>(OFFICIAL_NAVSARI_WARDS_GEOJSON);
  const [address, setAddress] = useState<string>('Detecting Navsari street & area...');
  const [isGeocodingAddress, setIsGeocodingAddress] = useState<boolean>(false);
  const [landmark, setLandmark] = useState<string>('');
  const [isGpsLoading, setIsGpsLoading] = useState<boolean>(true);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const FALLBACK_NAVSARI_WARDS = [
    { number: 1, name: 'Ward 1 - Lunsikui / Tower Road', center: [20.9475, 72.9275] as [number, number] },
    { number: 2, name: 'Ward 2 - Station Road / Fuwara', center: [20.9475, 72.9425] as [number, number] },
    { number: 3, name: 'Ward 3 - Dudhiya Talao / Ashapuri', center: [20.9325, 72.9275] as [number, number] },
    { number: 4, name: 'Ward 4 - Kaliawadi / Sayaji Road', center: [20.9325, 72.9425] as [number, number] },
    { number: 5, name: 'Ward 5 - Jalalpore Road / Shanta Devi', center: [20.9475, 72.9100] as [number, number] },
    { number: 6, name: 'Ward 6 - Vijalpore North / Eru Char Rasta', center: [20.9175, 72.9250] as [number, number] },
    { number: 7, name: 'Ward 7 - Vijalpore South / GIDC', center: [20.9175, 72.9450] as [number, number] },
    { number: 8, name: 'Ward 8 - Madhumati / Parsi Wad', center: [20.9625, 72.9290] as [number, number] },
    { number: 9, name: 'Ward 9 - Sandhkuva / Junathana', center: [20.9625, 72.9450] as [number, number] },
    { number: 10, name: 'Ward 10 - Chhapra Road / Vejalpore', center: [20.9475, 72.9625] as [number, number] },
    { number: 11, name: 'Ward 11 - Vansda Road / Italva', center: [20.9200, 72.9625] as [number, number] },
    { number: 12, name: 'Ward 12 - Mahuva Highway / Chikhli Approach', center: [20.9000, 72.9150] as [number, number] },
    { number: 13, name: 'Ward 13 - Dandi Coastal Corridor', center: [20.9350, 72.8925] as [number, number] },
  ];

  // Fetch live Navsari wards GeoJSON from backend so Admin boundary changes apply automatically
  useEffect(() => {
    api.getWardsGeoJson()
      .then((res: any) => {
        if (res?.data?.type === 'FeatureCollection' && Array.isArray(res.data.features) && res.data.features.length > 0) {
          setWardsGeoJson(res.data);
        }
      })
      .catch(() => {});
  }, []);

  const NAVSARI_WARDS_LIST = React.useMemo(() => {
    const features = wardsGeoJson?.features || [];
    if (features.length === 0) return FALLBACK_NAVSARI_WARDS;
    return features
      .map((f: any) => {
        const wn = Number(f.properties?.ward_number || 0);
        const wName = f.properties?.ward_name || `Ward ${wn}`;
        const ring = f.geometry?.type === 'Polygon' ? f.geometry.coordinates?.[0] : [];
        const centroid = ring && ring.length > 0 ? getPolygonCentroid(ring) : (FALLBACK_NAVSARI_WARDS.find(w => w.number === wn)?.center || MAP_CONFIG.center);
        return {
          number: wn,
          name: `Ward ${wn} - ${wName}`,
          center: centroid,
          ring
        };
      })
      .filter((w: any) => w.number > 0)
      .sort((a: any, b: any) => a.number - b.number);
  }, [wardsGeoJson]);

  // Helper to detect ward from coordinates: point-in-polygon first, then closest ward centroid
  const detectWardFromCoordinates = (lat: number, lng: number): number => {
    const features = wardsGeoJson?.features || [];
    for (const f of features) {
      const ring = (f.geometry as any)?.type === 'Polygon' ? (f.geometry as any).coordinates?.[0] : null;
      const wn = Number((f.properties as any)?.ward_number || 0);
      if (wn > 0 && Array.isArray(ring) && ring.length >= 3 && isPointInPolygon([lng, lat], ring)) {
        return wn;
      }
    }

    let closestWard = 3;
    let minDistanceSq = Infinity;
    for (const ward of NAVSARI_WARDS_LIST) {
      const dLat = lat - ward.center[0];
      const dLng = lng - ward.center[1];
      const distSq = dLat * dLat + dLng * dLng;
      if (distSq < minDistanceSq) {
        minDistanceSq = distSq;
        closestWard = ward.number;
      }
    }
    return closestWard;
  };

  const handleWardChange = (wardNum: number) => {
    hasUserPickedLocationRef.current = true;
    setSelectedWardNumber(wardNum);
    setIsManualWardSelected(true);
    // Center Navsari map into the selected ward so complaints always store authentic Navsari ward coordinates
    const targetWard = NAVSARI_WARDS_LIST.find(w => w.number === wardNum);
    if (targetWard) {
      mapCenterRef.current = targetWard.center;
      setMapCenter(targetWard.center);
      setProgrammaticMoveTick(t => t + 1);
      reverseGeocode(targetWard.center[0], targetWard.center[1], wardNum);
    }
  };

  // 4. Real Speech-To-Text State
  const [isListeningSpeech, setIsListeningSpeech] = useState<boolean>(false);
  const [speechLang, setSpeechLang] = useState<'gu-IN' | 'hi-IN' | 'en-IN'>(
    lang === 'gu' ? 'gu-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN'
  );
  const [speechError, setSpeechError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  // 5. Profanity & Abuse Check State
  const [abuseAlert, setAbuseAlert] = useState<{ isSafe: boolean; detectedWord?: string; reason?: string }>({
    isSafe: true
  });

  // 6. Short-Range Duplicate Detection State (200m radius monitoring)
  const [duplicateMatches, setDuplicateMatches] = useState<any[]>([]);
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState<boolean>(false);
  const [dismissedDuplicates, setDismissedDuplicates] = useState<boolean>(false);
  const [upvotedComplaintIds, setUpvotedComplaintIds] = useState<string[]>([]);

  // 7. Status & Success State
  const [loading, setLoading] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedComplaint, setSubmittedComplaint] = useState<Complaint | null>(null);
  const [savedOfflineInfo, setSavedOfflineInfo] = useState<{ label: string; ward: number; address: string } | null>(null);
  const [aiTrainedInfo, setAiTrainedInfo] = useState<{ trained: boolean; totalSamples: number } | null>(null);
  const [imageVisualFeatures, setImageVisualFeatures] = useState<ExtractedVisualFeatures | null>(null);
  const [photoRejectedAlert, setPhotoRejectedAlert] = useState<string | null>(null);

  // Reverse geocoding helper to extract detailed street, society/colony, landmark & area address
  const reverseGeocode = async (lat: number, lng: number, wardHint?: number) => {
    const seq = ++reverseGeocodeSeqRef.current;
    setIsGeocodingAddress(true);

    const wardObj = NAVSARI_WARDS_LIST.find(w => w.number === (wardHint ?? detectWardFromCoordinates(lat, lng)));
    const wardAreaFallback = wardObj
      ? `${wardObj.name.replace(/^Ward \d+\s*-\s*/i, '')}, Ward ${wardObj.number}, Navsari`
      : 'Navsari Municipal Area, Navsari';

    const dedupeJoin = (parts: (string | undefined | null)[]) => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const raw of parts) {
        const clean = String(raw || '').trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (lower === 'gujarat' || lower === 'india' || /^\d{6}$/.test(lower)) continue;
        if (!seen.has(lower)) {
          seen.add(lower);
          out.push(clean);
        }
      }
      return out.join(', ');
    };

    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`
      );
      if (seq !== reverseGeocodeSeqRef.current) return;
      if (response.ok) {
        const data = await response.json();
        const a = data.address || {};
        const poi =
          a.amenity ||
          a.building ||
          a.shop ||
          a.office ||
          a.leisure ||
          a.tourism ||
          a.historic ||
          a.commercial ||
          (data.name && data.name !== a.road && data.name !== a.city ? data.name : '');
        const road = [a.house_number, a.road || a.pedestrian || a.footway || a.path].filter(Boolean).join(' ');
        const society = a.residential || a.neighbourhood || a.quarter || a.hamlet || a.city_block || '';
        const area = a.suburb || a.town || a.village || a.city_district || '';
        const city = a.city || a.town || a.state_district || 'Navsari';

        let formatted = dedupeJoin([poi, road, society, area, city]);
        if (!formatted || formatted.toLowerCase() === 'navsari') {
          const rawDisplayParts = String(data.display_name || '')
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean)
            .slice(0, 4);
          formatted = dedupeJoin(rawDisplayParts);
        }

        if (formatted && seq === reverseGeocodeSeqRef.current) {
          setAddress(formatted);
          setIsGeocodingAddress(false);
          return;
        }
      }
    } catch {
      // Try secondary geocoder
    }

    try {
      const res2 = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
      );
      if (seq !== reverseGeocodeSeqRef.current) return;
      if (res2.ok) {
        const d2 = await res2.json();
        const informative = Array.isArray(d2.localityInfo?.informative)
          ? d2.localityInfo.informative
              .map((i: any) => i.name)
              .filter((n: string) => n && !/india|gujarat|navsari district/i.test(n))
              .slice(0, 2)
          : [];
        const formatted2 = dedupeJoin([d2.locality, ...informative, d2.city || 'Navsari']);
        if (formatted2 && seq === reverseGeocodeSeqRef.current) {
          setAddress(formatted2);
          setIsGeocodingAddress(false);
          return;
        }
      }
    } catch {
      // Fallback below
    }

    if (seq === reverseGeocodeSeqRef.current) {
      setAddress(wardAreaFallback);
      setIsGeocodingAddress(false);
    }
  };

  const applyLocation = (lat: number, lng: number, isRealFix = true, explicitByUser = false) => {
    // Never overwrite a location/ward the citizen already picked on the map or dropdown via background GPS updates
    if (!explicitByUser && hasUserPickedLocationRef.current) {
      return;
    }

    // Keep map anchored inside Navsari bounds even if citizen's live GPS is in another city (e.g. Ahmedabad)
    if (!isInsideNavsariCity(lat, lng)) {
      setIsOutsideNavsariGps(true);
      const currentPin = mapCenterRef.current;
      const navFallback = isInsideNavsariCity(currentPin[0], currentPin[1]) ? currentPin : MAP_CONFIG.center;
      mapCenterRef.current = navFallback;
      setMapCenter(navFallback);
      if (explicitByUser) {
        setProgrammaticMoveTick(t => t + 1);
      }
      const detected = detectWardFromCoordinates(navFallback[0], navFallback[1]);
      setSelectedWardNumber(detected);
      setIsManualWardSelected(false);
      reverseGeocode(navFallback[0], navFallback[1], detected);
      setIsGpsLoading(false);
      setGpsError(null);
      return;
    }

    setIsOutsideNavsariGps(false);
    mapCenterRef.current = [lat, lng];
    setMapCenter([lat, lng]);
    setProgrammaticMoveTick(t => t + 1);
    const detected = detectWardFromCoordinates(lat, lng);
    setSelectedWardNumber(detected);
    setIsManualWardSelected(false);
    reverseGeocode(lat, lng, detected);
    setIsGpsLoading(false);
    setGpsError(null);
    try {
      sessionStorage.setItem(
        'swachhsetu_live_gps',
        JSON.stringify({ lat, lng, isRealGps: isRealFix, updatedAt: Date.now() })
      );
    } catch {
      // ignore
    }
  };

  const fallbackToIpLocation = async () => {
    try {
      const res = await fetch('https://freeipapi.com/api/json');
      if (res.ok) {
        const data = await res.json();
        if (data.latitude && data.longitude) {
          applyLocation(Number(data.latitude), Number(data.longitude), true);
          return;
        }
      }
    } catch {
      // ignore
    }

    try {
      const res2 = await fetch('https://api.bigdatacloud.net/data/reverse-geocode-client');
      if (res2.ok) {
        const data2 = await res2.json();
        if (data2.latitude && data2.longitude) {
          applyLocation(Number(data2.latitude), Number(data2.longitude), true);
          return;
        }
      }
    } catch {
      // ignore
    }

    // If completely unable to locate, notify citizen and set pin
    setIsGpsLoading(false);
    setGpsError('Could not acquire automatic GPS. Drag or tap on the map to set your exact location.');
    applyLocation(20.9325, 72.9280, false);
  };

  // Fetch GPS location automatically on mount with robust multi-step fallback
  const fetchCurrentLocation = (forceRefresh = false) => {
    setIsGpsLoading(true);
    setGpsError(null);

    // If we already have a real verified Navsari GPS fix from this session and not forced, preview it immediately
    try {
      const cachedStr = sessionStorage.getItem('swachhsetu_live_gps');
      if (cachedStr && !forceRefresh) {
        const cached = JSON.parse(cachedStr);
        if (
          cached.lat &&
          cached.lng &&
          cached.isRealGps &&
          isInsideNavsariCity(cached.lat, cached.lng) &&
          Date.now() - (cached.updatedAt || 0) < 300000
        ) {
          setMapCenter([cached.lat, cached.lng]);
          const detected = detectWardFromCoordinates(cached.lat, cached.lng);
          setSelectedWardNumber(detected);
          setIsManualWardSelected(false);
          reverseGeocode(cached.lat, cached.lng);
          setIsGpsLoading(false);
        }
      }
    } catch {
      // ignore
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      fallbackToIpLocation();
      return;
    }

    // Step 1: Try high accuracy GPS (mobile phone with GPS hardware)
    navigator.geolocation.getCurrentPosition(
      pos => {
        applyLocation(Number(pos.coords.latitude.toFixed(6)), Number(pos.coords.longitude.toFixed(6)), true, forceRefresh);
      },
      _errHigh => {
        // Step 2: Fallback to standard accuracy (network/Wi-Fi on laptop or desktop)
        navigator.geolocation.getCurrentPosition(
          posLow => {
            applyLocation(Number(posLow.coords.latitude.toFixed(6)), Number(posLow.coords.longitude.toFixed(6)), true, forceRefresh);
          },
          _errFinal => {
            // Step 3: IP Geolocation fallback before falling back to default
            fallbackToIpLocation();
          },
          { enableHighAccuracy: false, timeout: 12000, maximumAge: 0 }
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  };

  useEffect(() => {
    fetchCurrentLocation();

    const handleLocationUpdate = (e: any) => {
      if (hasUserPickedLocationRef.current) return;
      if (e.detail?.lat && e.detail?.lng) {
        applyLocation(e.detail.lat, e.detail.lng, true, false);
      }
    };
    window.addEventListener('swachhsetu-location-update', handleLocationUpdate);
    return () => {
      window.removeEventListener('swachhsetu-location-update', handleLocationUpdate);
    };
  }, []);

  // Handle map movement / click: persist chosen Navsari pin and ALWAYS auto-select matching Ward in dropdown
  const handleMapLocationChanged = (lat: number, lng: number) => {
    hasUserPickedLocationRef.current = true;
    const [clampedLat, clampedLng] = clampToNavsariBounds(lat, lng);
    mapCenterRef.current = [clampedLat, clampedLng];
    setMapCenter([clampedLat, clampedLng]);
    const detected = detectWardFromCoordinates(clampedLat, clampedLng);
    setSelectedWardNumber(detected);
    setIsManualWardSelected(false);
    reverseGeocode(clampedLat, clampedLng, detected);
  };

  // Live Description Input Handler with Instant Abuse Detection
  const handleDescriptionChange = (newVal: string) => {
    setDescription(newVal);

    // Live Profanity & Abuse Check (Does NOT modify or overwrite AI-predicted category from photo)
    const abuse = checkTextForAbuse(newVal);
    setAbuseAlert(abuse);

    if (!abuse.isSafe) {
      setFormError(
        abuse.reason || `Prohibited offensive language detected ("${abuse.detectedWord}"). Please describe the civic issue constructively.`
      );
    } else {
      if (formError && formError.includes('Prohibited offensive language')) {
        setFormError(null);
      }
    }
  };

  // Unified visual analysis, relevance check & category prediction for BOTH uploads and live camera captures
  const analyzeAndValidatePhoto = async (
    b64: string,
    fileName: string,
    fileSize: number,
    source: 'live_camera' | 'upload'
  ) => {
    setPhotoRejectedAlert(null);
    setFormError(null);

    const visualFeatures = await extractImageVisualFeatures(b64);
    setImageVisualFeatures(visualFeatures);

    // 1. Immediate local cleanliness relevance gate (instant protection even offline)
    const localRel = checkLocalCleanlinessRelevance(visualFeatures);
    if (!localRel.isRelevant) {
      const msg =
        localRel.reason ||
        'This photo is not relevant to a cleanliness issue and cannot be submitted. Please capture a clear photo of the civic issue.';
      setPhotoRejectedAlert(msg);
      setImageUrl('');
      setAiIdentifiedCategory(null);
      setImageValidationStatus('Photo rejected — Not a cleanliness issue');
      return;
    }

    // 2. Backend + PyTorch ML classification & semantic relevance validation
    // Empty description is intentionally passed so prediction is 100% determined from the photo image
    try {
      const mlRes = await api.classifyImage(fileName, fileSize, '', b64, visualFeatures, source);
      if (mlRes.data?.is_relevant === false) {
        const msg =
          mlRes.data.relevance_reason ||
          'This photo is not relevant to a cleanliness issue and cannot be submitted. Please capture a clear photo of the civic problem.';
        setPhotoRejectedAlert(msg);
        setImageUrl('');
        setAiIdentifiedCategory(null);
        setImageValidationStatus('Photo rejected — Not a cleanliness issue');
        return;
      }

      if (mlRes.data?.matched_category_id && categories.some(c => c.id === mlRes.data.matched_category_id)) {
        setSelectedCategoryId(mlRes.data.matched_category_id);
        setIsCategoryManuallyOverridden(false);
        const catObj = categories.find(c => c.id === mlRes.data.matched_category_id);
        setAiIdentifiedCategory({
          id: mlRes.data.matched_category_id,
          name: catObj?.category_name || mlRes.data.predicted_category_name || 'Civic Issue',
          confidence: Math.round(
            (mlRes.data as any).confidence_score || (mlRes.data.confidence ? mlRes.data.confidence * 100 : 94)
          )
        });
        setImageValidationStatus(
          `AI Auto-Selected: ${catObj?.category_name || mlRes.data.predicted_category_name}${
            mlRes.data.matched_learned_sample ? ' (Learned Model)' : ''
          }`
        );
      } else {
        setImageValidationStatus('Photo verified (Cleanliness visual clear)');
      }
    } catch {
      // Offline fallback: visual pixel features from the captured photo
      const localCheck = checkLocalCleanlinessRelevance(visualFeatures);
      if (!localCheck.isRelevant) {
        setPhotoRejectedAlert(
          localCheck.reason ||
          'This photo does not appear to show a cleanliness issue and cannot be submitted.'
        );
        setImageUrl('');
        setAiIdentifiedCategory(null);
        setImageValidationStatus('Photo rejected — Location is clean / Not a civic issue');
        return;
      }

      const autoCat = detectCategoryFromVisualFeatures(visualFeatures);
      if (autoCat && categories.some(c => c.id === autoCat)) {
        setSelectedCategoryId(autoCat);
        setIsCategoryManuallyOverridden(false);
        const catObj = categories.find(c => c.id === autoCat);
        setAiIdentifiedCategory({
          id: autoCat,
          name: catObj?.category_name || 'Civic Issue',
          confidence: 88
        });
        setImageValidationStatus('Photo verified locally (Offline mode ready)');
      } else {
        setImageValidationStatus('Photo verified (Cleanliness visual clear)');
      }
    }
  };

  // Utility to compress and scale large camera captures client-side before upload
  const compressAndResizeImage = (file: File, maxDim = 1280, quality = 0.82): Promise<{ dataUrl: string; size: number }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => {
        const img = new Image();
        img.onload = () => {
          let width = img.width;
          let height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ dataUrl: e.target?.result as string, size: file.size });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const approximateSize = Math.round(dataUrl.length * 0.75);
          resolve({ dataUrl, size: approximateSize });
        };
        img.onerror = () => reject(new Error('Failed to load image for compression'));
        img.src = e.target?.result as string;
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  };

  // Convert uploaded image file to Base64 and run validation with client-side compression
  const handleImageFileSelected = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setFormError('Invalid file format. Please upload an image file (JPEG, PNG, WebP).');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      setFormError('Image file is too large (max 20MB).');
      return;
    }

    setFormError(null);
    setPhotoRejectedAlert(null);
    setImageFileName(file.name);
    setImageValidationStatus('Optimizing photo for fast AI analysis...');

    try {
      const { dataUrl, size } = await compressAndResizeImage(file, 1280, 0.82);
      setImageUrl(dataUrl);
      setImageValidationStatus(`Analyzing photo (${(size / 1024).toFixed(0)} KB)...`);
      await analyzeAndValidatePhoto(dataUrl, file.name, size, 'upload');
    } catch {
      const reader = new FileReader();
      reader.onload = async e => {
        const b64 = e.target?.result as string;
        setImageUrl(b64);
        await analyzeAndValidatePhoto(b64, file.name, file.size, 'upload');
      };
      reader.readAsDataURL(file);
    }
  };

  // Short-Range Duplicate Detection Check
  useEffect(() => {
    if (!mapCenter || dismissedDuplicates) return;

    const timer = setTimeout(async () => {
      try {
        setIsCheckingDuplicates(true);
        const res = await api.checkDuplicates(mapCenter[0], mapCenter[1], selectedCategoryId || undefined);
        if (res.data?.duplicates && res.data.duplicates.length > 0) {
          setDuplicateMatches(res.data.duplicates);
        } else {
          setDuplicateMatches([]);
        }
      } catch {
        setDuplicateMatches([]);
      } finally {
        setIsCheckingDuplicates(false);
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [mapCenter, selectedCategoryId, dismissedDuplicates]);

  // Handle Raising count on existing duplicate complaint within 200m
  const handleUpvoteDuplicate = async (complaintId: string) => {
    try {
      const res: any = await api.raiseComplaintCount(complaintId);
      setUpvotedComplaintIds(prev => [...prev, complaintId]);
      const returnedCount = res.followers_count ?? res.upvotes_count ?? res.data?.followers_count;
      setDuplicateMatches(prev =>
        prev.map(d => {
          if (d.id === complaintId || d.complaint_number === complaintId) {
            const nextCount = returnedCount !== undefined ? returnedCount : ((d.followers_count || d.upvotes_count || 1) + 1);
            return { ...d, followers_count: nextCount, upvotes_count: nextCount };
          }
          return d;
        })
      );
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 }
      });
    } catch {
      setUpvotedComplaintIds(prev => [...prev, complaintId]);
      setDuplicateMatches(prev =>
        prev.map(d =>
          d.id === complaintId || d.complaint_number === complaintId
            ? { ...d, followers_count: (d.followers_count || d.upvotes_count || 1) + 1, upvotes_count: (d.followers_count || d.upvotes_count || 1) + 1 }
            : d
        )
      );
    }
  };

  // Warm up ML container immediately when citizen opens Report Issue page
  useEffect(() => {
    api.warmupAiService();
  }, []);

  // Live Camera WebRTC Stream Handling
  const startLiveCamera = async () => {
    api.warmupAiService(true);
    setCameraError(null);
    setIsLiveCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: cameraFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
    } catch (err: any) {
      setCameraError('Unable to access camera directly. Please use the "Click Photo" button to open your device camera.');
    }
  };

  const stopLiveCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setIsLiveCameraOpen(false);
  };

  const capturePhotoFromLiveStream = () => {
    if (videoRef.current) {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        const capturedName = `camera_capture_${Date.now()}.jpg`;
        setImageUrl(dataUrl);
        setImageFileName(capturedName);
        setImageValidationStatus('Verifying live photo cleanliness relevance...');
        analyzeAndValidatePhoto(dataUrl, capturedName, Math.round(dataUrl.length * 0.75), 'live_camera');
      }
    }
    stopLiveCamera();
  };

  const toggleCameraFacingMode = async () => {
    stopLiveCamera();
    const nextMode = cameraFacingMode === 'environment' ? 'user' : 'environment';
    setCameraFacingMode(nextMode);
    setTimeout(() => {
      startLiveCamera();
    }, 200);
  };

  // Real Web Speech API Recognition
  const toggleRealSpeechRecognition = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSpeechError('Speech-to-text is not supported on this browser. Please use Google Chrome or Microsoft Edge.');
      return;
    }

    if (isListeningSpeech && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListeningSpeech(false);
      return;
    }

    setSpeechError(null);
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = speechLang;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListeningSpeech(true);
      };

      recognition.onresult = (event: any) => {
        let fullTranscript = '';
        for (let i = 0; i < event.results.length; i++) {
          fullTranscript += event.results[i][0].transcript + ' ';
        }
        if (fullTranscript.trim()) {
          handleDescriptionChange(fullTranscript.trim());
        }
      };

      recognition.onerror = (event: any) => {
        console.warn('Speech recognition error:', event.error);
        if (event.error === 'not-allowed') {
          setSpeechError('Microphone permission blocked. Please allow mic permissions in your browser.');
        } else if (event.error !== 'no-speech') {
          setSpeechError(`Speech error: ${event.error}`);
        }
        setIsListeningSpeech(false);
      };

      recognition.onend = () => {
        setIsListeningSpeech(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err: any) {
      setSpeechError('Could not start microphone. Please check permissions.');
      setIsListeningSpeech(false);
    }
  };

  // Preset quick tester
  const handleSelectPreset = (preset: { name: string; url: string; file: string; desc: string; catId: string }) => {
    setImageUrl(preset.url);
    setImageFileName(preset.file);
    setDescription(preset.desc);
    setSelectedCategoryId(preset.catId);
    setImageValidationStatus(`Photo verified: ${preset.name}`);
    setFormError(null);
  };

  // Submit Complaint to PostgreSQL Database
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    // 1. Image Validation
    if (!imageUrl || imageUrl.trim().length === 0) {
      setFormError('Please capture or select a photo of the cleanliness issue before submitting.');
      return;
    }

    // 2. Description Validation
    if (!description.trim() || description.trim().length < 8) {
      setFormError('Please provide at least 8 characters describing the issue location and cleanliness problem.');
      return;
    }

    // Strict Abuse & Profanity Check Gate
    const abuse = checkTextForAbuse(description);
    if (!abuse.isSafe) {
      setAbuseAlert(abuse);
      setFormError(abuse.reason || 'Please remove abusive language before submitting your report.');
      return;
    }

    if (photoRejectedAlert || !imageUrl) {
      setFormError(
        photoRejectedAlert ||
          'Please capture or upload a valid cleanliness issue photo before submitting.'
      );
      return;
    }

    setLoading(true);

    const catId = selectedCategoryId || (categories[0]?.id || 'cat-01');
    const catName = categories.find(c => c.id === catId)?.category_name || 'Civic Issue';
    const payload: any = {
      category_id: catId,
      ward_number: selectedWardNumber,
      latitude: mapCenter[0],
      longitude: mapCenter[1],
      address: address || 'Navsari Municipal Area',
      landmark: landmark || undefined,
      description: description,
      original_language: lang,
      image_url: imageUrl,
      visual_features: imageVisualFeatures || undefined,
      is_urgent: isUrgent,
      priority: isUrgent ? 'urgent' : 'medium',
      confidence_score: aiIdentifiedCategory ? Number((aiIdentifiedCategory.confidence / 100).toFixed(2)) : 0.94,
      ai_model_name: 'NavsariWasteClassifier-ResNet50-Online',
      ai_model_version: 'v2.0.0'
    };

    const queueComplaintOffline = async () => {
      await enqueueOfflineSubmission(
        'complaint',
        `${catName} — Ward ${selectedWardNumber}`,
        payload
      );
      setSavedOfflineInfo({
        label: catName,
        ward: selectedWardNumber,
        address: payload.address
      });
    };

    try {
      // Offline check before hitting API
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueComplaintOffline();
        return;
      }

      // 3. AI Content Moderation & Abuse Check
      const modRes = await api.validateContent(description, 500000, 'image/jpeg');
      if (modRes.data?.moderation && !modRes.data.moderation.is_safe) {
        setFormError(
          modRes.data.moderation.reason ||
          'Prohibited or abusive language detected in description. Please describe the civic issue constructively.'
        );
        setLoading(false);
        return;
      }

      // 4. Submit to PostgreSQL database via backend API (also auto-trains AI model on this photo)
      const res: any = await api.createComplaint(payload);

      // Trigger Confetti Celebration!
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.6 }
      });

      setAiTrainedInfo({
        trained: Boolean(res.data?.ai_model_trained),
        totalSamples: Number(res.data?.ai_total_samples || 0)
      });
      setSubmittedComplaint(res.data.complaint);
      onComplaintSubmitted(res.data.complaint);
    } catch (err: any) {
      if (isNetworkError(err)) {
        await queueComplaintOffline();
      } else {
        setFormError(err.message || 'Failed to submit complaint. Please check your connection and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  // ========================================================
  // OFFLINE QUEUED CONFIRMATION SCREEN
  // ========================================================
  if (savedOfflineInfo) {
    return (
      <div className="max-w-2xl mx-auto py-6 px-4 animate-scaleUp">
        <div className="bg-white rounded-3xl shadow-xl border border-amber-300 p-6 sm:p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-amber-50 border-4 border-white shadow-lg mx-auto flex items-center justify-center text-amber-600">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <div>
            <span className="text-[11px] font-extrabold uppercase px-3 py-1 rounded-full bg-amber-100 text-amber-900">
              Saved Locally · Offline Queue Active
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-[#0f2925] mt-2">
              Report Saved Offline
            </h2>
            <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
              Internet is currently unavailable. Your report for <strong>{savedOfflineInfo.label}</strong> (Ward {savedOfflineInfo.ward}) has been safely stored on your device and will <strong>automatically submit to the municipal server</strong> as soon as internet reconnects.
            </p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[#f8faf9] border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#095c54]" />
            <span>{savedOfflineInfo.address}</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <button
              onClick={() => {
                setSavedOfflineInfo(null);
                setDescription('');
                setLandmark('');
                onBack();
              }}
              className="btn-primary-custom py-3 px-6 text-xs sm:text-sm font-extrabold shadow-lg"
            >
              Back to Dashboard
            </button>
            <button
              onClick={() => {
                setSavedOfflineInfo(null);
                setDescription('');
                setLandmark('');
              }}
              className="btn-outline-custom py-3 px-6 text-xs sm:text-sm font-extrabold"
            >
              Report Another Issue
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ========================================================
  // SUCCESS SCREEN
  // ========================================================
  if (submittedComplaint) {
    return (
      <div className="max-w-2xl mx-auto py-6 px-4 animate-scaleUp">
        <div className="bg-white rounded-3xl shadow-xl border border-[#b8e0d7] p-6 sm:p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-[#ecfdf5] border-4 border-white shadow-lg mx-auto flex items-center justify-center text-[#10b981]">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <div>
            <span className="text-[11px] font-extrabold uppercase px-3 py-1 rounded-full bg-[#e6f4f1] text-[#095c54]">
              Saved to Municipal PostgreSQL Database
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-[#095c54] mt-2">
              Complaint Registered Successfully
            </h2>
            <p className="text-xs text-[#64748b] mt-1">
              Your report has been permanently recorded in the municipal database and dispatched to the ward sanitation team.
            </p>
          </div>

          {/* Ticket ID Box */}
          <div className="p-4 rounded-2xl bg-[#f8faf9] border border-[#e2e8f0] inline-block w-full max-w-sm">
            <span className="text-[10px] font-bold text-[#64748b] uppercase block">
              Official Tracking ID
            </span>
            <span className="text-lg font-black text-[#095c54] tracking-wider select-all">
              {submittedComplaint.complaint_number}
            </span>
            <div className="mt-2 pt-2 border-t border-[#e2e8f0] text-xs font-semibold text-[#0f2925] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#095c54] shrink-0" />
              <span className="truncate">{submittedComplaint.location?.address}</span>
            </div>
          </div>

          {aiTrainedInfo?.trained && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-extrabold text-emerald-800">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                AI Vision Model automatically trained with your new photo ({aiTrainedInfo.totalSamples} learned sample{aiTrainedInfo.totalSamples === 1 ? '' : 's'})
              </span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <button
              onClick={onNavigateToComplaints}
              className="btn-primary-custom py-3 px-6 text-xs sm:text-sm font-extrabold shadow-lg"
            >
              Track in My Complaints →
            </button>
            <button
              onClick={() => {
                setSubmittedComplaint(null);
                setDescription('');
                setLandmark('');
                setDismissedDuplicates(false);
                setDuplicateMatches([]);
              }}
              className="btn-outline-custom py-3 px-6 text-xs sm:text-sm font-extrabold"
            >
              Report Another Issue
            </button>
          </div>
        </div>
      </div>
    );
  }

  const selectedCategoryObj = categories.find(c => c.id === selectedCategoryId);

  // ========================================================
  // COMPLAINT FORM
  // Sequence:
  // 1. Photo Capture & Validation at TOP
  // 2. Issue Description, Live Auto-Category & Audio Note
  // 3. Duplicate Detection Alert (if similar complaint within short range)
  // 4. Interactive Uber/Rapido Map at BOTTOM
  // 5. Submit Button
  // ========================================================
  return (
    <div className="max-w-2xl mx-auto space-y-5 pb-8 animate-fadeIn">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-extrabold text-[#095c54] bg-white px-3 py-2 rounded-xl border border-[#e2e8f0] shadow-sm hover:bg-[#f0f6f4] transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Dashboard</span>
        </button>

        <div className="text-right">
          <span className="pill-badge py-1 px-3 text-[11px]">
            <span className="badge-dot" />
            NMC Live Database Portal
          </span>
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-[#e2e8f0] p-5 sm:p-7 space-y-6">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#095c54]">
            Report a Cleanliness Issue
          </h2>
        </div>

        {/* Irrelevant Photo Rejection Alert Banner */}
        {photoRejectedAlert && (
          <div className="p-4 rounded-2xl bg-red-50 border-2 border-red-300 text-xs font-bold text-red-900 flex items-start justify-between gap-3 shadow-sm animate-fadeIn">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0 text-red-600" />
              <div className="space-y-1">
                <p className="text-sm font-black text-red-800">Photo Cannot Be Submitted — Not Relevant to Cleanliness Issue</p>
                <p className="font-semibold text-red-700 leading-relaxed">{photoRejectedAlert}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPhotoRejectedAlert(null)}
              className="p-1 rounded-lg hover:bg-red-100 text-red-500 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Global Error Banner */}
        {formError && (
          <div className="p-3.5 rounded-2xl bg-[#fee2e2] border border-[#fca5a5] text-xs font-bold text-[#b91c1c] flex items-start gap-2 animate-fadeIn">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[#dc2626]" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">

          {/* ======================================================== */}
          {/* SECTION 1 (TOP): PHOTO EVIDENCE & VALIDATION             */}
          {/* ======================================================== */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-[#095c54] flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-[#095c54]" />
                Photo Evidence
              </label>
              <span
                className={`text-[11px] font-bold flex items-center gap-1 ${
                  photoRejectedAlert ? 'text-red-600' : 'text-[#10b981]'
                }`}
              >
                {photoRejectedAlert ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {imageValidationStatus}
              </span>
            </div>

            {/* Photo Preview Container */}
            <div
              className={`relative rounded-2xl overflow-hidden border-2 border-dashed aspect-video flex items-center justify-center ${
                photoRejectedAlert
                  ? 'border-red-300 bg-red-50/60'
                  : 'border-[#b8e0d7] bg-[#f8faf9]'
              }`}
            >
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt="Issue preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center px-6 text-xs font-bold text-slate-500">
                  Capture or upload a clear photo of the cleanliness issue
                </div>
              )}

              {/* Floating Camera Actions on Image (Responsive for small phones) */}
              <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] flex flex-wrap items-center justify-center gap-2 p-2.5 sm:p-4">
                {/* 1. Direct Native Camera Button */}
                <button
                  type="button"
                  onClick={() => {
                    api.warmupAiService(true);
                    nativeCameraInputRef.current?.click();
                  }}
                  className="btn-primary-custom py-2 px-3 sm:px-3.5 text-xs font-black shadow-lg flex items-center gap-1.5 touch-press"
                >
                  <Camera className="w-4 h-4" />
                  <span>Click Photo</span>
                </button>

                {/* 2. Live WebRTC Viewfinder Button */}
                <button
                  type="button"
                  onClick={startLiveCamera}
                  className="bg-white/95 backdrop-blur-sm text-[#095c54] hover:bg-white py-2 px-3 sm:px-3.5 rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 transition touch-press"
                >
                  <Sparkles className="w-4 h-4 text-[#095c54]" />
                  <span>Live Camera</span>
                </button>

                {/* 3. Upload from Gallery Button */}
                <button
                  type="button"
                  onClick={() => {
                    api.warmupAiService(true);
                    galleryInputRef.current?.click();
                  }}
                  className="bg-white/90 backdrop-blur-sm text-[#0f2925] hover:bg-white py-2 px-3 sm:px-3.5 rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 transition touch-press"
                >
                  <Upload className="w-4 h-4 text-[#64748b]" />
                  <span>Gallery</span>
                </button>
              </div>

              {/* Hidden Native File Inputs */}
              <input
                ref={nativeCameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) handleImageFileSelected(file);
                }}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) handleImageFileSelected(file);
                }}
              />
            </div>

            {/* Quick Sample Presets */}
            <div className="flex items-center gap-2 text-[11px] overflow-x-auto pb-1 no-scrollbar">
              <span className="text-[10px] font-bold text-[#64748b] whitespace-nowrap">
                Sample photos:
              </span>
              {[
                {
                  name: 'Overflowing Bin',
                  url: 'https://images.unsplash.com/photo-1605600659908-0ef719419d41?auto=format&fit=crop&w=800&q=80',
                  file: 'dustbin_overflow.jpg',
                  desc: 'Public community dustbin is completely filled and overflowing onto the pedestrian path.',
                  catId: 'cat-03'
                },
                {
                  name: 'Choked Gutter',
                  url: 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?auto=format&fit=crop&w=800&q=80',
                  file: 'gutter_drainage.jpg',
                  desc: 'Severely choked drainage gutter causing dirty stagnant wastewater to spill over street.',
                  catId: 'cat-05'
                },
                {
                  name: 'Roadside Dump',
                  url: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=800&q=80',
                  file: 'road_dump.jpg',
                  desc: 'Heavy roadside dumping of uncollected plastic debris and domestic waste.',
                  catId: 'cat-04'
                }
              ].map((s, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSelectPreset(s)}
                  className={`px-2.5 py-1 rounded-xl font-bold whitespace-nowrap transition border ${
                    imageUrl === s.url
                      ? 'bg-[#095c54] text-white border-[#095c54]'
                      : 'bg-white text-[#64748b] border-[#e2e8f0] hover:bg-[#f0f6f4]'
                  }`}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>

          {/* ======================================================== */}
          {/* SECTION 2 (MIDDLE): DESCRIPTION & AI CATEGORY DETECTION  */}
          {/* ======================================================== */}
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <label className="text-xs font-extrabold text-[#095c54]">
                  Issue Description
                </label>

                {/* Real Speech-to-Text Controls */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <select
                    value={speechLang}
                    onChange={e => setSpeechLang(e.target.value as any)}
                    className="text-[11px] font-bold text-[#095c54] bg-[#f0f6f4] px-2 py-1 rounded-xl border border-[#b8e0d7] outline-none cursor-pointer"
                    title="Select spoken language"
                  >
                    <option value="gu-IN">🇬🇯 ગુજરાતી</option>
                    <option value="hi-IN">🇮🇳 हिन्दी</option>
                    <option value="en-IN">🇬🇧 English</option>
                  </select>

                  <button
                    type="button"
                    onClick={toggleRealSpeechRecognition}
                    className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                      isListeningSpeech
                        ? 'bg-[#dc2626] text-white animate-pulse shadow-md shadow-red-500/20'
                        : 'bg-[#f0f6f4] text-[#095c54] hover:bg-[#e6f4f1] border border-[#b8e0d7]'
                    }`}
                  >
                    {isListeningSpeech ? (
                      <>
                        <MicOff className="w-3.5 h-3.5 animate-spin" />
                        <span>Listening... Speak Now</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-[#10b981]" />
                        <span>Voice to Text</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Active Listening Sound Wave Animation */}
              {isListeningSpeech && (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-[#fee2e2]/60 border border-[#fca5a5] text-xs font-bold text-[#dc2626] animate-pulse">
                  <span className="w-2 h-2 rounded-full bg-[#dc2626] animate-ping" />
                  <span>Microphone active: Speak clearly into your microphone in {speechLang === 'gu-IN' ? 'Gujarati' : speechLang === 'hi-IN' ? 'Hindi' : 'English'}...</span>
                </div>
              )}

              {/* Speech Error Banner */}
              {speechError && (
                <div className="text-[11px] font-semibold text-[#dc2626] bg-[#fee2e2] px-2.5 py-1.5 rounded-xl border border-[#fca5a5]">
                  {speechError}
                </div>
              )}

              <textarea
                rows={3}
                value={description}
                onChange={e => handleDescriptionChange(e.target.value)}
                placeholder="Describe what is causing the cleanliness problem (e.g. choked gutter, overflowing bin, open dump)..."
                className={`w-full px-3.5 py-2.5 rounded-2xl border text-xs font-semibold text-[#0f2925] outline-none transition ${
                  !abuseAlert.isSafe
                    ? 'border-[#dc2626] bg-[#fee2e2]/20 focus:ring-2 focus:ring-[#dc2626]/20'
                    : 'border-[#e2e8f0] focus:border-[#095c54] focus:ring-2 focus:ring-[#095c54]/10'
                }`}
                required
              />

              {/* Dynamic Helper Note with Strict Abuse Gate */}
              <div className="flex items-center justify-between text-[11px] text-[#64748b] flex-wrap gap-1.5">
                <span>Min 8 characters</span>
                {!abuseAlert.isSafe ? (
                  <span className="text-[#dc2626] font-bold flex items-center gap-1 bg-[#fee2e2] px-2.5 py-1 rounded-xl border border-[#fca5a5]">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    Inappropriate language ("{abuseAlert.detectedWord}") detected
                  </span>
                ) : description.trim().length >= 8 ? (
                  <span className="text-[#10b981] font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Respectful civic description
                  </span>
                ) : (
                  <span className="text-[#d97706] font-medium">
                    {8 - description.trim().length} more characters needed
                  </span>
                )}
              </div>
            </div>

            {/* Category Dropdown with AI Auto-Prediction from Photo & Manual Override */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label htmlFor="complaint-category-dropdown" className="block text-xs font-extrabold text-[#095c54]">
                  Complaint Category / ફરિયાદનો પ્રકાર
                </label>
                {aiIdentifiedCategory && (
                  <span
                    className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full flex items-center gap-1 border shadow-xs transition-colors ${
                      isCategoryManuallyOverridden
                        ? 'text-[#b45309] bg-[#fef3c7] border-[#fde68a]'
                        : 'text-[#095c54] bg-[#e6f4f1] border-[#b8e0d7]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    {isCategoryManuallyOverridden
                      ? 'Manually Adjusted'
                      : `AI Photo-Predicted (${aiIdentifiedCategory.confidence}%)`}
                  </span>
                )}
              </div>

              {/* Accessible, responsive native dropdown */}
              <div className="relative">
                <select
                  id="complaint-category-dropdown"
                  value={selectedCategoryId}
                  onChange={e => {
                    const newCatId = e.target.value;
                    if (aiIdentifiedCategory && aiIdentifiedCategory.id !== newCatId) {
                      setPendingCategoryChange(newCatId);
                    } else {
                      setSelectedCategoryId(newCatId);
                      setIsCategoryManuallyOverridden(true);
                    }
                  }}
                  className={`w-full bg-[#f8faf9] text-[#0f2925] border-2 rounded-2xl px-4 py-3.5 text-sm font-bold appearance-none transition-all outline-none pr-11 shadow-xs cursor-pointer ${
                    aiIdentifiedCategory && !isCategoryManuallyOverridden
                      ? 'border-[#095c54] bg-[#f0faf7] ring-2 ring-[#095c54]/15'
                      : 'border-[#e2e8f0] focus:border-[#095c54] focus:bg-white'
                  }`}
                >
                  <option value="" disabled>
                    -- Select Category or Upload Photo to Auto-Detect --
                  </option>
                  {categories.map(c => (
                    <option key={c.id} value={c.id} className="text-[#0f2925] py-2 font-semibold">
                      {c.category_name} ({c.category_name_gu})
                    </option>
                  ))}
                </select>
                <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-[#095c54] flex items-center">
                  <ChevronDown className="w-5 h-5" />
                </div>
              </div>

              {/* Selected Category Visual Preview Card */}
              {selectedCategoryObj ? (
                <div className="p-3 sm:p-3.5 rounded-2xl bg-[#f0faf7] border border-[#b8e0d7] flex items-center gap-3 transition-all">
                  <CategoryVisualSymbol
                    categoryId={selectedCategoryObj.id}
                    categoryName={selectedCategoryObj.category_name}
                    isSelected={true}
                    size="sm"
                    showCheckBadge={false}
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-[#0f2925] truncate">
                        {selectedCategoryObj.category_name}
                      </span>
                      <span className="text-[10px] font-bold text-[#095c54] bg-white px-2 py-0.5 rounded-md border border-[#b8e0d7]">
                        {selectedCategoryObj.category_name_gu}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748b] truncate mt-0.5">
                      {selectedCategoryObj.description}
                    </p>
                  </div>
                  {isCategoryManuallyOverridden ? (
                    <span className="text-[10px] font-bold text-[#b45309] bg-[#fef3c7] px-2 py-1 rounded-full shrink-0 border border-[#fde68a]">
                      Citizen Selected
                    </span>
                  ) : aiIdentifiedCategory ? (
                    <span className="text-[10px] font-bold text-[#095c54] bg-white px-2 py-1 rounded-full shrink-0 border border-[#b8e0d7] flex items-center gap-1">
                      <Check className="w-3 h-3 text-[#095c54]" /> Auto Selected
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="text-[11px] text-[#64748b] italic">
                  Upload or capture a photo above to auto-detect the category, or select from the dropdown.
                </p>
              )}
            </div>

            {/* Urgency Checkbox */}
            <div className="flex items-center justify-between p-3 rounded-2xl bg-[#f8faf9] border border-[#e2e8f0]">
              <div>
                <span className="text-xs font-extrabold text-[#0f2925] block">
                  Mark as High Urgency
                </span>
                <span className="text-[10px] text-[#64748b]">
                  Severe public health hazard or completely blocked thoroughfare
                </span>
              </div>
              <input
                type="checkbox"
                checked={isUrgent}
                onChange={e => setIsUrgent(e.target.checked)}
                className="w-4 h-4 rounded text-[#dc2626] focus:ring-0 cursor-pointer"
              />
            </div>
          </div>

          {/* ======================================================== */}
          {/* SECTION 3: SHORT-RANGE DUPLICATE DETECTION (200M RADIUS)  */}
          {/* ======================================================== */}
          {duplicateMatches.length > 0 && !dismissedDuplicates && (
            <div className="p-4 sm:p-5 rounded-3xl bg-amber-50/90 border border-amber-300 space-y-3.5 animate-fadeIn shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-2xl bg-amber-100 text-amber-700 shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-amber-950 flex items-center gap-2">
                      <span>{duplicateMatches.length} Civic Issue{duplicateMatches.length > 1 ? 's' : ''} Found Nearby</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 text-[10px] font-black uppercase">
                        Within 200m Radius
                      </span>
                    </h4>
                    <p className="text-[11px] sm:text-xs text-amber-800 mt-0.5 font-medium leading-relaxed">
                      Citizens have already reported civic issues around this spot. If your problem is the same, simply <strong>Increase Count (+1)</strong> to escalate priority instead of submitting a duplicate!
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissedDuplicates(true)}
                  className="text-amber-600 hover:text-amber-900 p-1.5 rounded-xl hover:bg-amber-100 transition shrink-0"
                  title="Dismiss and submit new complaint"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Duplicate Cards List */}
              <div className="space-y-2.5">
                {duplicateMatches.map(dup => {
                  const isUpvoted = upvotedComplaintIds.includes(dup.id);
                  return (
                    <div
                      key={dup.id}
                      className="p-3.5 rounded-2xl bg-white border border-amber-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {dup.image_url ? (
                          <img
                            src={dup.image_url}
                            alt={dup.complaint_number}
                            className="w-14 h-14 rounded-xl object-cover shrink-0 border border-slate-200 bg-slate-100"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0 text-[#095c54]">
                            <MapPin className="w-6 h-6" />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-black text-[#095c54] bg-[#e6f4f1] border border-[#a7f3d0] px-2 py-0.5 rounded-md">
                              {dup.complaint_number}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200">
                              {dup.distance_meters}m away
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 capitalize">
                              ● {dup.status}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-[#0f2925] truncate">
                            {dup.description || dup.category_name}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium flex-wrap">
                            <span>Category: <strong className="text-slate-700">{dup.category_name}</strong></span>
                            {dup.landmark && (
                              <>
                                <span>·</span>
                                <span className="truncate">{dup.landmark}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Raise Count Button & Metric */}
                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <div className="px-2.5 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-center">
                          <span className="text-[10px] font-black uppercase text-teal-700 block">Raise Count</span>
                          <span className="text-xs font-black text-[#095c54] flex items-center justify-center gap-1">
                            <Users className="w-3 h-3" />
                            <span>{dup.followers_count ?? dup.upvotes_count ?? 1}</span>
                          </span>
                        </div>

                        {isUpvoted ? (
                          <div className="py-2 px-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-black flex items-center gap-1.5 shadow-2xs">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>Count Raised (+1)</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUpvoteDuplicate(dup.id)}
                            className="px-3.5 py-2 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white text-xs font-black flex items-center gap-1.5 shadow-xs transition"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>Increase Count (+1)</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Footer Info & Dismiss */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-amber-200/80 text-xs text-amber-900">
                <span className="text-[11px] font-semibold text-amber-800">
                  💡 When this issue is resolved by NMC, all citizens who raised count will be notified automatically.
                </span>
                <button
                  type="button"
                  onClick={() => setDismissedDuplicates(true)}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100 text-slate-700 font-bold text-xs border border-amber-300 transition self-start sm:self-auto shrink-0"
                >
                  My Issue Is Different (Proceed)
                </button>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* SECTION 4 (BOTTOM): MUNICIPAL WARD & INTERACTIVE MAP     */}
          {/* ======================================================== */}
          <div className="space-y-3">
            {/* Target Municipal Ward Selector */}
            <div className="p-3.5 rounded-2xl bg-white border border-[#b8e0d7] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase text-[#095c54] tracking-wider">
                    Target Municipal Ward *
                  </span>
                  {isManualWardSelected ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[#047857] text-[10px] font-black border border-emerald-300">
                      ✓ Manually Selected
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold border border-slate-200">
                      Auto-detected from GPS pin
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#64748b] font-medium mt-0.5">
                  {isManualWardSelected
                    ? 'Ward selected from dropdown (map centered inside this ward).'
                    : 'Auto-selected from your Navsari map pin. Tap or drag anywhere on the map to change.'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={selectedWardNumber}
                  onChange={e => handleWardChange(Number(e.target.value))}
                  className="text-xs font-bold text-[#0f2925] bg-[#f8faf9] border border-[#cbd5e1] rounded-xl px-3 py-2 outline-none focus:border-[#095c54] cursor-pointer"
                >
                  {NAVSARI_WARDS_LIST.map(w => (
                    <option key={w.number} value={w.number}>
                      {w.name}
                    </option>
                  ))}
                </select>
                {isManualWardSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsManualWardSelected(false);
                      const detected = detectWardFromCoordinates(mapCenter[0], mapCenter[1]);
                      setSelectedWardNumber(detected);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#e6f4f1] text-[#095c54] text-[11px] font-extrabold border border-[#b8e0d7] hover:bg-[#d0ece6] transition"
                    title="Reset to automatically detect ward from map pin"
                  >
                    Auto-detect
                  </button>
                )}
              </div>
            </div>

            {/* Outside Navsari GPS Notice */}
            {isOutsideNavsariGps && (
              <div className="p-3 rounded-2xl bg-teal-50 border border-teal-200 text-xs font-bold text-[#095c54] flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-[#095c54]" />
                  <span>
                    Your live GPS is outside Navsari limits. The map is anchored to Navsari — tap or drag anywhere on the map to pin the Navsari issue location (Ward updates automatically).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    hasUserPickedLocationRef.current = false;
                    mapCenterRef.current = MAP_CONFIG.center;
                    setMapCenter(MAP_CONFIG.center);
                    setProgrammaticMoveTick(t => t + 1);
                    const detected = detectWardFromCoordinates(MAP_CONFIG.center[0], MAP_CONFIG.center[1]);
                    setSelectedWardNumber(detected);
                    setIsManualWardSelected(false);
                    reverseGeocode(MAP_CONFIG.center[0], MAP_CONFIG.center[1], detected);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-white border border-teal-300 text-[11px] font-black text-[#095c54] hover:bg-teal-100 shrink-0"
                >
                  Center Navsari
                </button>
              </div>
            )}

            {/* GPS Notification if Location is Disabled */}
            {gpsError && (
              <div className="p-3 rounded-2xl bg-[#fef3c7] border border-[#fde68a] text-xs font-bold text-[#92400e] flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#d97706]" />
                  <span>{gpsError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => fetchCurrentLocation(true)}
                  className="px-2.5 py-1 rounded-xl bg-white border border-[#d97706] text-[11px] font-black text-[#92400e] hover:bg-[#fffbeb] shrink-0"
                >
                  Retry GPS
                </button>
              </div>
            )}

            {/* Interactive Navsari Map with Center Target Pin, Zoom In/Out & Ward Polygons */}
            <div className="relative rounded-2xl overflow-hidden border border-[#b8e0d7] shadow-md h-72 sm:h-80 min-h-[280px] bg-slate-100">
              <MapContainer
                center={mapCenter}
                zoom={13}
                minZoom={10}
                maxZoom={19}
                maxBounds={[
                  [20.82, 72.80],
                  [21.05, 73.06]
                ]}
                scrollWheelZoom={true}
                style={{ height: '100%', minHeight: '280px', width: '100%', zIndex: 10 }}
              >
                <MapCenterController center={mapCenter} moveTick={programmaticMoveTick} />
                <MapMoveListener onLocationChanged={handleMapLocationChanged} />
                <MapZoomControls
                  onResetCityView={() => {
                    hasUserPickedLocationRef.current = true;
                  }}
                />

                {/* Clean CartoDB / OSM Tiles */}
                <TileLayer
                  url={MAP_CONFIG.tileProvider.url}
                  attribution={MAP_CONFIG.tileProvider.attribution}
                  subdomains={MAP_CONFIG.tileProvider.subdomains}
                  maxZoom={19}
                />

                {/* Render Live Navsari Ward Polygons */}
                {wardsGeoJson && wardsGeoJson.features?.length > 0 && (
                  <GeoJSON
                    key={`report-wards-${selectedWardNumber}-${wardsGeoJson.features.length}`}
                    data={wardsGeoJson as any}
                    style={(feature: any) => {
                      const wn = Number(feature?.properties?.ward_number || 0);
                      const isSel = wn === selectedWardNumber;
                      return {
                        color: isSel ? '#095c54' : '#64748b',
                        weight: isSel ? 2.5 : 1,
                        dashArray: isSel ? undefined : '4 4',
                        fillColor: isSel ? '#10b981' : '#94a3b8',
                        fillOpacity: isSel ? 0.14 : 0.03
                      };
                    }}
                    onEachFeature={(feature: any, layer: any) => {
                      const wn = feature?.properties?.ward_number;
                      const wName = feature?.properties?.ward_name;
                      if (wn) {
                        layer.bindTooltip(`Ward ${wn}${wName ? ` · ${wName}` : ''}`, {
                          sticky: true,
                          direction: 'top'
                        });
                      }
                    }}
                  />
                )}
              </MapContainer>

              {/* Fixed Uber-Style Center Pin with Pulse */}
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-full z-[20] pointer-events-none flex flex-col items-center">
                <div className="relative">
                  <div className="w-9 h-9 rounded-full bg-[#095c54] text-white flex items-center justify-center shadow-2xl border-2 border-white font-black text-sm uber-pin-bounce">
                    <MapPin className="w-5 h-5 text-white fill-white/20" />
                  </div>
                  <div className="gps-pulse-ring"></div>
                </div>
                {/* Pin Tip */}
                <div className="w-2 h-2 bg-[#095c54] rotate-45 -mt-1 shadow-sm"></div>
              </div>

              {/* Floating "Locate Me" GPS Button */}
              <button
                type="button"
                onClick={() => fetchCurrentLocation(true)}
                disabled={isGpsLoading}
                className="absolute bottom-3 right-3 z-[20] bg-white/95 backdrop-blur-md p-2.5 rounded-2xl shadow-lg border border-[#b8e0d7] text-[#095c54] hover:bg-[#e6f4f1] transition disabled:opacity-50"
                title="Detect current GPS location"
              >
                {isGpsLoading ? (
                  <RefreshCw className="w-5 h-5 animate-spin text-[#095c54]" />
                ) : (
                  <Compass className="w-5 h-5 text-[#095c54]" />
                )}
              </button>

              {/* Floating Instructions */}
              <div className="absolute top-2.5 left-2.5 z-[20] bg-black/60 backdrop-blur-sm text-white px-3 py-1 rounded-xl text-[10px] font-semibold pointer-events-none">
                Pin set at map center · Zoom freely
              </div>
            </div>

            {/* Readable Full Address Card (Location / Society / Street / Area) */}
            <div className="p-3.5 rounded-2xl bg-[#f8faf9] border border-[#e2e8f0] space-y-2">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#095c54] shrink-0 mt-0.5" />
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold uppercase text-[#64748b] block">
                      Detected Street / Society / Area Address
                    </span>
                    {isGeocodingAddress && (
                      <span className="text-[10px] font-bold text-[#095c54] flex items-center gap-1">
                        <RefreshCw className="w-3 h-3 animate-spin" />
                        Resolving address...
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={address}
                    onChange={e => setAddress(e.target.value)}
                    placeholder="Enter street, society, or area name"
                    className="w-full text-xs font-bold text-[#0f2925] bg-transparent outline-none mt-0.5"
                  />
                </div>
              </div>

              {/* Optional Landmark */}
              <div className="pt-2 border-t border-[#e2e8f0]/80">
                <input
                  type="text"
                  value={landmark}
                  onChange={e => setLandmark(e.target.value)}
                  placeholder="Nearby Landmark (e.g. Opp. Station, Near Water Tank)"
                  className="w-full text-xs font-semibold text-[#0f2925] bg-transparent outline-none placeholder:text-[#94a3b8]"
                />
              </div>
            </div>
          </div>

          {/* ======================================================== */}
          {/* SECTION 5: SUBMIT ACTION BUTTON                         */}
          {/* ======================================================== */}
          <button
            type="submit"
            disabled={loading || !abuseAlert.isSafe || description.trim().length < 8}
            className={`w-full py-3.5 sm:py-4 text-sm font-black rounded-2xl shadow-xl transition-all touch-press flex items-center justify-center gap-2 ${
              !abuseAlert.isSafe
                ? 'bg-[#fee2e2] text-[#dc2626] border border-[#fca5a5] cursor-not-allowed opacity-90'
                : 'btn-primary-custom disabled:opacity-60 shadow-lg shadow-[#095c54]/30'
            }`}
          >
            {loading ? (
              <RefreshCw className="w-5 h-5 animate-spin" />
            ) : !abuseAlert.isSafe ? (
              <>
                <AlertCircle className="w-4 h-4" />
                <span>Inappropriate Words Detected — Please Edit to Submit</span>
              </>
            ) : (
              <>
                <span>Submit Report to Municipal Corporation</span>
                <ChevronRight className="w-4 h-4 ml-1 stroke-[2.5]" />
              </>
            )}
          </button>
        </form>
      </div>

      {/* ======================================================== */}
      {/* LIVE CAMERA VIEWFINDER MODAL                             */}
      {/* ======================================================== */}
      {isLiveCameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fadeIn">
          <div className="w-full max-w-md bg-black rounded-3xl overflow-hidden shadow-2xl border border-white/10 flex flex-col relative animate-scaleUp">
            {/* Modal Top Bar */}
            <div className="absolute top-0 left-0 right-0 p-4 z-10 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent">
              <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#ef4444] animate-pulse"></span>
                Live Camera
              </span>
              <button
                type="button"
                onClick={stopLiveCamera}
                className="p-1.5 rounded-full bg-white/20 text-white hover:bg-white/30 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Video Feed */}
            <div className="relative aspect-[3/4] bg-slate-900 flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />

              {cameraError && (
                <div className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center bg-black/90 text-white space-y-3">
                  <AlertTriangle className="w-8 h-8 text-[#f59e0b]" />
                  <p className="text-xs text-white/80">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      stopLiveCamera();
                      nativeCameraInputRef.current?.click();
                    }}
                    className="btn-primary-custom py-2 px-4 text-xs font-bold"
                  >
                    Open Device Camera
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Shutter Controls */}
            <div className="p-5 bg-black flex items-center justify-around">
              <button
                type="button"
                onClick={toggleCameraFacingMode}
                className="p-3 rounded-full bg-white/15 text-white hover:bg-white/25 transition"
                title="Flip Camera"
              >
                <SwitchCamera className="w-5 h-5" />
              </button>

              {/* Big Circular Shutter Button */}
              <button
                type="button"
                onClick={capturePhotoFromLiveStream}
                className="w-16 h-16 rounded-full border-4 border-white p-1 flex items-center justify-center group active:scale-90 transition transform"
              >
                <div className="w-full h-full rounded-full bg-white group-hover:bg-[#10b981] transition"></div>
              </button>

              <div className="w-11"></div>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up Alert: Manual Category Override Confirmation */}
      {pendingCategoryChange && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-200">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-black text-[#0f2925]">
                  Confirm Category Change
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  AI Computer Vision Recommendation Notice
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f0faf7] border border-[#b8e0d7] text-xs text-[#0f2925] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500">AI Predicted Category:</span>
                <span className="font-extrabold text-[#095c54] flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#095c54]" />
                  {aiIdentifiedCategory?.name} ({aiIdentifiedCategory?.confidence}%)
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200/60 pt-2">
                <span className="text-[11px] font-bold text-slate-500">You Selected:</span>
                <span className="font-extrabold text-[#b45309]">
                  {categories.find(c => c.id === pendingCategoryChange)?.category_name || pendingCategoryChange}
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-600 font-medium leading-relaxed">
              Our system predicted this problem as <strong>"{aiIdentifiedCategory?.name}"</strong> based on the photo evidence. Do you still want to change the category to <strong>"{categories.find(c => c.id === pendingCategoryChange)?.category_name}"</strong>?
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPendingCategoryChange(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
              >
                Keep AI Prediction
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryId(pendingCategoryChange);
                  setIsCategoryManuallyOverridden(true);
                  setPendingCategoryChange(null);
                }}
                className="px-4 py-2.5 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white text-xs font-black shadow-xs transition"
              >
                Yes, Change Category
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
