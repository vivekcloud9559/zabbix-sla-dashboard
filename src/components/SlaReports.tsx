import React, { useEffect, useState, useCallback } from 'react';
import { ShieldAlert, Search, Download, ExternalLink, Filter, CheckCircle2, AlertTriangle, AlertCircle, Calendar, Server, Loader2 } from 'lucide-react';
import { SlaItem, ZabbixServerOption } from '../types';
import { apiFetch, isSessionExpiredError } from '../utils/api';

interface SlaReportsProps {
  onSelectSlaForMapping: (slaId: string) => void;
  onNavigate?: (tab: string) => void;
  selectedServerId?: string;
  onSelectServer?: (serverId: string) => void;
  availableServers?: ZabbixServerOption[];
}

export const SlaReports: React.FC<SlaReportsProps> = ({
  onSelectSlaForMapping,
  onNavigate,
  selectedServerId,
  onSelectServer,
  availableServers = []
}) => {
  const [slas, setSlas] = useState<SlaItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [periodFilter, setPeriodFilter] = useState('last_30_days');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [isLive, setIsLive] = useState(false);
  const [zabbixError, setZabbixError] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);

  const fetchSlas = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      if (search) params.append('search', search);
      if (statusFilter !== 'All') params.append('status', statusFilter);
      params.append('period', periodFilter);
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);

      const data = await apiFetch(`/api/slas?${params.toString()}`);
      setSlas(data.slas || []);
      setIsLive(!!data.is_live);
      setZabbixError(data.error || null);
      setServerUrl(data.server_url || null);
    } catch (err: any) {
      if (isSessionExpiredError(err)) return;
      console.error('Failed to fetch SLAs', err);
      setZabbixError(err.message || 'Failed to query SLAs');
    } finally {
      setLoading(false);
    }
  }, [selectedServerId, search, statusFilter, periodFilter, startDate, endDate]);

  useEffect(() => {
    fetchSlas();
  }, [fetchSlas]);

  const triggerExport = (format: 'excel' | 'csv') => {
    const token = localStorage.getItem('sla_token');
    const params = new URLSearchParams();
    params.append('type', 'sla');
    params.append('token', token || '');
    if (selectedServerId) params.append('server_id', selectedServerId);
    if (search.trim()) params.append('search', search.trim());
    if (statusFilter !== 'All') params.append('status', statusFilter);
    if (periodFilter) params.append('period', periodFilter);
    if (periodFilter === 'custom') {
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);
    }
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

  const activeServerMeta = availableServers.find(s => s.id === selectedServerId) || availableServers[0];

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-white">SLA Reports & SLI Compliance</h1>
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live Zabbix Stream
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                Demonstration Mode
              </span>
            )}
          </div>
          <p className="text-sm text-slate-400 mt-1">Official Zabbix service level agreements, uptimes, downtimes, and error budgets</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Zabbix Server Selector */}
          <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 shadow-sm">
            <Server className="w-4 h-4 text-indigo-400 shrink-0" />
            <div className="flex flex-col">
              <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold leading-tight">
                Zabbix Server
              </span>
              <select
                value={selectedServerId || activeServerMeta?.id || ''}
                onChange={(e) => onSelectServer && onSelectServer(e.target.value)}
                className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer pr-1"
              >
                {availableServers.map((server) => (
                  <option key={server.id} value={server.id} className="bg-slate-900 text-white">
                    {server.name} {server.is_demo ? '(Demo)' : '(Live)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            onClick={handleExportExcel}
            className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-indigo-400" />
            <span>Export Excel</span>
          </button>
          <button
            onClick={handleExportCsv}
            className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Connection Status Banner */}
      {zabbixError ? (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-300">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-rose-200">Failed to query SLAs from Zabbix</div>
              <div className="text-xs text-rose-300/80 mt-0.5 font-mono">{zabbixError}</div>
              <div className="text-[11px] text-slate-400 mt-1">Verify that your Zabbix API token has read access to Services and SLAs.</div>
            </div>
          </div>
          {onNavigate && (
            <button
              onClick={() => onNavigate('settings')}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold shrink-0 transition-colors"
            >
              Open Settings
            </button>
          )}
        </div>
      ) : !isLive ? (
        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-300">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-amber-200">Demo Mode: Sample SLAs Displayed</div>
              <div className="text-xs text-amber-300/80 mt-0.5">Connect your on-premises Zabbix instance in Settings to view actual production SLI metrics.</div>
            </div>
          </div>
          {onNavigate && (
            <button
              onClick={() => onNavigate('settings')}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold shrink-0 transition-colors"
            >
              Connect Server
            </button>
          )}
        </div>
      ) : slas.length === 0 ? (
        <div className="p-4 bg-blue-500/10 border border-blue-500/30 rounded-2xl flex items-start gap-3 text-blue-300">
          <AlertCircle className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-sm text-blue-200">Connected to Zabbix ({serverUrl}) - No Formal SLAs Found</div>
            <div className="text-xs text-blue-300/80 mt-0.5">
              Your Zabbix server is connected, but has no SLAs defined under <strong>Services &gt; SLA</strong>.
              To calculate SLI compliance, create an SLA in Zabbix or assign SLA service tags to your monitored services.
            </div>
          </div>
        </div>
      ) : null}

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
                  className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
                />
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1">End Date</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* SLA Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-white">Service Level Agreements</h3>
            <span className="text-xs text-slate-400 font-mono bg-slate-800 px-2 py-0.5 rounded-full">
              {slas.length} {slas.length === 1 ? 'SLA' : 'SLAs'}
            </span>
          </div>

          {loading && (
            <div className="flex items-center gap-2 text-xs text-indigo-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Querying Zabbix...</span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-5 py-4">SLA Name / Service</th>
                <th className="px-5 py-4">Target SLI</th>
                <th className="px-5 py-4">Achieved SLI</th>
                <th className="px-5 py-4">Uptime / Downtime</th>
                <th className="px-5 py-4">Error Budget</th>
                <th className="px-5 py-4">Compliance Status</th>
                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {loading && slas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-400 mx-auto mb-2" />
                    Fetching SLAs from {activeServerMeta?.name || 'Zabbix'}...
                  </td>
                </tr>
              ) : slas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    No SLA records found matching the current search criteria.
                  </td>
                </tr>
              ) : (
                slas.map((sla) => (
                  <tr key={sla.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-4">
                      <div className="font-semibold text-white">{sla.name}</div>
                      <div className="text-xs text-indigo-400 mt-0.5">{sla.service_name}</div>
                    </td>
                    <td className="px-5 py-4 font-mono font-medium text-slate-200">{sla.target_sli}%</td>
                    <td className="px-5 py-4 font-mono font-bold">
                      <span className={sla.achieved_sli >= sla.target_sli ? 'text-emerald-400' : 'text-rose-400'}>
                        {sla.achieved_sli}%
                      </span>
                    </td>
                    <td className="px-5 py-4 font-mono text-xs">
                      <div className="text-emerald-400">Up: {sla.uptime}</div>
                      <div className="text-rose-400 mt-0.5">Down: {sla.downtime}</div>
                    </td>
                    <td className="px-5 py-4 font-mono text-xs">
                      <span className={sla.error_budget.startsWith('-') ? 'text-rose-400 font-bold' : 'text-slate-300'}>
                        {sla.error_budget}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                        sla.status === 'Met'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25'
                          : 'bg-rose-500/10 text-rose-400 border border-rose-500/25'
                      }`}>
                        {sla.status === 'Met' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                        {sla.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        onClick={() => onSelectSlaForMapping(sla.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-indigo-400 hover:text-indigo-300 rounded-xl text-xs font-semibold transition-colors"
                      >
                        <span>Inspect Mapping</span>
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
