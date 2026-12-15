import React, { useEffect, useState } from 'react';
import { ShieldAlert, Search, Download, ExternalLink, Filter, CheckCircle2, AlertTriangle, Calendar } from 'lucide-react';
import { SlaItem } from '../types';
import { apiFetch } from '../utils/api';

interface SlaReportsProps {
  onSelectSlaForMapping: (slaId: string) => void;
}

export const SlaReports: React.FC<SlaReportsProps> = ({ onSelectSlaForMapping }) => {
  const [slas, setSlas] = useState<SlaItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [periodFilter, setPeriodFilter] = useState('last_30_days');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchSlas = async () => {
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (statusFilter !== 'All') params.append('status', statusFilter);
      params.append('period', periodFilter);
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);

      const data = await apiFetch(`/api/slas?${params.toString()}`);
      setSlas(data.slas);
    } catch (err) {
      console.error('Failed to fetch SLAs', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSlas();
  }, [search, statusFilter, periodFilter, startDate, endDate]);

  const handleExportExcel = () => {
    const token = localStorage.getItem('sla_token');
    window.open(`/api/export/excel?type=sla&token=${token}`, '_blank');
  };

  const handleExportCsv = () => {
    const token = localStorage.getItem('sla_token');
    window.open(`/api/export/csv?type=sla&token=${token}`, '_blank');
  };

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">SLA Reports & SLI Compliance</h1>
          <p className="text-sm text-slate-400 mt-1">Official Zabbix service level agreements, uptimes, downtimes, and error budgets</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleExportExcel}
            className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-indigo-400" />
            <span>Export Excel</span>
          </button>
          <button
            onClick={handleExportCsv}
            className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by SLA name or service..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1">Status Filter</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="All" className="bg-slate-900">All Status</option>
              <option value="Met" className="bg-slate-900">Met</option>
              <option value="Breached" className="bg-slate-900">Breached</option>
            </select>
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1">Reporting Period</span>
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="last_30_days" className="bg-slate-900">Last 30 Days</option>
              <option value="current_month" className="bg-slate-900">Current Month</option>
              <option value="last_7_days" className="bg-slate-900">Last 7 Days</option>
              <option value="custom" className="bg-slate-900">Custom Date Range</option>
            </select>
          </div>

          {periodFilter === 'custom' && (
            <>
              <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1">Start Date</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-transparent text-white text-xs font-medium focus:outline-none"
                />
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1">End Date</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-transparent text-white text-xs font-medium focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* SLA Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-5 py-4">SLA Name / Service</th>
                <th className="px-5 py-4">Reporting Period</th>
                <th className="px-5 py-4">Target (SLO)</th>
                <th className="px-5 py-4">Achieved (SLI)</th>
                <th className="px-5 py-4">Uptime / Downtime</th>
                <th className="px-5 py-4">Error Budget</th>
                <th className="px-5 py-4">Status</th>
                <th className="px-5 py-4 text-right">Source Mapping</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {slas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-slate-500">
                    No SLA reports found matching the selected filters.
                  </td>
                </tr>
              ) : (
                slas.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-4">
                      <div className="font-semibold text-white">{s.name}</div>
                      <div className="text-xs text-indigo-400 mt-0.5">{s.service_name}</div>
                    </td>
                    <td className="px-5 py-4 text-slate-400 text-xs">{s.period}</td>
                    <td className="px-5 py-4 font-mono tabular-nums text-white font-medium">{s.target_sli}%</td>
                    <td className="px-5 py-4 font-mono tabular-nums text-white font-semibold">{s.achieved_sli}%</td>
                    <td className="px-5 py-4 font-mono text-xs">
                      <div className="text-emerald-400">{s.uptime}</div>
                      <div className="text-rose-400 mt-0.5">Down: {s.downtime}</div>
                    </td>
                    <td className="px-5 py-4 font-mono tabular-nums text-slate-300">{s.error_budget}</td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                        s.status === 'Met' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' :
                        'bg-rose-500/10 text-rose-400 border border-rose-500/25'
                      }`}>
                        {s.status === 'Met' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                        <span>{s.status}</span>
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        onClick={() => onSelectSlaForMapping(s.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-400 border border-indigo-500/30 rounded-xl text-xs font-medium transition-colors"
                      >
                        <span>View Source</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
