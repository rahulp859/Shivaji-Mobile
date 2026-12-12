import React, { useMemo, useState } from 'react';
import { RepairJob, RepairJobStatus, ShopProfile } from '../../types';
import {
  Wrench,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  CheckCircle2,
  Play,
  AlertCircle,
  Clock
} from 'lucide-react';
import { buildRepairStatusWhatsAppMessage, ReceiptLanguage } from '../../utils/whatsappReceipt';
import { openSafeUrl } from '../AppDialogProvider';

interface ActiveRepairJobsStripProps {
  repairJobs: RepairJob[];
  shopProfile: ShopProfile;
  shopUpiId?: string;
  onUpdateJobStatus?: (id: string, status: RepairJobStatus) => void;
  onDeliverJob: (job: RepairJob) => void;
  onOpenAllRepairs: () => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

const getLocalTodayKey = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const isJobOverdue = (job: RepairJob, todayKey: string): boolean => {
  if (!job.expectedDeliveryDate || job.status === 'Delivered' || job.status === 'Cancelled') {
    return false;
  }
  const cleanDate = job.expectedDeliveryDate.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanDate < todayKey;
};

const formatShortDate = (dateStr?: string) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const STATUS_BADGE_MAP: Record<
  Exclude<RepairJobStatus, 'Delivered' | 'Cancelled'>,
  { label: string; badgeClass: string; dotClass: string }
> = {
  Pending: {
    label: 'Pending',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    dotClass: 'bg-amber-400'
  },
  'In Progress': {
    label: 'Working',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    dotClass: 'bg-sky-400'
  },
  'Waiting Parts': {
    label: 'Parts',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    dotClass: 'bg-purple-400'
  },
  Ready: {
    label: 'Ready',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    dotClass: 'bg-emerald-400'
  }
};

export const ActiveRepairJobsStrip: React.FC<ActiveRepairJobsStripProps> = ({
  repairJobs,
  shopProfile,
  shopUpiId,
  onUpdateJobStatus,
  onDeliverJob,
  onOpenAllRepairs,
  isExpanded,
  onToggleExpand,
  containerRef
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | Exclude<RepairJobStatus, 'Delivered' | 'Cancelled'>>('all');
  const [waLang, setWaLang] = useState<ReceiptLanguage>(() => {
    try {
      return localStorage.getItem('shivaji_receipt_lang') === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });
  const handleWaLangChange = (lang: ReceiptLanguage) => {
    setWaLang(lang);
    try {
      localStorage.setItem('shivaji_receipt_lang', lang);
    } catch {
      // ignore storage errors
    }
  };
  const todayKey = useMemo(() => getLocalTodayKey(), []);

  const activeJobs = useMemo(() => {
    const list = repairJobs.filter(
      (j) => j.status !== 'Delivered' && j.status !== 'Cancelled'
    );
    const priority: Record<string, number> = {
      Ready: 0,
      Pending: 1,
      'In Progress': 2,
      'Waiting Parts': 3
    };
    return [...list].sort((a, b) => {
      const aOver = isJobOverdue(a, todayKey) ? 0 : 1;
      const bOver = isJobOverdue(b, todayKey) ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      const pa = priority[a.status] ?? 4;
      const pb = priority[b.status] ?? 4;
      if (pa !== pb) return pa - pb;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [repairJobs, todayKey]);

  const counts = useMemo(() => {
    let pending = 0;
    let inProgress = 0;
    let waitingParts = 0;
    let ready = 0;
    let overdue = 0;
    for (const j of activeJobs) {
      if (j.status === 'Pending') pending++;
      else if (j.status === 'In Progress') inProgress++;
      else if (j.status === 'Waiting Parts') waitingParts++;
      else if (j.status === 'Ready') ready++;
      if (isJobOverdue(j, todayKey)) overdue++;
    }
    return { pending, inProgress, waitingParts, ready, overdue };
  }, [activeJobs, todayKey]);

  const filteredJobs = useMemo(() => {
    if (statusFilter === 'all') return activeJobs;
    return activeJobs.filter((j) => j.status === statusFilter);
  }, [activeJobs, statusFilter]);

  if (activeJobs.length === 0) return null;

  const stripBorderClass =
    counts.overdue > 0
      ? 'border-rose-500/40'
      : counts.ready > 0
      ? 'border-emerald-500/35'
      : 'border-amber-500/35';

  const iconBoxClass =
    counts.overdue > 0
      ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
      : counts.ready > 0
      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
      : 'bg-amber-500/15 border-amber-500/30 text-amber-400';

  return (
    <div
      ref={containerRef}
      className={`bg-white dark:bg-[#111827] border ${stripBorderClass} rounded-xl shadow-md transition-all scroll-mt-24`}
    >
      {/* COMPACT 1-LINE SUMMARY BAR */}
      <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex items-center flex-wrap gap-2 min-w-0 flex-1 text-left cursor-pointer group"
        >
          <div className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${iconBoxClass}`}>
            <Wrench size={12} />
          </div>

          <span className="font-display font-bold text-slate-900 dark:text-white text-xs tracking-tight shrink-0 group-hover:text-[#2DD4BF] transition-colors">
            Active Repairs ({activeJobs.length})
          </span>

          <div className="flex items-center flex-wrap gap-1.5 text-[10px] font-mono">
            {counts.pending > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300 font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                {counts.pending} Pending
              </span>
            )}
            {counts.inProgress > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-500/15 border border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300 font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                {counts.inProgress} Working
              </span>
            )}
            {counts.waitingParts > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-50 dark:bg-purple-500/15 border border-purple-200 dark:border-purple-500/35 text-purple-700 dark:text-purple-300 font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-purple-400" />
                {counts.waitingParts} Parts
              </span>
            )}
            {counts.ready > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {counts.ready} Ready
              </span>
            )}
            {counts.overdue > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 font-bold">
                <AlertCircle size={10} />
                {counts.overdue} Overdue
              </span>
            )}
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleExpand}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-[10px] font-mono font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
          >
            <span>{isExpanded ? 'Hide' : 'View Jobs'}</span>
            {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>

          <button
            type="button"
            onClick={onOpenAllRepairs}
            className="text-[10px] sm:text-[11px] font-semibold text-[#8AB4FF] hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            All Repairs →
          </button>
        </div>
      </div>

      {/* EXPANDED COMPACT JOB LIST */}
      {isExpanded && (
        <div className="px-3 pb-3 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          {/* Quick Status Filter Row */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'all', label: `All (${activeJobs.length})`, show: true },
                  { id: 'Pending', label: `Pending (${counts.pending})`, show: counts.pending > 0 },
                  { id: 'In Progress', label: `Working (${counts.inProgress})`, show: counts.inProgress > 0 },
                  { id: 'Waiting Parts', label: `Parts (${counts.waitingParts})`, show: counts.waitingParts > 0 },
                  { id: 'Ready', label: `Ready (${counts.ready})`, show: counts.ready > 0 }
                ] as const
              )
                .filter((tab) => tab.show)
                .map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
                      statusFilter === tab.id
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
            </div>
            <div className="inline-flex items-center gap-1.5">
              <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400">WA:</span>
              <div className="inline-flex items-center bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-md p-0.5">
                <button
                  type="button"
                  onClick={() => handleWaLangChange('en')}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold transition-colors cursor-pointer ${
                    waLang === 'en'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => handleWaLangChange('hi')}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold transition-colors cursor-pointer ${
                    waLang === 'hi'
                      ? 'bg-orange-500 text-[#0F1117]'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  हिंदी
                </button>
              </div>
            </div>
          </div>

          {/* Compact Job Cards Grid */}
          {filteredJobs.length === 0 ? (
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 py-3 text-center">
              Is status mein koi job nahi hai.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 max-h-[340px] overflow-y-auto pr-0.5">
              {filteredJobs.map((job) => {
                const bill = Math.round(Number(job.finalCost > 0 ? job.finalCost : job.estimatedCost) || 0);
                const adv = Math.round(Number(job.advancePaid) || 0);
                const bal = Math.max(0, bill - adv);
                const overdue = isJobOverdue(job, todayKey);
                const meta =
                  STATUS_BADGE_MAP[job.status as Exclude<RepairJobStatus, 'Delivered' | 'Cancelled'>] ||
                  STATUS_BADGE_MAP.Pending;

                const cleanPhone = (job.customerPhone || '').replace(/\D/g, '');
                const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
                const waMsg = buildRepairStatusWhatsAppMessage(job, shopProfile, shopUpiId, waLang);

                return (
                  <div
                    key={job.id}
                    className={`bg-slate-100/80 dark:bg-[#090D16] border rounded-xl p-2.5 flex flex-col justify-between gap-2 transition-colors ${
                      overdue
                        ? 'border-rose-200 dark:border-rose-500/35 hover:border-rose-400/60'
                        : job.status === 'Ready'
                        ? 'border-emerald-200 dark:border-emerald-500/35 hover:border-emerald-400/50'
                        : 'border-slate-200 dark:border-slate-800 hover:border-[#343c54]'
                    }`}
                  >
                    <div className="space-y-1">
                      {/* Row 1: Token + Name + Status + Balance */}
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[10px] font-bold text-[#8AB4FF] bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 px-1.5 py-0.5 rounded shrink-0">
                            {job.jobToken}
                          </span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{job.customerName}</span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${meta.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.label}
                        </span>
                      </div>

                      {/* Row 2: Device + Balance */}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-800 dark:text-slate-100 font-semibold truncate">
                          {job.deviceBrand} {job.deviceModel}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300 tabular-nums shrink-0">
                          ₹{bal.toLocaleString('en-IN')}
                          {adv > 0 && <span className="text-[9px] text-slate-500 dark:text-slate-400 font-normal"> bal</span>}
                        </span>
                      </div>

                      {/* Row 3: Problem + Due Date / Overdue */}
                      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="truncate">{job.problemDescription}</span>
                        {job.expectedDeliveryDate && (
                          <span
                            className={`inline-flex items-center gap-0.5 font-mono text-[9px] shrink-0 ${
                              overdue ? 'text-rose-700 dark:text-rose-400 font-bold' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Clock size={9} />
                            {overdue ? 'Overdue' : formatShortDate(job.expectedDeliveryDate)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row 4: Quick Actions */}
                    <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                      {job.status === 'Ready' ? (
                        <button
                          type="button"
                          onClick={() => onDeliverJob(job)}
                          className="flex-1 py-1 px-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-[10.5px] transition-colors cursor-pointer"
                        >
                          Deliver &amp; Bill
                        </button>
                      ) : (
                        <>
                          {job.status === 'Pending' && onUpdateJobStatus && (
                            <button
                              type="button"
                              onClick={() => onUpdateJobStatus(job.id, 'In Progress')}
                              className="flex-1 py-1 px-2 rounded-lg bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 dark:hover:bg-sky-500/25 border border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-300 font-bold text-[10px] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                              title="Mark job as In Progress"
                            >
                              <Play size={10} />
                              Start
                            </button>
                          )}
                          {onUpdateJobStatus && (
                            <button
                              type="button"
                              onClick={() => onUpdateJobStatus(job.id, 'Ready')}
                              className="flex-1 py-1 px-2 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-bold text-[10px] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                              title="Mark job Ready for customer pickup"
                            >
                              <CheckCircle2 size={11} />
                              Mark Ready
                            </button>
                          )}
                        </>
                      )}

                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.preventDefault();
                            openSafeUrl(`https://wa.me/${waPhone}?text=${encodeURIComponent(waMsg)}`);
                          }}
                          title={job.status === 'Ready' ? 'Send WhatsApp Ready Alert' : 'Send WhatsApp Status Update'}
                          className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-400 transition-colors shrink-0"
                        >
                          <MessageCircle size={13} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
