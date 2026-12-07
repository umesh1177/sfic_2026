import React, { useState, useMemo, useEffect } from 'react';
import {
  Award,
  Search,
  Eye,
  Printer,
  Download,
  Copy,
  Check,
  CheckCircle2,
  ShieldCheck,
  MapPin,
  Calendar,
  X,
  RefreshCw,
  Share2,
  PenTool,
  ArrowRight
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  CertificateCard,
  DriveCertificateData,
  printCertificate,
  downloadCertificateHtml
} from './CertificateCard.js';
import { LinkedInCertificateShareModal } from './LinkedInCertificateShareModal.js';
import { TablePagination } from './TablePagination.js';

interface CertificatesTableViewProps {
  certificates: DriveCertificateData[];
  loading?: boolean;
  onRefresh?: () => void;
  onExploreDrives?: () => void;
  title?: string;
  subtitle?: string;
  role?: 'citizen' | 'community_head' | string;
}

export const CertificatesTableView: React.FC<CertificatesTableViewProps> = ({
  certificates = [],
  loading = false,
  onRefresh,
  onExploreDrives,
  title = 'Issued Cleanliness Drive Certificates',
  subtitle = 'Official digitally-verified certificates issued by Navsari Municipal Corporation for cleanliness drive participation and leadership.'
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'present' | 'organizer' | 'absent'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [selectedCert, setSelectedCert] = useState<DriveCertificateData | null>(null);
  const [sharingCert, setSharingCert] = useState<DriveCertificateData | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedId(code);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePrint = (cert: DriveCertificateData) => {
    printCertificate(cert);
  };

  const handleDownload = (cert: DriveCertificateData) => {
    downloadCertificateHtml(cert);
    confetti({
      particleCount: 35,
      spread: 60,
      origin: { y: 0.7 }
    });
  };

  const stats = useMemo(() => {
    const total = certificates.length;
    const organizer = certificates.filter(c => c.recipient_role === 'community_head').length;
    const present = certificates.filter(
      c => c.recipient_role !== 'community_head' && c.attendance_status !== 'absent'
    ).length;
    const absent = certificates.filter(c => c.attendance_status === 'absent').length;
    const signed = certificates.filter(c => Boolean(c.digital_signature)).length;
    return { total, organizer, present, absent, signed };
  }, [certificates]);

  const filteredCertificates = useMemo(() => {
    return certificates.filter(c => {
      const isLeader = c.recipient_role === 'community_head';
      const isAbsent = c.attendance_status === 'absent';
      if (roleFilter === 'organizer' && !isLeader) return false;
      if (roleFilter === 'present' && (isLeader || isAbsent)) return false;
      if (roleFilter === 'absent' && !isAbsent) return false;

      if (!search.trim()) return true;
      const q = search.toLowerCase().trim();
      return (
        (c.certificate_code || '').toLowerCase().includes(q) ||
        (c.recipient_name || '').toLowerCase().includes(q) ||
        (c.drive_title || '').toLowerCase().includes(q) ||
        (c.community_name || '').toLowerCase().includes(q) ||
        (c.location_name || '').toLowerCase().includes(q) ||
        `ward ${c.ward_number || ''}`.includes(q)
      );
    });
  }, [certificates, search, roleFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, roleFilter, certificates.length]);

  const paginatedCertificates = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredCertificates.slice(start, start + pageSize);
  }, [filteredCertificates, page]);

  const getInitials = (name: string) =>
    (name || 'C')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(s => s[0].toUpperCase())
      .join('');

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* 1. Premium Credential Header & Metrics Card */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="h-1.5 bg-gradient-to-r from-[#095c54] via-emerald-500 to-amber-400" />
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#095c54] to-[#0d7a6f] text-amber-300 flex items-center justify-center shrink-0 shadow-sm">
                <Award className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-black text-[#0f2925] tracking-tight">
                    {title}
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#095c54] border border-emerald-200 text-[11px] font-black">
                    <ShieldCheck className="w-3 h-3 text-emerald-600" />
                    {certificates.length} {certificates.length === 1 ? 'Credential' : 'Credentials'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-medium mt-1 leading-relaxed max-w-2xl">
                  {subtitle}
                </p>
              </div>
            </div>

            {/* Compact Summary Pills */}
            {certificates.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <div className="px-3.5 py-2 rounded-2xl bg-[#f7fbf9] border border-[#cde6df] text-center min-w-[82px]">
                  <span className="block text-base font-black text-[#095c54] leading-none">{stats.total}</span>
                  <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mt-1">Total</span>
                </div>
                <div className="px-3.5 py-2 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 text-center min-w-[82px]">
                  <span className="block text-base font-black text-emerald-700 leading-none">
                    {stats.present + stats.organizer}
                  </span>
                  <span className="block text-[10px] font-bold text-emerald-700/80 uppercase tracking-wider mt-1">Verified</span>
                </div>
                <div className="px-3.5 py-2 rounded-2xl bg-amber-50/70 border border-amber-200/80 text-center min-w-[82px]">
                  <span className="block text-base font-black text-amber-700 leading-none">{stats.signed}</span>
                  <span className="block text-[10px] font-bold text-amber-700/80 uppercase tracking-wider mt-1">Signed</span>
                </div>
              </div>
            )}
          </div>

          {/* Search, Filter Pills & Refresh Bar */}
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {[
                { id: 'all', label: 'All', count: stats.total },
                ...(stats.present > 0 ? [{ id: 'present', label: 'Present Volunteers', count: stats.present }] : []),
                ...(stats.organizer > 0 ? [{ id: 'organizer', label: 'Leadership', count: stats.organizer }] : []),
                ...(stats.absent > 0 ? [{ id: 'absent', label: 'Absent', count: stats.absent }] : [])
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 ${
                    roleFilter === tab.id
                      ? 'bg-[#095c54] text-white shadow-2xs'
                      : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      roleFilter === tab.id ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Search + Refresh */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search ID, drive, ward, name..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 bg-slate-50/70 focus:bg-white focus:border-[#095c54] outline-hidden transition"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 shrink-0 shadow-2xs"
                  title="Refresh certificate list"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#095c54] ${loading ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Main Content: Clean Table on Desktop, Sleek Cards on Mobile */}
      {loading ? (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-8 space-y-3 shadow-xs">
          {[1, 2, 3].map(n => (
            <div key={n} className="h-14 rounded-2xl bg-slate-100/80 animate-pulse" />
          ))}
          <p className="text-center text-xs font-bold text-slate-500 pt-2">Loading verified certificates...</p>
        </div>
      ) : filteredCertificates.length === 0 ? (
        <div className="p-10 sm:p-14 text-center bg-white rounded-3xl border border-slate-200/80 shadow-xs space-y-3.5">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-50 to-emerald-50 text-amber-500 border border-amber-200/80 flex items-center justify-center mx-auto shadow-2xs">
            <Award className="w-8 h-8" />
          </div>
          <h3 className="text-base font-black text-[#0f2925]">
            {search || roleFilter !== 'all' ? 'No Matching Certificates' : 'No Certificates Issued Yet'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            {search || roleFilter !== 'all'
              ? 'Try clearing your search or status filter to view all issued certificates.'
              : 'Participate in NMC-approved community cleanliness drives! Once verified and completed by the Ward Officer, your official QR-verified certificate will appear here.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            {(search || roleFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setRoleFilter('all');
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 transition"
              >
                Clear Filters
              </button>
            )}
            {onExploreDrives && !search && (
              <button
                type="button"
                onClick={onExploreDrives}
                className="px-4 py-2 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition"
              >
                <span>Explore Cleanliness Drives</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* DESKTOP MODERN TABLE (>= md) */}
          <div className="hidden md:block bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200/80 text-slate-500 font-extrabold uppercase tracking-wider text-[10px]">
                    <th className="py-3.5 pl-5 pr-3">Credential ID</th>
                    <th className="py-3.5 px-3">Cleanliness Drive</th>
                    <th className="py-3.5 px-3">Recipient</th>
                    <th className="py-3.5 px-3">Verification</th>
                    <th className="py-3.5 px-3">Issued</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedCertificates.map((cert, pageIdx) => {
                    const isLeader = cert.recipient_role === 'community_head';
                    const isAbsent = cert.attendance_status === 'absent';
                    return (
                      <tr
                        key={cert.id || cert.certificate_code || pageIdx}
                        className="group hover:bg-[#f7fbf9]/70 transition-colors"
                      >
                        {/* 1. Credential ID */}
                        <td className="py-3.5 pl-5 pr-3 align-middle">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[11px] text-[#095c54] bg-[#e6f4f1]/90 border border-[#a7f3d0] px-2.5 py-1 rounded-lg">
                              {cert.certificate_code}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(cert.certificate_code)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#095c54] hover:bg-emerald-50 transition"
                              title="Copy Certificate ID"
                            >
                              {copiedId === cert.certificate_code ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>

                        {/* 2. Drive & Location */}
                        <td className="py-3.5 px-3 align-middle max-w-[260px]">
                          <p
                            className="font-extrabold text-[#0f2925] text-[13px] leading-snug truncate"
                            title={cert.drive_title}
                          >
                            {cert.drive_title}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                              <MapPin className="w-3 h-3 text-[#095c54] shrink-0" />
                              <span className="truncate max-w-[160px]">
                                Ward {cert.ward_number || 3} · {cert.location_name || cert.ward_name || 'Navsari'}
                              </span>
                            </span>
                            {cert.drive_date && (
                              <span className="inline-flex items-center gap-1 text-slate-400">
                                <Calendar className="w-3 h-3 shrink-0" />
                                <span>{cert.drive_date}</span>
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 3. Recipient & Role */}
                        <td className="py-3.5 px-3 align-middle">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-[11px] shrink-0 ${
                                isLeader
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-teal-100 text-[#095c54] border border-teal-200'
                              }`}
                            >
                              {getInitials(cert.recipient_name)}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-[#0f2925] text-xs truncate max-w-[165px]">
                                {cert.recipient_name}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span
                                  className={`text-[10px] font-extrabold ${
                                    isLeader ? 'text-amber-700' : 'text-[#095c54]'
                                  }`}
                                >
                                  {isLeader ? 'Community Head' : 'Volunteer'}
                                </span>
                                {cert.community_name && (
                                  <span className="text-[10px] text-slate-400 truncate max-w-[110px]">
                                    · {cert.community_name}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 4. Attendance & Digital Seal */}
                        <td className="py-3.5 px-3 align-middle">
                          <div className="space-y-1">
                            {isAbsent ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black uppercase">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                                Absent
                              </span>
                            ) : isLeader ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-black uppercase">
                                <Award className="w-3 h-3 text-amber-600" />
                                Organizer
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Present
                              </span>
                            )}
                            <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                              <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                              <span>{cert.digital_signature ? 'Digitally Signed' : 'QR Verified'}</span>
                            </div>
                          </div>
                        </td>

                        {/* 5. Issued Date & Officer */}
                        <td className="py-3.5 px-3 align-middle">
                          <span className="font-bold text-slate-800 block">
                            {cert.issued_at
                              ? new Date(cert.issued_at).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric'
                                })
                              : 'Today'}
                          </span>
                          <span className="text-[10px] text-slate-400 block truncate max-w-[130px] mt-0.5">
                            {cert.issued_by_officer || `Ward ${cert.ward_number || 3} Officer`}
                          </span>
                        </td>

                        {/* 6. Clean Action Group */}
                        <td className="py-3.5 pl-3 pr-5 text-right align-middle whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() => setSelectedCert(cert)}
                              className="px-3 py-1.5 rounded-xl bg-[#e6f4f1] hover:bg-[#095c54] text-[#095c54] hover:text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition"
                              title="View full certificate with QR code"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setSharingCert(cert)}
                              className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-[#0a66c2] text-[#0a66c2] hover:text-white border border-blue-200/80 text-[11px] font-extrabold inline-flex items-center gap-1 transition"
                              title="Share certificate with LinkedIn post preview"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Share</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handlePrint(cert)}
                              className="w-8 h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 inline-flex items-center justify-center transition"
                              title="Print or Save as PDF"
                              aria-label="Print certificate"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDownload(cert)}
                              className="w-8 h-8 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white inline-flex items-center justify-center shadow-2xs transition"
                              title="Download HTML certificate"
                              aria-label="Download certificate"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <TablePagination
              currentPage={page}
              totalItems={filteredCertificates.length}
              pageSize={pageSize}
              onPageChange={setPage}
              itemLabel="certificates"
            />
          </div>

          {/* MOBILE RESPONSIVE CARDS (< md screens) */}
          <div className="block md:hidden space-y-3">
            {paginatedCertificates.map((cert, pageIdx) => {
              const isLeader = cert.recipient_role === 'community_head';
              const isAbsent = cert.attendance_status === 'absent';
              return (
                <div
                  key={cert.id || cert.certificate_code || pageIdx}
                  className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs"
                >
                  <div className="h-1 bg-gradient-to-r from-[#095c54] to-emerald-400" />
                  <div className="p-4 space-y-3">
                    {/* Top Bar: Code & Verification */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-bold text-[#095c54] bg-[#e6f4f1] border border-[#a7f3d0] px-2 py-0.5 rounded-md text-[11px] truncate">
                          {cert.certificate_code}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(cert.certificate_code)}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition shrink-0"
                        >
                          {copiedId === cert.certificate_code ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black uppercase shrink-0">
                        <ShieldCheck className="w-3 h-3 text-emerald-600" />
                        <span>Verified</span>
                      </span>
                    </div>

                    {/* Drive & Recipient Info */}
                    <div className="space-y-1.5">
                      <h4 className="text-sm font-black text-[#0f2925] leading-snug">
                        {cert.drive_title}
                      </h4>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-full bg-teal-100 text-[#095c54] font-black text-[10px] flex items-center justify-center shrink-0">
                            {getInitials(cert.recipient_name)}
                          </div>
                          <span className="text-xs font-bold text-[#095c54]">{cert.recipient_name}</span>
                        </div>
                        {isAbsent ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-black uppercase">
                            Absent
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-black uppercase">
                            {isLeader ? 'Organizer' : 'Present'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 flex-wrap">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#095c54]" />
                          <span>Ward {cert.ward_number || 3} · {cert.location_name || cert.ward_name || 'Navsari'}</span>
                        </span>
                        {cert.digital_signature && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                            <PenTool className="w-3 h-3" />
                            <span>Signed</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Actions Toolbar for Mobile */}
                    <div className="pt-2.5 border-t border-slate-100 grid grid-cols-4 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedCert(cert)}
                        className="py-2 px-1.5 rounded-xl bg-[#e6f4f1] text-[#095c54] text-[11px] font-extrabold flex items-center justify-center gap-1 transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSharingCert(cert)}
                        className="py-2 px-1.5 rounded-xl bg-blue-50 text-[#0a66c2] border border-blue-200 text-[11px] font-extrabold flex items-center justify-center gap-1 transition"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrint(cert)}
                        className="py-2 px-1.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 transition"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(cert)}
                        className="py-2 px-1.5 rounded-xl bg-[#095c54] text-white text-[11px] font-extrabold flex items-center justify-center gap-1 transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <TablePagination
                currentPage={page}
                totalItems={filteredCertificates.length}
                pageSize={pageSize}
                onPageChange={setPage}
                itemLabel="certificates"
              />
            </div>
          </div>
        </>
      )}

      {/* 3. Certificate View Dialog Modal */}
      {selectedCert && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-in fade-in duration-200"
          onClick={() => setSelectedCert(null)}
        >
          <div
            className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 bg-[#f8faf9] border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#095c54] text-amber-300 flex items-center justify-center shadow-2xs">
                  <Award className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#0f2925]">
                    Official Digitally-Verified Certificate
                  </h3>
                  <p className="text-[11px] font-mono text-[#095c54] font-bold">
                    {selectedCert.certificate_code}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(selectedCert.certificate_code)}
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 hover:bg-slate-50 transition"
                  title="Copy Certificate ID"
                >
                  {copiedId === selectedCert.certificate_code ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedId === selectedCert.certificate_code ? 'Copied' : 'Copy ID'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCert(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                  title="Close Preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 bg-slate-50 max-h-[75vh] overflow-y-auto">
              <CertificateCard certificate={selectedCert} />
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
                Verified Navsari Municipal Corporation Digital Credential
              </span>
              <div className="flex items-center gap-2 ml-auto flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setSharingCert(selectedCert);
                    setSelectedCert(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-[#0a66c2] text-[#0a66c2] hover:text-white border border-blue-200 text-xs font-extrabold flex items-center gap-1.5 transition shadow-2xs"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share on LinkedIn</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCert(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(selectedCert)}
                  className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5 text-[#095c54]" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePrint(selectedCert)}
                  className="px-4 py-2 rounded-xl bg-[#095c54] hover:bg-[#074741] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Certificate</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. LinkedIn Certificate Post Preview Modal */}
      {sharingCert && (
        <LinkedInCertificateShareModal
          certificate={sharingCert}
          onClose={() => setSharingCert(null)}
          onOpenFullCertificate={() => {
            setSelectedCert(sharingCert);
            setSharingCert(null);
          }}
        />
      )}
    </div>
  );
};
