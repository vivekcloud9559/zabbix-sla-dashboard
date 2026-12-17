import React, { useEffect, useState } from 'react';
import { Calendar, Search, Download, Clock, ShieldAlert } from 'lucide-react';
import { apiFetch, isSessionExpiredError } from '../utils/api';

interface ExcludedDowntimesProps {
  selectedServerId?: string;
}

export const ExcludedDowntimes: React.FC<ExcludedDowntimesProps> = ({ selectedServerId }) => {
  const [downtimes, setDowntimes] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchDowntimes = async () => {
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (selectedServerId) params.append('server_id', selectedServerId);

      const data = await apiFetch(`/api/excluded-downtimes?${params.toString()}`);
      setDowntimes(data.excluded_downtimes || []);
    } catch (err) {
      if (isSessionExpiredError(err)) return;
      console.error('Failed to fetch excluded downtimes', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDowntimes();
  }, [search, selectedServerId]);

  const triggerExport = (format: 'excel' | 'csv') => {
    const token = localStorage.getItem('sla_token');
    const params = new URLSearchParams();
    params.append('type', 'excluded_downtimes');
    params.append('token', token || '');
    if (selectedServerId) params.append('server_id', selectedServerId);
    if (search) params.append('search', search);
    const a = document.createElement('a');
    a.href = `/api/export/${format}?${params.toString()}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleExportExcel = () => triggerExport('excel');
  const handleExportCsv = () => triggerExport('csv');

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Planned & Excluded Downtimes</h1>
          <p className="text-sm text-slate-400 mt-1">Scheduled maintenance windows and approved excluded downtimes applied to Zabbix SLA calculations</p>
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

      {/* Search Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center gap-4">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by SLA name, service, or maintenance reason..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-5 py-4">SLA Name / Service</th>
                <th className="px-5 py-4">Maintenance Reason</th>
                <th className="px-5 py-4">Start Time (UTC)</th>
                <th className="px-5 py-4">End Time (UTC)</th>
                <th className="px-5 py-4">Duration</th>
                <th className="px-5 py-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {downtimes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                    No excluded downtimes found matching search.
                  </td>
                </tr>
              ) : (
                downtimes.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-4">
                      <div className="font-semibold text-white">{item.sla_name}</div>
                      <div className="text-xs text-indigo-400 mt-0.5">{item.service_name}</div>
                    </td>
                    <td className="px-5 py-4 text-slate-200">{item.reason}</td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-400">{item.start_time}</td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-400">{item.end_time}</td>
                    <td className="px-5 py-4 font-mono text-xs font-semibold text-emerald-400">{item.duration}</td>
                    <td className="px-5 py-4">
                      <span className="px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 rounded-full text-xs font-semibold">
                        {item.status}
                      </span>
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
