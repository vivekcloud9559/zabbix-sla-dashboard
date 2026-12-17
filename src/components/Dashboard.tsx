import React, { useEffect, useState } from 'react';
import { ShieldAlert, Activity, CheckCircle2, AlertTriangle, AlertCircle, Server, Cpu, Calendar, TrendingUp } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, BarChart, Bar } from 'recharts';
import { apiFetch, isSessionExpiredError } from '../utils/api';

interface DashboardProps {
  onNavigate?: (tab: string) => void;
  selectedServerId?: string;
}

export const Dashboard: React.FC<DashboardProps> = ({ onNavigate, selectedServerId }) => {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [periodFilter, setPeriodFilter] = useState('last_30_days');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  useEffect(() => {
    const fetchStats = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (selectedServerId) params.append('server_id', selectedServerId);
        if (periodFilter) params.append('period', periodFilter);
        if (startDate) params.append('start_date', startDate);
        if (endDate) params.append('end_date', endDate);
        const data = await apiFetch(`/api/dashboard/stats?${params.toString()}`);
        setStats(data);
      } catch (err) {
        if (isSessionExpiredError(err)) return;
        console.error('Failed to fetch dashboard stats', err);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, [selectedServerId, periodFilter, startDate, endDate]);

  if (loading || !stats) {
    return (
      <div className="p-8 flex items-center justify-center h-full text-slate-400 text-sm">
        Loading analytics dashboard...
      </div>
    );
  }

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">SLA & Monitoring Dashboard</h1>
          <p className="text-sm text-slate-400 mt-1">
            Real-time Zabbix SLA compliance and availability telemetry (Reporting Period:{' '}
            {periodFilter === 'last_7_days' ? 'Last 7 Days' :
             periodFilter === 'current_month' ? 'Current Month' :
             periodFilter === 'custom' ? `Custom Range (${startDate || 'Start'} to ${endDate || 'End'})` :
             'Last 30 Days'})
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 flex flex-col">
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
              <div className="bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 flex flex-col">
                <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1">Start Date</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
                />
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 flex flex-col">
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

      {/* Connection Status Banners */}
      {stats.error ? (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-300">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-rose-200">Zabbix Server Connection Error</div>
              <div className="text-xs text-rose-300/80 mt-0.5 font-mono">{stats.error}</div>
              <div className="text-[11px] text-slate-400 mt-1">Make sure the URL is reachable, the API Token is valid, and self-signed TLS certificates are permitted in Settings.</div>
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
      ) : !stats.is_live ? (
        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-300">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-amber-200">Demo Mode Active (Sample Metrics)</div>
              <div className="text-xs text-amber-300/80 mt-0.5">
                You are currently viewing demonstration data. No live Zabbix server is connected yet.
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Configure your on-premises Zabbix JSON-RPC API endpoint in Settings, or pass ZABBIX_URL and ZABBIX_API_TOKEN in docker-compose.yml.
              </div>
            </div>
          </div>
          {onNavigate && (
            <button
              onClick={() => onNavigate('settings')}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold shrink-0 transition-colors"
            >
              Connect Zabbix Server
            </button>
          )}
        </div>
      ) : (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/25 rounded-xl flex items-center justify-between text-xs text-emerald-300">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Live Zabbix Stream: Connected to <strong className="text-white font-mono">{stats.server_url || 'Active Server'}</strong></span>
          </div>
          <span className="text-[11px] text-emerald-400/80 font-medium">Telemetry Synchronized</span>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-5">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total SLAs</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center text-indigo-400">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">{stats.total_slas}</div>
          <div className="text-[11px] text-emerald-400 mt-1 flex items-center gap-1">
            <span>Active monitoring</span>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Monitored Services</span>
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/25 flex items-center justify-center text-blue-400">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">{stats.total_services}</div>
          <div className="text-[11px] text-slate-400 mt-1">Zabbix service tree</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">SLAs Meeting Target</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">{stats.slas_met}</div>
          <div className="text-[11px] text-slate-400 mt-1">Meeting SLO targets</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">SLAs Breached</span>
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-center text-rose-400">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-rose-400">{stats.slas_breached}</div>
          <div className="text-[11px] text-rose-400/90 mt-1">Action required</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Monitored Hosts</span>
            <div className="w-8 h-8 rounded-xl bg-purple-500/10 border border-purple-500/25 flex items-center justify-center text-purple-400">
              <Server className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">{stats.total_hosts}</div>
          <div className="text-[11px] text-slate-400 mt-1">Active nodes</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Monitored Triggers</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400">
              <Cpu className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">{stats.total_triggers}</div>
          <div className="text-[11px] text-slate-400 mt-1">Zabbix triggers</div>
        </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-base font-bold text-white">SLA Compliance Trend</h3>
              <p className="text-xs text-slate-400 mt-0.5">Overall compliance percentage over the last 30 days</p>
            </div>
            <TrendingUp className="w-5 h-5 text-indigo-400" />
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.compliance_trend}>
                <defs>
                  <linearGradient id="complianceColor" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={12} tickLine={false} />
                <YAxis stroke="#94a3b8" fontSize={12} domain={[99, 100]} tickLine={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', color: '#fff' }}
                />
                <Area type="monotone" dataKey="compliance" stroke="#6366f1" strokeWidth={2} fillOpacity={1} fill="url(#complianceColor)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-base font-bold text-white">Services with Maximum Downtime</h3>
              <p className="text-xs text-slate-400 mt-0.5">Accumulated downtime minutes per service (Last 30 Days)</p>
            </div>
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.downtime_services} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" horizontal={false} />
                <XAxis type="number" stroke="#94a3b8" fontSize={12} tickLine={false} />
                <YAxis dataKey="name" type="category" stroke="#94a3b8" fontSize={11} width={150} tickLine={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', color: '#fff' }}
                />
                <Bar dataKey="downtimeMinutes" fill="#f59e0b" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Outages Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm">
        <h3 className="text-base font-bold text-white mb-4">Recent Outages & Trigger Events</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/60 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Service</th>
                <th className="px-4 py-3">Trigger Event</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3">Outage Duration</th>
                <th className="px-4 py-3">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {stats.recent_outages.map((o: any) => (
                <tr key={o.id} className="hover:bg-slate-800/40 transition-colors">
                  <td className="px-4 py-3.5 font-semibold text-white">{o.service}</td>
                  <td className="px-4 py-3.5 text-slate-300">{o.trigger}</td>
                  <td className="px-4 py-3.5">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                      o.severity === 'Disaster' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                      o.severity === 'High' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                      'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                    }`}>
                      {o.severity}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 font-mono tabular-nums text-slate-300">{o.duration}</td>
                  <td className="px-4 py-3.5 text-slate-400 text-xs">{o.time}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
