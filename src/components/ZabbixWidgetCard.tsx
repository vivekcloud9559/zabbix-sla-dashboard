import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import {
  AlertCircle,
  CheckCircle2,
  Clock as ClockIcon,
  ExternalLink,
  Server,
  ShieldAlert,
  Activity,
  Info,
  Gauge as GaugeIcon,
  Layers
} from 'lucide-react';
import { HydratedZabbixWidget } from '../types';

interface ZabbixWidgetCardProps {
  widget: HydratedZabbixWidget;
  frontendDashboardUrl?: string | null;
}

const SEVERITY_STYLES: Record<number, { bg: string; text: string; border: string; bar: string }> = {
  5: { bg: 'bg-rose-500/15', text: 'text-rose-400', border: 'border-rose-500/35', bar: 'bg-rose-500' },
  4: { bg: 'bg-orange-500/15', text: 'text-orange-400', border: 'border-orange-500/35', bar: 'bg-orange-500' },
  3: { bg: 'bg-amber-500/15', text: 'text-amber-400', border: 'border-amber-500/35', bar: 'bg-amber-500' },
  2: { bg: 'bg-yellow-500/15', text: 'text-yellow-300', border: 'border-yellow-500/35', bar: 'bg-yellow-400' },
  1: { bg: 'bg-sky-500/15', text: 'text-sky-400', border: 'border-sky-500/35', bar: 'bg-sky-500' },
  0: { bg: 'bg-slate-700/30', text: 'text-slate-300', border: 'border-slate-600/40', bar: 'bg-slate-500' }
};

function isSafeExternalUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const LiveClockBody: React.FC<{ timezone?: string }> = ({ timezone }) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  let timeStr = now.toLocaleTimeString();
  let dateStr = now.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
  let resolvedTz = timezone && timezone !== 'local' ? timezone : Intl.DateTimeFormat().resolvedOptions().timeZone;

  try {
    if (timezone && timezone !== 'local') {
      timeStr = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(now);
      dateStr = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      }).format(now);
    }
  } catch {
    resolvedTz = 'UTC';
  }

  return (
    <div className="h-full flex flex-col items-center justify-center text-center py-4">
      <div className="text-3xl font-bold font-mono tabular-nums text-white tracking-wider">{timeStr}</div>
      <div className="text-xs text-slate-400 mt-1.5">{dateStr}</div>
      <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-800/80 text-[11px] font-mono text-indigo-300">
        <ClockIcon className="w-3 h-3" />
        <span>{resolvedTz}</span>
      </div>
    </div>
  );
};

export const ZabbixWidgetCard: React.FC<ZabbixWidgetCardProps> = ({ widget, frontendDashboardUrl }) => {
  const renderBody = () => {
    if (widget.status === 'error') {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center p-4 text-rose-300">
          <AlertCircle className="w-6 h-6 text-rose-400 mb-2" />
          <div className="text-xs font-semibold">Widget Query Error</div>
          <div className="text-[11px] text-rose-300/80 mt-1 font-mono max-w-sm break-words">
            {widget.error || 'Failed to load data from Zabbix'}
          </div>
        </div>
      );
    }

    if (widget.status === 'empty') {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-400">
          <Info className="w-5 h-5 text-slate-500 mb-1.5" />
          <div className="text-xs">{widget.data?.message || 'No data available for this widget.'}</div>
        </div>
      );
    }

    if (widget.status === 'unsupported') {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2">
          <Layers className="w-6 h-6 text-slate-500" />
          <div className="text-xs text-slate-300 font-medium">
            Zabbix <span className="font-mono text-indigo-300">{widget.type}</span> widget
          </div>
          <p className="text-[11px] text-slate-400 max-w-xs">
            {widget.data?.message}
          </p>
          {isSafeExternalUrl(frontendDashboardUrl) && (
            <a
              href={frontendDashboardUrl!}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-medium mt-1"
            >
              <span>View in Zabbix Frontend</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      );
    }

    const data = widget.data || {};

    switch (widget.type) {
      case 'clock':
        return <LiveClockBody timezone={data.tzone} />;

      case 'systeminfo':
        return (
          <div className="grid grid-cols-2 gap-2.5 h-full content-center">
            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Monitored Hosts</div>
              <div className="text-xl font-bold font-mono text-white mt-1">
                {Number(data.monitored_hosts || 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Active Problems</div>
              <div className={`text-xl font-bold font-mono mt-1 ${Number(data.active_problems) > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {Number(data.active_problems || 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Enabled Triggers</div>
              <div className="text-xl font-bold font-mono text-indigo-300 mt-1">
                {Number(data.enabled_triggers || 0).toLocaleString()}
              </div>
            </div>
            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Monitored Items</div>
              <div className="text-xl font-bold font-mono text-cyan-300 mt-1">
                {Number(data.monitored_items || 0).toLocaleString()}
              </div>
            </div>
            <div className="col-span-2 flex items-center justify-between px-3 py-1.5 bg-slate-950/40 rounded-lg text-[11px] text-slate-400 font-mono">
              <span className="truncate">{data.server_name || 'Zabbix Server'}</span>
              <span className="text-emerald-400 shrink-0">v{data.zabbix_version}</span>
            </div>
          </div>
        );

      case 'hostavail': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        return (
          <div className="space-y-3 h-full flex flex-col justify-center">
            {rows.map((r: any) => (
              <div key={r.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">{r.label}</span>
                  <span className="text-[11px] font-mono text-slate-400">Total: {r.total}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/25">
                    <div className="text-base font-bold text-emerald-400">{r.available}</div>
                    <div className="text-[10px] text-emerald-300/80">Available</div>
                  </div>
                  <div className="py-2 rounded-lg bg-rose-500/15 border border-rose-500/25">
                    <div className="text-base font-bold text-rose-400">{r.unavailable}</div>
                    <div className="text-[10px] text-rose-300/80">Not avail</div>
                  </div>
                  <div className="py-2 rounded-lg bg-slate-800/80 border border-slate-700/60">
                    <div className="text-base font-bold text-slate-300">{r.unknown}</div>
                    <div className="text-[10px] text-slate-400">Unknown</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        );
      }

      case 'problemsbysv': {
        const severities = Array.isArray(data.severities) ? data.severities : [];
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 h-full content-center">
            {severities.map((s: any) => {
              const st = SEVERITY_STYLES[s.level] || SEVERITY_STYLES[0];
              return (
                <div
                  key={s.level}
                  className={`p-2.5 rounded-xl border ${st.bg} ${st.border} flex flex-col justify-between`}
                >
                  <span className={`text-[10px] font-semibold uppercase tracking-wider truncate ${st.text}`}>
                    {s.label}
                  </span>
                  <span className="text-2xl font-bold font-mono text-white mt-1">{s.count}</span>
                </div>
              );
            })}
          </div>
        );
      }

      case 'problems': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        if (rows.length === 0) {
          return (
            <div className="h-full flex flex-col items-center justify-center text-emerald-400 py-6">
              <CheckCircle2 className="w-7 h-7 mb-1.5" />
              <div className="text-xs font-semibold">No active problems</div>
            </div>
          );
        }
        return (
          <div className="overflow-auto max-h-72 -mx-1 px-1">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                <tr>
                  <th className="py-1.5 pr-2">Severity</th>
                  <th className="py-1.5 pr-2">Host</th>
                  <th className="py-1.5 pr-2">Problem</th>
                  <th className="py-1.5 text-right">Age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((p: any) => {
                  const st = SEVERITY_STYLES[p.severity_level] || SEVERITY_STYLES[0];
                  return (
                    <tr key={p.eventid} className="hover:bg-slate-800/30">
                      <td className="py-2 pr-2 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${st.bg} ${st.text} ${st.border}`}>
                          {p.severity}
                        </span>
                      </td>
                      <td className="py-2 pr-2 font-medium text-white whitespace-nowrap">{p.host}</td>
                      <td className="py-2 pr-2 text-slate-300 max-w-[240px] truncate" title={p.name}>
                        {p.name}
                      </td>
                      <td className="py-2 text-right font-mono text-slate-400 whitespace-nowrap">{p.age}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      }

      case 'problemhosts': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        return (
          <div className="overflow-auto max-h-64">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                <tr>
                  <th className="py-1.5 pr-2">Host Group</th>
                  <th className="py-1.5 pr-2 text-right">OK</th>
                  <th className="py-1.5 text-right">With Problems</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((r: any) => (
                  <tr key={r.groupid}>
                    <td className="py-2 pr-2 text-white font-medium truncate max-w-[180px]" title={r.group}>{r.group}</td>
                    <td className="py-2 pr-2 text-right font-mono text-emerald-400">{r.ok_hosts}</td>
                    <td className={`py-2 text-right font-mono font-semibold ${r.problem_hosts > 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                      {r.problem_hosts}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case 'item':
      case 'itemvalue':
      case 'gauge': {
        const isGauge = widget.type === 'gauge';
        const numVal = typeof data.numeric_value === 'number' ? data.numeric_value : null;
        const min = typeof data.min === 'number' ? data.min : 0;
        const max = typeof data.max === 'number' && data.max > min ? data.max : 100;
        const pct = numVal !== null ? Math.min(100, Math.max(0, ((numVal - min) / (max - min)) * 100)) : 0;
        const spark = Array.isArray(data.sparkline) ? data.sparkline : [];

        return (
          <div className="h-full flex flex-col justify-between gap-2">
            <div>
              <div className="text-[11px] text-indigo-400 font-medium truncate">{data.host_name}</div>
              <div className="text-xs text-slate-400 truncate" title={data.item_name}>{data.item_name}</div>
            </div>

            <div className="flex items-end justify-between gap-3 my-1">
              <div className="text-3xl font-bold font-mono tabular-nums text-white tracking-tight">
                {data.formatted_value}
              </div>
              {isGauge && (
                <div className="flex items-center gap-1 text-xs font-mono text-cyan-400">
                  <GaugeIcon className="w-4 h-4" />
                  <span>{pct.toFixed(0)}%</span>
                </div>
              )}
            </div>

            {isGauge ? (
              <div className="space-y-1">
                <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      pct >= 85 ? 'bg-rose-500' : pct >= 65 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-slate-500">
                  <span>{min}{data.units}</span>
                  <span>{max}{data.units}</span>
                </div>
              </div>
            ) : spark.length > 1 ? (
              <div className="h-16 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={spark}>
                    <Area type="monotone" dataKey="value" stroke="#6366f1" fill="#6366f1" fillOpacity={0.18} strokeWidth={2} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : null}

            <div className="text-[10px] text-slate-500 font-mono text-right">Updated {data.last_check}</div>
          </div>
        );
      }

      case 'svggraph':
      case 'graph':
      case 'graphprototype':
      case 'piechart': {
        const series = Array.isArray(data.series) ? data.series : [];
        const points = Array.isArray(data.points) ? data.points : [];

        if (data.chart_mode === 'pie') {
          const pieData = series
            .filter((s: any) => typeof s.lastValue === 'number' && s.lastValue >= 0)
            .map((s: any) => ({ name: s.label, value: s.lastValue, color: s.color, formatted: s.lastFormatted }));

          return (
            <div className="h-full flex flex-col gap-2">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={36} outerRadius={64} paddingAngle={2}>
                      {pieData.map((entry: any, idx: number) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #1e293b', borderRadius: '0.75rem', fontSize: '11px' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                {pieData.map((p: any, idx: number) => (
                  <div key={idx} className="flex items-center gap-1.5 text-slate-300 truncate max-w-full">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <span className="truncate">{p.name}</span>
                    <span className="font-mono text-white font-semibold">{p.formatted}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        return (
          <div className="h-full flex flex-col gap-2">
            {points.length > 0 ? (
              <div className="h-48 w-full flex-1 min-h-[160px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={points} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="time" stroke="#64748b" tick={{ fontSize: 10 }} minTickGap={24} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '0.75rem', fontSize: '11px', color: '#f8fafc' }}
                    />
                    {series.map((s: any) => (
                      <Area
                        key={s.key}
                        type="monotone"
                        dataKey={s.key}
                        name={s.label}
                        stroke={s.color}
                        fill={s.color}
                        fillOpacity={0.14}
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-8">
                No historical samples in this time window. Latest values shown below.
              </div>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 border-t border-slate-800/80 text-[11px]">
              {series.map((s: any) => (
                <div key={s.key} className="flex items-center gap-1.5 text-slate-300 max-w-full">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="truncate max-w-[200px]" title={s.label}>{s.label}</span>
                  <span className="font-mono font-semibold text-white">{s.lastFormatted}</span>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'slareport': {
        const isMet = data.status === 'Met';
        return (
          <div className="h-full flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-white">{data.sla_name}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Target SLO: {data.target_slo}%</div>
              </div>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                isMet
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
              }`}>
                {data.status}
              </span>
            </div>

            <div className={`text-3xl font-bold font-mono tabular-nums ${isMet ? 'text-emerald-400' : 'text-rose-400'}`}>
              {Number(data.achieved_sli ?? 0).toFixed(4)}%
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="p-2 bg-slate-950/70 border border-slate-800 rounded-lg">
                <div className="text-[10px] text-slate-400">Uptime</div>
                <div className="text-emerald-400 font-semibold mt-0.5">{data.uptime}</div>
              </div>
              <div className="p-2 bg-slate-950/70 border border-slate-800 rounded-lg">
                <div className="text-[10px] text-slate-400">Downtime</div>
                <div className="text-rose-400 font-semibold mt-0.5">{data.downtime}</div>
              </div>
            </div>
          </div>
        );
      }

      case 'tophosts': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        const maxVal = Math.max(1, ...rows.map((r: any) => Math.abs(Number(r.raw_value || 0))));
        return (
          <div className="space-y-2 overflow-auto max-h-64">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Metric: {data.metric_label}
            </div>
            {rows.map((r: any) => {
              const barPct = r.raw_value !== null ? Math.min(100, Math.max(4, (Math.abs(r.raw_value) / maxVal) * 100)) : 0;
              return (
                <div key={r.hostid} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white font-medium truncate max-w-[65%]" title={r.host}>{r.host}</span>
                    <span className="font-mono text-indigo-300 font-semibold">{r.formatted_value}</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${barPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        );
      }

      case 'honeycomb': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 overflow-auto max-h-64">
            {rows.map((r: any) => (
              <div key={r.hostid} className="p-2.5 bg-slate-950/80 border border-slate-800 rounded-xl text-center">
                <div className="text-[11px] font-medium text-slate-300 truncate" title={r.host}>{r.host}</div>
                <div className="text-sm font-bold font-mono text-emerald-400 mt-1">{r.formatted_value}</div>
              </div>
            ))}
          </div>
        );
      }

      case 'itemhistory':
      case 'plaintext': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        return (
          <div className="overflow-auto max-h-64">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                <tr>
                  <th className="py-1.5 pr-2">Host</th>
                  <th className="py-1.5 pr-2">Item</th>
                  <th className="py-1.5 text-right">Latest Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((r: any) => (
                  <tr key={r.itemid}>
                    <td className="py-2 pr-2 text-white font-medium whitespace-nowrap">{r.host}</td>
                    <td className="py-2 pr-2 text-slate-300 truncate max-w-[200px]" title={r.item_name}>{r.item_name}</td>
                    <td className="py-2 text-right font-mono text-indigo-300 whitespace-nowrap">{r.formatted_value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case 'toptriggers': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        return (
          <div className="overflow-auto max-h-64">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                <tr>
                  <th className="py-1.5 pr-2">Host</th>
                  <th className="py-1.5 pr-2">Trigger</th>
                  <th className="py-1.5 text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((r: any) => (
                  <tr key={r.triggerid}>
                    <td className="py-2 pr-2 text-white font-medium whitespace-nowrap">{r.host}</td>
                    <td className="py-2 pr-2 text-slate-300 truncate max-w-[220px]" title={r.description}>{r.description}</td>
                    <td className="py-2 text-right whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        r.state === 'PROBLEM' ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'
                      }`}>
                        {r.state}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case 'url':
        return (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-2">
            <ExternalLink className="w-6 h-6 text-indigo-400" />
            <div className="text-xs text-slate-300">External Resource Link</div>
            {isSafeExternalUrl(data.url) ? (
              <a
                href={data.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-mono text-indigo-400 hover:text-indigo-300 underline break-all max-w-full"
              >
                {data.url}
              </a>
            ) : (
              <span className="text-xs text-slate-500">No valid URL configured</span>
            )}
          </div>
        );

      default:
        return (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            Widget loaded ({widget.type})
          </div>
        );
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-sm h-full">
      <div className="px-4 py-2.5 border-b border-slate-800/90 flex items-center justify-between gap-2 bg-slate-950/40 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {widget.type === 'problems' || widget.type === 'problemsbysv' ? (
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          ) : widget.type === 'hostavail' || widget.type === 'systeminfo' ? (
            <Server className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          ) : (
            <Activity className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          )}
          <h3 className="text-xs font-semibold text-white truncate" title={widget.name}>
            {widget.name}
          </h3>
        </div>
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 shrink-0">
          {widget.type}
        </span>
      </div>
      <div className="p-4 flex-1 min-h-0 flex flex-col">
        {renderBody()}
      </div>
    </div>
  );
};
