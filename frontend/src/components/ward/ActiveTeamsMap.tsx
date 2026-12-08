import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Polygon,
  Popup,
  Tooltip,
  useMap
} from 'react-leaflet';
import L from 'leaflet';
import { Navigation, BarChart3, Users, MapPin } from 'lucide-react';
import {
  WORLD_MASK_RING,
  getWardPolygonByNumber,
  getWardLandmarks,
  createGeographicLandmarkIcon,
  toSafeNavsariLatLng,
  isPointInsidePolygon
} from '../../config/wardLandmarks.js';

interface ActiveTeamsMapProps {
  teams: any[];
  wardNumber?: number;
  highlightedTeamId: string | null;
  highlightedCoords: [number, number] | null;
  onSelectTeamPerformance?: (teamId: string) => void;
}

function projectCoordInsideWard(
  rawLat: any,
  rawLng: any,
  polygon: [number, number][],
  center: [number, number],
  idx: number
): [number, number] {
  const parsed = toSafeNavsariLatLng(Number(rawLat), Number(rawLng));
  if (parsed) {
    const [lat, lng] = parsed;
    if (lat >= 20.85 && lat <= 21.05 && lng >= 72.85 && lng <= 73.05) {
      if (polygon.length < 3 || isPointInsidePolygon(lat, lng, polygon)) {
        return [lat, lng];
      }
    }
  }
  const angle = idx * 2.39996 + 0.5;
  const dist = 0.0014 + (idx % 4) * 0.0007;
  const candLat = center[0] + Math.sin(angle) * dist;
  const candLng = center[1] + Math.cos(angle) * dist;
  if (polygon.length < 3 || isPointInsidePolygon(candLat, candLng, polygon)) {
    return [candLat, candLng];
  }
  return [center[0] + Math.sin(angle) * 0.0006, center[1] + Math.cos(angle) * 0.0006];
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortenAreaLabel(text: string): string {
  const cleaned = String(text || 'Field Site')
    .replace(/,?\s*Navsari.*$/i, '')
    .replace(/\s*·\s*Ward\s*\d+/i, '')
    .trim();
  return cleaned.length > 20 ? `${cleaned.slice(0, 18)}...` : cleaned || 'Field Site';
}

function getDutyStatusMeta(dutyStatus: string) {
  switch (dutyStatus) {
    case 'currently_working':
      return {
        badgeBg: '#ecfdf5',
        badgeText: '#065f46',
        badgeBorder: '#a7f3d0',
        dotColor: '#10b981',
        label: 'Currently Working In Field'
      };
    case 'off_duty_checked_out':
      return {
        badgeBg: '#fff7ed',
        badgeText: '#9a3412',
        badgeBorder: '#fed7aa',
        dotColor: '#f97316',
        label: 'Off Duty (All Checked Out)'
      };
    case 'assigned_pending':
      return {
        badgeBg: '#eff6ff',
        badgeText: '#1e40af',
        badgeBorder: '#bfdbfe',
        dotColor: '#3b82f6',
        label: 'Assigned · Awaiting Check-In'
      };
    default:
      return {
        badgeBg: '#f1f5f9',
        badgeText: '#475569',
        badgeBorder: '#cbd5e1',
        dotColor: '#94a3b8',
        label: 'Off Duty / Standby'
      };
  }
}

function createTeamMapPinIcon(team: any, isHighlighted: boolean): L.DivIcon {
  const dutyMeta = getDutyStatusMeta(team.duty_status || 'off_duty');
  const pinColor =
    team.duty_status === 'off_duty'
      ? '#64748b'
      : team.duty_status === 'off_duty_checked_out'
      ? '#d97706'
      : team.pin_color || '#095c54';
  const areaLabel = shortenAreaLabel(
    team.current_location?.area_name || team.current_location?.name || team.assigned_work?.location_name || team.team_name
  );
  const scale = isHighlighted ? 'scale(1.12)' : 'scale(1)';
  const ring = isHighlighted ? '0 0 0 4px rgba(9,92,84,0.28), 0 8px 18px rgba(15,23,42,0.32)' : '0 4px 12px rgba(15,23,42,0.28)';

  return L.divIcon({
    className: 'custom-team-pin-marker',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:${scale};transition:transform 0.15s ease;">
        <div style="
          position:relative;
          background:${pinColor};
          width:36px;
          height:36px;
          border-radius:50% 50% 50% 0;
          transform:rotate(-45deg);
          border:2.5px solid #ffffff;
          box-shadow:${ring};
          display:flex;
          align-items:center;
          justify-content:center;
        ">
          <svg style="transform:rotate(45deg);" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/>
          </svg>
          <span style="
            position:absolute;
            top:-3px;
            right:-3px;
            width:11px;
            height:11px;
            border-radius:9999px;
            background:${dutyMeta.dotColor};
            border:2px solid #ffffff;
          "></span>
        </div>
        <div style="
          margin-top:3px;
          background:rgba(255,255,255,0.96);
          border:1.5px solid ${pinColor};
          border-radius:8px;
          padding:2px 7px;
          box-shadow:0 2px 6px rgba(15,23,42,0.16);
          white-space:nowrap;
          text-align:center;
          font-family:system-ui,sans-serif;
        ">
          <div style="font-size:10px;font-weight:900;color:#0f172a;line-height:1.15;">${escapeHtml(team.team_name)}</div>
          <div style="font-size:9px;font-weight:700;color:${pinColor};line-height:1.15;">${escapeHtml(areaLabel)}</div>
        </div>
      </div>
    `,
    iconSize: [140, 74],
    iconAnchor: [70, 36],
    popupAnchor: [0, -34]
  });
}

const TeamMapViewportController: React.FC<{
  wardNumber: number;
  wardPolygon: [number, number][];
  targetCoords: [number, number] | null;
  fitTick: number;
  focusTick: number;
}> = ({ wardNumber, wardPolygon, targetCoords, fitTick, focusTick }) => {
  const map = useMap();
  const polyKey = wardPolygon.map(p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('|');

  useEffect(() => {
    const fitWard = (animate: boolean) => {
      if (wardPolygon.length < 3) return;
      map.invalidateSize(false);
      const bounds = L.latLngBounds(wardPolygon.map(p => L.latLng(p[0], p[1])));
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [20, 20], maxZoom: 16, animate });
      }
    };
    fitWard(fitTick > 0);
    const t = setTimeout(() => fitWard(false), 160);
    return () => clearTimeout(t);
  }, [wardNumber, polyKey, fitTick, map]);

  useEffect(() => {
    if (targetCoords && Number.isFinite(targetCoords[0]) && Number.isFinite(targetCoords[1])) {
      map.flyTo(targetCoords, Math.max(map.getZoom(), 16), { animate: true, duration: 0.7 });
    }
  }, [focusTick, targetCoords, map]);

  return null;
};

const TeamMapZoomControls: React.FC<{ onFitWard: () => void }> = ({ onFitWard }) => {
  const map = useMap();
  return (
    <div className="absolute top-3 right-3 z-[400] flex flex-col gap-1.5">
      <div className="flex flex-col rounded-xl overflow-hidden bg-white border border-slate-200 shadow-md">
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
      >
        <Navigation className="w-3 h-3" />
        <span>Fit Ward</span>
      </button>
    </div>
  );
};

export const ActiveTeamsMap: React.FC<ActiveTeamsMapProps> = ({
  teams,
  wardNumber,
  highlightedTeamId,
  highlightedCoords,
  onSelectTeamPerformance
}) => {
  const resolvedWard = Number(wardNumber || teams[0]?.ward_number || 3);
  const { polygon: wardPolygon, center: wardCenter, wardName } = useMemo(
    () => getWardPolygonByNumber(resolvedWard),
    [resolvedWard]
  );
  const wardLandmarks = useMemo(() => getWardLandmarks(resolvedWard), [resolvedWard]);

  const [mapFilter, setMapFilter] = useState<'all' | 'assigned' | 'working' | 'off_duty'>('all');
  const [fitTick, setFitTick] = useState(0);
  const [focusTick, setFocusTick] = useState(0);
  const markerRefs = useRef<{ [key: string]: L.Marker | null }>({});

  useEffect(() => {
    if (highlightedTeamId) {
      setFocusTick(v => v + 1);
      setTimeout(() => {
        markerRefs.current[highlightedTeamId]?.openPopup();
      }, 200);
    }
  }, [highlightedTeamId, highlightedCoords]);

  const mappedTeams = useMemo(() => {
    return teams.map((team, idx) => {
      const loc = team.current_location || {};
      const [lat, lng] = projectCoordInsideWard(loc.latitude, loc.longitude, wardPolygon, wardCenter, idx);
      return {
        ...team,
        _mapLat: lat,
        _mapLng: lng
      };
    });
  }, [teams, wardPolygon, wardCenter]);

  const visibleTeams = useMemo(() => {
    return mappedTeams.filter(t => {
      if (mapFilter === 'assigned') return (t.active_tasks_count || 0) > 0 || t.duty_status === 'currently_working';
      if (mapFilter === 'working') return t.duty_status === 'currently_working';
      if (mapFilter === 'off_duty') return t.duty_status === 'off_duty' || t.duty_status === 'off_duty_checked_out';
      return true;
    });
  }, [mappedTeams, mapFilter]);

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden flex flex-col">
      {/* Header & Map Duty Filters */}
      <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <MapPin className="w-4 h-4 text-[#095c54]" />
            <h3 className="text-sm sm:text-base font-black text-[#0f2925]">
              Ward {resolvedWard} Assigned Teams &amp; Live Duty Map
            </h3>
            <span className="px-2.5 py-0.5 rounded-full bg-teal-50 text-[#095c54] border border-teal-200 text-[10px] font-black">
              {wardName}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 font-medium">
            Hover any team pin for live Working / Off-Duty (All Checked Out) status, highlighted area, and assigned task.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All Teams (${teams.length})` },
            {
              id: 'assigned',
              label: `Assigned Tasks (${teams.filter(t => (t.active_tasks_count || 0) > 0).length})`
            },
            {
              id: 'working',
              label: `Currently Working (${teams.filter(t => t.duty_status === 'currently_working').length})`
            },
            {
              id: 'off_duty',
              label: `Off Duty (${teams.filter(t => t.duty_status === 'off_duty' || t.duty_status === 'off_duty_checked_out').length})`
            }
          ].map(btn => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setMapFilter(btn.id as any)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition border ${
                mapFilter === btn.id
                  ? 'bg-[#095c54] text-white border-[#095c54] shadow-2xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Ward-Only Map View */}
      <div className="relative h-[430px] w-full z-0">
        <MapContainer
          key={`teams-ward-map-${resolvedWard}`}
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
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          {/* Crisp Ward-Only Cutout (Zero blurred outer area) */}
          {wardPolygon.length >= 3 && (
            <>
              <Polygon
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

          {/* Highlighted Areas, Roads & Circles Inside Ward */}
          {wardLandmarks.map((lm, lmIdx) => (
            <Marker
              key={`team-lm-${resolvedWard}-${lmIdx}`}
              position={[lm.lat, lm.lng]}
              icon={createGeographicLandmarkIcon(lm)}
              interactive={false}
              zIndexOffset={100}
            />
          ))}

          <TeamMapViewportController
            wardNumber={resolvedWard}
            wardPolygon={wardPolygon}
            targetCoords={highlightedCoords}
            fitTick={fitTick}
            focusTick={focusTick}
          />
          <TeamMapZoomControls onFitWard={() => setFitTick(v => v + 1)} />

          {visibleTeams.map(team => {
            const loc = team.current_location || {};
            const dutyMeta = getDutyStatusMeta(team.duty_status || 'off_duty');
            const isHighlighted = highlightedTeamId === team.id;
            const presentCnt = team.attendance?.present_count ?? 0;
            const workingCnt = team.attendance?.working_now_count ?? 0;
            const outCnt = team.attendance?.checked_out_count ?? 0;
            const totalCnt = team.attendance?.total_count ?? team.members?.length ?? 0;

            return (
              <Marker
                key={team.id}
                position={[team._mapLat, team._mapLng]}
                icon={createTeamMapPinIcon(team, isHighlighted)}
                zIndexOffset={isHighlighted ? 900 : 500}
                ref={el => {
                  markerRefs.current[team.id] = el;
                }}
              >
                {/* Hover Tooltip showing live duty status (Working In vs Off Duty Checked Out) */}
                <Tooltip direction="top" offset={[0, -34]} opacity={0.98}>
                  <div className="p-2 text-xs font-sans min-w-[235px] max-w-[280px] space-y-1.5 whitespace-normal">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
                      <span className="font-black text-slate-900 text-sm">{team.team_name}</span>
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-black border inline-flex items-center gap-1"
                        style={{
                          backgroundColor: dutyMeta.badgeBg,
                          color: dutyMeta.badgeText,
                          borderColor: dutyMeta.badgeBorder
                        }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: dutyMeta.dotColor }} />
                        {dutyMeta.label}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-700">
                      <strong>Highlighted Area:</strong> {loc.area_name || loc.name || wardName}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <strong>Temp Leader:</strong> {team.temporary_leader_name || 'Unassigned'} · {totalCnt} Members
                    </div>

                    {team.assigned_work ? (
                      <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                        <span className="font-black text-[#095c54] block">{team.assigned_work.task_code}:</span>
                        <span className="text-slate-700 line-clamp-2">{team.assigned_work.title}</span>
                      </div>
                    ) : (
                      <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-500">
                        No active task currently assigned
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-100 font-bold text-slate-600">
                      <span>Working Now: {workingCnt}</span>
                      <span>Checked Out: {outCnt}</span>
                      <span>Check-ins: {presentCnt}/{totalCnt}</span>
                    </div>
                  </div>
                </Tooltip>

                <Popup className="custom-popup" minWidth={250}>
                  <div className="p-1.5 space-y-2 text-xs text-[#0f2925]">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <span className="font-black text-sm">{team.team_name}</span>
                      <span
                        className="px-2 py-0.5 rounded-md text-[10px] font-black border"
                        style={{
                          backgroundColor: dutyMeta.badgeBg,
                          color: dutyMeta.badgeText,
                          borderColor: dutyMeta.badgeBorder
                        }}
                      >
                        {dutyMeta.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <strong>Area:</strong> {loc.area_name || loc.name}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <strong>Members:</strong> {totalCnt} ({workingCnt} active, {outCnt} checked out)
                    </div>
                    {team.assigned_work && (
                      <div className="text-[11px] text-slate-700 bg-slate-50 p-2 rounded-lg border border-slate-200">
                        <div className="font-bold text-[#095c54]">{team.assigned_work.task_code}</div>
                        <div>{team.assigned_work.title}</div>
                      </div>
                    )}
                    {onSelectTeamPerformance && (
                      <button
                        type="button"
                        onClick={() => onSelectTeamPerformance(team.id)}
                        className="w-full py-1.5 px-3 rounded-lg bg-[#095c54] hover:bg-[#074741] text-white font-black text-xs flex items-center justify-center gap-1.5 transition"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>View Performance &amp; History</span>
                      </button>
                    )}
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>

      {/* Distinct Team Pin Legend + Duty Key Footer */}
      <div className="p-3 bg-slate-50/90 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {visibleTeams.map(t => (
            <div key={`leg-${t.id}`} className="inline-flex items-center gap-1.5 font-bold text-slate-700 text-[11px]">
              <span
                className="w-3 h-3 rounded-full border border-white shadow-2xs"
                style={{ backgroundColor: t.duty_status === 'off_duty' ? '#64748b' : t.pin_color || '#095c54' }}
              />
              <span>{t.team_name}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600">
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Working</span>
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-500" /> Checked Out (Off Duty)</span>
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-500" /> Assigned</span>
          <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-400" /> Standby</span>
        </div>
      </div>
    </div>
  );
};
