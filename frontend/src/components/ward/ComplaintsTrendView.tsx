import React, { useState, useEffect, useMemo } from 'react';
import {
  BarChart2,
  Filter,
  RefreshCw,
  Calendar,
  Sliders,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Layers
} from 'lucide-react';
import { api } from '../../services/api.js';
import { useRealtimeRefresh } from '../../services/realtime.js';
import {
  ComplaintsTrendResult,
  ComplaintTrendCandle
} from '../../types/index.js';

interface ComplaintsTrendViewProps {
  wardNumber?: number;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const ComplaintsTrendView: React.FC<ComplaintsTrendViewProps> = ({ wardNumber = 0 }) => {
  // Filter states (default to 'year' for Jan-Dec monthly trend line plot)
  const [filterMode, setFilterMode] = useState<'month' | 'year' | 'range'>('year');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth() + 1); // 1-12
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Line visibility toggles (default: Matplotlib steel-blue Complaints Raised line)
  const [showRaisedLine, setShowRaisedLine] = useState<boolean>(true);
  const [showResolvedLine, setShowResolvedLine] = useState<boolean>(false);

  // Data states
  const [loading, setLoading] = useState<boolean>(true);
  const [trendData, setTrendData] = useState<ComplaintsTrendResult | null>(null);
  const [hoveredPoint, setHoveredPoint] = useState<ComplaintTrendCandle | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const fetchTrend = async () => {
    setLoading(true);
    try {
      const res = await api.getComplaintsTrend({
        ward: wardNumber === 0 ? undefined : wardNumber,
        category: selectedCategory,
        filter_mode: filterMode,
        year: selectedYear,
        month: filterMode === 'month' ? selectedMonth : undefined,
        start_date: filterMode === 'range' ? startDate : undefined,
        end_date: filterMode === 'range' ? endDate : undefined
      });
      if (res?.success && res.data) {
        setTrendData(res.data);
      }
    } catch (err) {
      console.error('Failed to load complaints trend:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTrend();
  }, [wardNumber, filterMode, selectedYear, selectedMonth, startDate, endDate, selectedCategory]);

  useRealtimeRefresh(['complaints', 'analytics'], () => {
    fetchTrend();
  });

  const series = trendData?.series || [];

  // Matplotlib-style SVG Plot Geometry
  const chartWidth = 880;
  const chartHeight = 410;
  const paddingLeft = 82;
  const paddingRight = 28;
  const paddingTop = 44;
  const paddingBottom = 64;
  const plotWidth = chartWidth - paddingLeft - paddingRight;
  const plotHeight = chartHeight - paddingTop - paddingBottom;

  const { yMin, yMax, yTicks } = useMemo(() => {
    const vals: number[] = [];
    for (const s of series) {
      if (showRaisedLine) vals.push(Number(s.raised_count ?? s.volume ?? 0));
      if (showResolvedLine) vals.push(Number(s.fallen_count ?? s.resolved_volume ?? 0));
    }
    if (vals.length === 0) vals.push(0, 10);
    const maxVal = Math.max(...vals, 5);
    const minVal = 0;

    // Generate 5-6 crisp integer Y ticks
    const stepRaw = maxVal / 5;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(stepRaw, 1))));
    const norm = stepRaw / mag;
    let niceStep = 1 * mag;
    if (norm > 5) niceStep = 10 * mag;
    else if (norm > 2) niceStep = 5 * mag;
    else if (norm > 1) niceStep = 2 * mag;
    niceStep = Math.max(1, Math.round(niceStep));

    const niceMax = Math.max(niceStep * 5, Math.ceil(maxVal / niceStep) * niceStep);
    const ticks: number[] = [];
    for (let v = minVal; v <= niceMax; v += niceStep) {
      ticks.push(v);
    }
    return { yMin: minVal, yMax: niceMax, yTicks: ticks };
  }, [series, showRaisedLine, showResolvedLine]);

  const xInset = 28;
  const innerPlotW = Math.max(100, plotWidth - xInset * 2);
  const getX = (idx: number) => {
    if (series.length <= 1) return paddingLeft + plotWidth / 2;
    return paddingLeft + xInset + (idx / (series.length - 1)) * innerPlotW;
  };
  const getY = (val: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    const ratio = (clamped - yMin) / Math.max(1, yMax - yMin);
    return paddingTop + plotHeight - ratio * plotHeight;
  };

  const raisedPointsAttr = series
    .map((s, idx) => `${getX(idx).toFixed(1)},${getY(Number(s.raised_count ?? s.volume ?? 0)).toFixed(1)}`)
    .join(' ');
  const resolvedPointsAttr = series
    .map((s, idx) => `${getX(idx).toFixed(1)},${getY(Number(s.fallen_count ?? s.resolved_volume ?? 0)).toFixed(1)}`)
    .join(' ');

  const plotTitle =
    filterMode === 'year'
      ? `Monthly Complaints Trend${wardNumber > 0 ? ` — Ward ${wardNumber}` : ''} (${selectedYear})`
      : filterMode === 'month'
      ? `Daily Complaints Trend — ${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`
      : `Complaints Trend (${startDate} to ${endDate})`;

  const xAxisLabel =
    filterMode === 'year' ? 'Months' : filterMode === 'month' ? 'Days' : 'Time Period';

  const activePoint = hoveredPoint || (series.length > 0 ? series[series.length - 1] : null);

  return (
    <div className="space-y-5">
      {/* 1. Multi-Filter Strip: Month, Year, Date Range & Category */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-[#e2e8f0] shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Mode Selector */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200">
            <button
              onClick={() => setFilterMode('month')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                filterMode === 'month'
                  ? 'bg-[#095c54] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>By Month</span>
            </button>

            <button
              onClick={() => setFilterMode('year')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                filterMode === 'year'
                  ? 'bg-[#095c54] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart2 className="w-3.5 h-3.5" />
              <span>By Year</span>
            </button>

            <button
              onClick={() => setFilterMode('range')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                filterMode === 'range'
                  ? 'bg-[#095c54] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Start Date to End Date</span>
            </button>
          </div>

          {/* Category Dropdown */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-500">Category:</span>
            <select
              value={selectedCategory}
              onChange={e => setSelectedCategory(e.target.value)}
              className="text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:ring-2 focus:ring-[#095c54] outline-none"
            >
              <option value="all">All Categories Combined</option>
              <option value="Roadside Garbage">Roadside Garbage</option>
              <option value="Open Garbage Dumping">Open Garbage Dumping</option>
              <option value="Overflowing Dustbins">Overflowing Dustbins</option>
              <option value="Drainage Issues">Drainage &amp; Waterlogging</option>
              <option value="Potholes">Potholes &amp; Road Wear</option>
              <option value="Dead Animal Removal">Dead Animal Removal</option>
            </select>
          </div>
        </div>

        {/* Dynamic Secondary Inputs based on selected filter mode */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          {filterMode === 'month' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500">Select Month &amp; Year:</span>
              <select
                value={selectedMonth}
                onChange={e => setSelectedMonth(Number(e.target.value))}
                className="text-xs font-black text-slate-800 bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-1.5 outline-none"
              >
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx + 1}>{m}</option>
                ))}
              </select>

              <select
                value={selectedYear}
                onChange={e => setSelectedYear(Number(e.target.value))}
                className="text-xs font-black text-slate-800 bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-1.5 outline-none"
              >
                <option value={2026}>2026</option>
                <option value={2025}>2025</option>
                <option value={2024}>2024</option>
              </select>
            </div>
          )}

          {filterMode === 'year' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-500">Select Year:</span>
              {[2026, 2025, 2024].map(y => (
                <button
                  key={y}
                  onClick={() => setSelectedYear(y)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition ${
                    selectedYear === y
                      ? 'bg-[#095c54] text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {y} {y === 2026 ? '(Current)' : ''}
                </button>
              ))}
            </div>
          )}

          {filterMode === 'range' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">From:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  className="text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 outline-none focus:ring-2 focus:ring-[#095c54]"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">To:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  className="text-xs font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 outline-none focus:ring-2 focus:ring-[#095c54]"
                />
              </div>
            </div>
          )}

          {/* Series Visibility Toggles */}
          <div className="flex items-center gap-2 text-xs font-bold">
            <button
              onClick={() => setShowRaisedLine(!showRaisedLine)}
              className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 transition ${
                showRaisedLine
                  ? 'bg-sky-50 text-sky-900 border-sky-300 font-black shadow-2xs'
                  : 'bg-slate-50 text-slate-400 border-slate-200'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[#1f77b4]" />
              <span>Complaints Raised</span>
            </button>

            <button
              onClick={() => setShowResolvedLine(!showResolvedLine)}
              className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 transition ${
                showResolvedLine
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300 font-black shadow-2xs'
                  : 'bg-slate-50 text-slate-400 border-slate-200'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
              <span>Resolved</span>
            </button>

            <button
              onClick={fetchTrend}
              disabled={loading}
              className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-800 transition"
              title="Refresh Trend"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Matplotlib-Style Line Chart Container */}
      <div className="bg-white rounded-3xl border border-[#e2e8f0] shadow-xs p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-100">
          <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#1f77b4]" />
            <span>Complaints Trend</span>
          </h3>

          <div className="flex items-center gap-4 text-xs font-bold text-slate-600">
            {showRaisedLine && (
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#1f77b4] inline-block" />
                <span>Complaints</span>
              </div>
            )}
            {showResolvedLine && (
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
                <span>Resolved</span>
              </div>
            )}
          </div>
        </div>

        {/* SVG Matplotlib-style Line Chart */}
        {loading ? (
          <div className="h-72 rounded-2xl bg-slate-50 animate-pulse flex items-center justify-center">
            <RefreshCw className="w-8 h-8 text-slate-300 animate-spin" />
          </div>
        ) : series.length === 0 ? (
          <div className="text-center py-16 bg-slate-50 rounded-2xl border border-dashed border-slate-200 p-6 space-y-2">
            <BarChart2 className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="font-bold text-slate-700">No complaint records found for the selected period.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto bg-white">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="w-full min-w-[680px] h-auto max-h-[420px] select-none bg-white"
              >
                {/* Centered Matplotlib Chart Title */}
                <text
                  x={paddingLeft + plotWidth / 2}
                  y={24}
                  textAnchor="middle"
                  fontSize="15"
                  fontWeight="500"
                  fill="#0f172a"
                  fontFamily="system-ui, -apple-system, sans-serif"
                >
                  {plotTitle}
                </text>

                {/* Full 4-Sided Axis Box Frame */}
                <rect
                  x={paddingLeft}
                  y={paddingTop}
                  width={plotWidth}
                  height={plotHeight}
                  fill="#ffffff"
                  stroke="#1e293b"
                  strokeWidth="1.25"
                />

                {/* Y-Axis Outward Ticks & Labels */}
                {yTicks.map((val, i) => {
                  const yPos = getY(val);
                  return (
                    <g key={`y-${i}`}>
                      <line
                        x1={paddingLeft - 5}
                        y1={yPos}
                        x2={paddingLeft}
                        y2={yPos}
                        stroke="#1e293b"
                        strokeWidth="1.1"
                      />
                      <text
                        x={paddingLeft - 9}
                        y={yPos + 4}
                        textAnchor="end"
                        fontSize="11.5"
                        fontWeight="400"
                        fill="#0f172a"
                        fontFamily="system-ui, -apple-system, sans-serif"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Y-Axis Rotated Title */}
                <text
                  x={22}
                  y={paddingTop + plotHeight / 2}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="500"
                  fill="#0f172a"
                  fontFamily="system-ui, -apple-system, sans-serif"
                  transform={`rotate(-90 22 ${paddingTop + plotHeight / 2})`}
                >
                  Number of Complaints
                </text>

                {/* X-Axis Centered Title */}
                <text
                  x={paddingLeft + plotWidth / 2}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="500"
                  fill="#0f172a"
                  fontFamily="system-ui, -apple-system, sans-serif"
                >
                  {xAxisLabel}
                </text>

                {/* X-Axis Outward Ticks & Labels */}
                {series.map((s, idx) => {
                  const xPos = getX(idx);
                  const skipLabel =
                    series.length > 16 && idx % Math.ceil(series.length / 12) !== 0 && idx !== series.length - 1;
                  const shortLabel =
                    filterMode === 'year' && s.label.length > 3 ? s.label.slice(0, 3) : s.label;

                  return (
                    <g key={`xtick-${idx}`}>
                      <line
                        x1={xPos}
                        y1={paddingTop + plotHeight}
                        x2={xPos}
                        y2={paddingTop + plotHeight + 5}
                        stroke="#1e293b"
                        strokeWidth="1.1"
                      />
                      {!skipLabel && (
                        <text
                          x={xPos}
                          y={paddingTop + plotHeight + 21}
                          textAnchor="middle"
                          fontSize="11.5"
                          fontWeight={hoverIndex === idx ? '700' : '400'}
                          fill={hoverIndex === idx ? '#1f77b4' : '#0f172a'}
                          fontFamily="system-ui, -apple-system, sans-serif"
                        >
                          {shortLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Hover vertical reference line */}
                {hoverIndex !== null && (
                  <line
                    x1={getX(hoverIndex)}
                    y1={paddingTop}
                    x2={getX(hoverIndex)}
                    y2={paddingTop + plotHeight}
                    stroke="#cbd5e1"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                )}

                {/* Secondary Resolved Line (when toggled on) */}
                {showResolvedLine && series.length > 0 && (
                  <g>
                    {series.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="#059669"
                        strokeWidth="1.8"
                        strokeDasharray="5 3"
                        points={resolvedPointsAttr}
                      />
                    )}
                    {series.map((s, idx) => {
                      const val = Number(s.fallen_count ?? s.resolved_volume ?? 0);
                      const isHovered = hoverIndex === idx;
                      return (
                        <circle
                          key={`res-${idx}`}
                          cx={getX(idx)}
                          cy={getY(val)}
                          r={isHovered ? 5.5 : 3.8}
                          fill="#059669"
                          stroke="#ffffff"
                          strokeWidth={isHovered ? 1.5 : 0}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Primary Matplotlib Steel-Blue Line & Circular Markers */}
                {showRaisedLine && series.length > 0 && (
                  <g>
                    {series.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="#1f77b4"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={raisedPointsAttr}
                      />
                    )}
                    {series.map((s, idx) => {
                      const val = Number(s.raised_count ?? s.volume ?? 0);
                      const isHovered = hoverIndex === idx;
                      return (
                        <circle
                          key={`pt-${idx}`}
                          cx={getX(idx)}
                          cy={getY(val)}
                          r={isHovered ? 6 : 4.5}
                          fill="#1f77b4"
                          stroke={isHovered ? '#0f172a' : '#1f77b4'}
                          strokeWidth={isHovered ? 1.5 : 0}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Interactive Hitboxes for Hover Inspection */}
                {series.map((s, idx) => {
                  const xPos = getX(idx);
                  const stepW = series.length > 1 ? innerPlotW / (series.length - 1) : plotWidth;
                  return (
                    <rect
                      key={`hit-${idx}`}
                      x={xPos - stepW / 2}
                      y={paddingTop}
                      width={stepW}
                      height={plotHeight + 28}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => {
                        setHoveredPoint(s);
                        setHoverIndex(idx);
                      }}
                      onMouseLeave={() => {
                        setHoveredPoint(null);
                        setHoverIndex(null);
                      }}
                    />
                  );
                })}
              </svg>
            </div>

            {/* Hover Tooltip Card */}
            {activePoint && (
              <div className="bg-slate-900 text-white p-3.5 sm:p-4 rounded-2xl shadow-md border border-slate-800 flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
                <div>
                  <span className="text-[10px] uppercase font-black tracking-wider text-slate-400">
                    Selected Interval
                  </span>
                  <h4 className="text-sm font-black text-white">
                    {activePoint.date_formatted || activePoint.label}
                  </h4>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 text-[11px] block">Raised Complaints:</span>
                    <strong className="text-rose-400 text-sm font-black">
                      +{activePoint.raised_count ?? activePoint.volume ?? 0}
                    </strong>
                  </div>

                  <div>
                    <span className="text-slate-400 text-[11px] block">Resolved Complaints:</span>
                    <strong className="text-emerald-400 text-sm font-black">
                      -{activePoint.fallen_count ?? activePoint.resolved_volume ?? 0}
                    </strong>
                  </div>

                  <div>
                    <span className="text-slate-400 text-[11px] block">Net Difference:</span>
                    <strong
                      className={`text-sm font-black ${
                        (activePoint.net_change ?? 0) > 0 ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {(activePoint.net_change ?? 0) > 0
                        ? `+${activePoint.net_change}`
                        : activePoint.net_change ?? 0}
                    </strong>
                  </div>

                  {activePoint.top_category && (
                    <div className="hidden sm:block border-l border-slate-700 pl-3">
                      <span className="text-slate-400 text-[11px] block">Dominant Category:</span>
                      <span className="text-slate-200 text-xs font-bold truncate max-w-[180px] block">
                        {activePoint.top_category}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
