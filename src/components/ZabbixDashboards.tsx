import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  LayoutGrid,
  Download,
  RefreshCw,
  Server,
  Trash2,
  Plus,
  Check,
  Search,
  ExternalLink,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Clock,
  Layers,
  X,
  Eye
} from 'lucide-react';
import {
  ZabbixServerOption,
  ZabbixDashboardSummary,
  ImportedZabbixDashboard,
  RenderedZabbixDashboard
} from '../types';
import { apiFetch, isSessionExpiredError } from '../utils/api';
import { ZabbixWidgetCard } from './ZabbixWidgetCard';

interface ZabbixDashboardsProps {
  selectedServerId?: string;
  onSelectServer?: (serverId: string) => void;
  availableServers?: ZabbixServerOption[];
  onNavigate?: (tab: string) => void;
}

const TIME_RANGES = [
  { id: '1h', label: 'Last 1h' },
  { id: '6h', label: 'Last 6h' },
  { id: '24h', label: 'Last 24h' },
  { id: '7d', label: 'Last 7d' },
  { id: '30d', label: 'Last 30d' }
];

export const ZabbixDashboards: React.FC<ZabbixDashboardsProps> = ({
  selectedServerId,
  onSelectServer,
  availableServers = [],
  onNavigate
}) => {
  const [catalog, setCatalog] = useState<ZabbixDashboardSummary[]>([]);
  const [imported, setImported] = useState<ImportedZabbixDashboard[]>([]);
  const [isLive, setIsLive] = useState<boolean | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  // Active viewed dashboard
  const [activeDashboardId, setActiveDashboardId] = useState<string>('');
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [timeRange, setTimeRange] = useState<string>('6h');
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(0);
  const [rendered, setRendered] = useState<RenderedZabbixDashboard | null>(null);
  const [loadingRender, setLoadingRender] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Import modal state
  const [showImportModal, setShowImportModal] = useState(false);
  const [modalSearch, setModalSearch] = useState('');
  const [selectedToImport, setSelectedToImport] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Responsive check for desktop grid placement vs stacked mobile layout
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Load Zabbix dashboard catalog + saved imported dashboards
  const fetchCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const qs = selectedServerId ? `?server_id=${encodeURIComponent(selectedServerId)}` : '';
      const data = await apiFetch(`/api/zabbix/dashboards${qs}`);
      const nextCatalog: ZabbixDashboardSummary[] = Array.isArray(data?.dashboards) ? data.dashboards : [];
      const nextImported: ImportedZabbixDashboard[] = Array.isArray(data?.imported) ? data.imported : [];

      setCatalog(nextCatalog);
      setImported(nextImported);
      setIsLive(typeof data?.is_live === 'boolean' ? data.is_live : null);

      setActiveDashboardId(prev => {
        if (prev && (nextImported.some(d => d.dashboardid === prev) || nextCatalog.some(d => d.dashboardid === prev))) {
          return prev;
        }
        return nextImported[0]?.dashboardid || '';
      });
    } catch (err: any) {
      if (isSessionExpiredError(err)) return;
      console.error('Failed to load Zabbix dashboards:', err);
      setCatalogError(err.message || 'Failed to fetch dashboards from Zabbix');
      setCatalog([]);
    } finally {
      setLoadingCatalog(false);
    }
  }, [selectedServerId]);

  useEffect(() => {
    setActiveDashboardId('');
    setActivePageIndex(0);
    setRendered(null);
    setRenderError(null);
    fetchCatalog();
  }, [selectedServerId, fetchCatalog]);

  // Fetch hydrated widget layout for active dashboard
  const fetchRenderedDashboard = useCallback(async (dashId: string, pageIdx: number, range: string) => {
    if (!dashId) {
      setRendered(null);
      return;
    }
    setLoadingRender(true);
    setRenderError(null);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      params.append('page_index', String(pageIdx));
      params.append('time_range', range);

      const data: RenderedZabbixDashboard = await apiFetch(
        `/api/zabbix/dashboards/${encodeURIComponent(dashId)}/render?${params.toString()}`
      );
      setRendered(data);
    } catch (err: any) {
      if (isSessionExpiredError(err)) return;
      console.error('Failed to render Zabbix dashboard:', err);
      setRenderError(err.message || 'Failed to render Zabbix dashboard widgets');
      setRendered(null);
    } finally {
      setLoadingRender(false);
    }
  }, [selectedServerId]);

  useEffect(() => {
    if (activeDashboardId) {
      fetchRenderedDashboard(activeDashboardId, activePageIndex, timeRange);
    } else {
      setRendered(null);
    }
  }, [activeDashboardId, activePageIndex, timeRange, fetchRenderedDashboard]);

  // Optional auto-refresh timer
  useEffect(() => {
    if (!autoRefreshSec || !activeDashboardId) return;
    const interval = setInterval(() => {
      fetchRenderedDashboard(activeDashboardId, activePageIndex, timeRange);
    }, autoRefreshSec * 1000);
    return () => clearInterval(interval);
  }, [autoRefreshSec, activeDashboardId, activePageIndex, timeRange, fetchRenderedDashboard]);

  const handleImportDashboards = async (dashboardIds: string[]) => {
    if (dashboardIds.length === 0) return;
    setImporting(true);
    setActionMessage(null);
    try {
      await apiFetch('/api/zabbix/dashboards/import', {
        method: 'POST',
        body: JSON.stringify({
          dashboardids: dashboardIds,
          server_id: selectedServerId
        })
      });
      await fetchCatalog();
      setActiveDashboardId(dashboardIds[0]);
      setActivePageIndex(0);
      setSelectedToImport([]);
      setShowImportModal(false);
      setActionMessage(`Imported ${dashboardIds.length} Zabbix ${dashboardIds.length === 1 ? 'dashboard' : 'dashboards'} into the portal.`);
    } catch (err: any) {
      if (isSessionExpiredError(err)) return;
      setCatalogError(err.message || 'Failed to import selected dashboards');
    } finally {
      setImporting(false);
    }
  };

  const handleRemoveImported = async (record: ImportedZabbixDashboard) => {
    try {
      await apiFetch(`/api/zabbix/dashboards/imported/${encodeURIComponent(record.id)}`, {
        method: 'DELETE'
      });
      const remaining = imported.filter(d => d.id !== record.id);
      setImported(remaining);
      setCatalog(prev =>
        prev.map(c =>
          c.dashboardid === record.dashboardid ? { ...c, is_imported: false, imported_record_id: null } : c
        )
      );
      if (activeDashboardId === record.dashboardid) {
        setActiveDashboardId(remaining[0]?.dashboardid || '');
        setActivePageIndex(0);
      }
      setActionMessage(`Removed "${record.custom_name || record.name}" from imported dashboards.`);
    } catch (err: any) {
      if (isSessionExpiredError(err)) return;
      setCatalogError(err.message || 'Failed to remove imported dashboard');
    }
  };

  const filteredModalCatalog = useMemo(() => {
    if (!modalSearch.trim()) return catalog;
    const q = modalSearch.trim().toLowerCase();
    return catalog.filter(d =>
      d.name.toLowerCase().includes(q) ||
      d.widget_types.some(t => t.toLowerCase().includes(q))
    );
  }, [catalog, modalSearch]);

  const toggleSelectForImport = (dashboardid: string) => {
    setSelectedToImport(prev =>
      prev.includes(dashboardid) ? prev.filter(id => id !== dashboardid) : [...prev, dashboardid]
    );
  };

  const activeServerMeta = availableServers.find(s => s.id === selectedServerId) || availableServers[0];
  const isActivePreviewOnly = Boolean(
    activeDashboardId && !imported.some(d => d.dashboardid === activeDashboardId)
  );

  return (
    <div className="p-8 space-y-6 max-w-[1680px] mx-auto">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-white">Zabbix Dashboards</h1>
            {isLive === true ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live Zabbix Sync
              </span>
            ) : isLive === false ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                Demonstration Mode
              </span>
            ) : null}
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Import dashboards created in Zabbix and view their live widgets, charts, problems, and pages inside this portal
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
            type="button"
            onClick={() => {
              setSelectedToImport([]);
              setModalSearch('');
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition-colors shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span>Import from Zabbix</span>
          </button>
        </div>
      </div>

      {/* Banners */}
      {actionMessage && (
        <div className="px-4 py-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between text-xs text-emerald-300">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400" />
            <span>{actionMessage}</span>
          </div>
          <button type="button" onClick={() => setActionMessage(null)} className="text-emerald-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {catalogError && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-300">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-rose-200">Unable to Fetch Zabbix Dashboards</div>
              <div className="text-xs text-rose-300/90 mt-0.5 font-mono">{catalogError}</div>
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold shrink-0"
            >
              Configure Connection
            </button>
          )}
        </div>
      )}

      {isLive === false && !catalogError && (
        <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-300">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="text-xs text-amber-200">
              Demonstration dashboards shown. Connect your live Zabbix server in Settings to discover and import your real Zabbix dashboards.
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="px-3 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold shrink-0"
            >
              Add Connection
            </button>
          )}
        </div>
      )}

      {/* Imported Dashboards Bar */}
      {imported.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-400 px-2 flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 text-indigo-400" />
              Imported ({imported.length})
            </span>
            {imported.map((rec) => {
              const isSelected = activeDashboardId === rec.dashboardid;
              return (
                <div
                  key={rec.id}
                  className={`inline-flex items-center rounded-xl border transition-colors ${
                    isSelected
                      ? 'bg-indigo-600/20 border-indigo-500/60 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDashboardId(rec.dashboardid);
                      setActivePageIndex(0);
                    }}
                    className="px-3 py-1.5 text-xs font-medium flex items-center gap-2"
                  >
                    <span>{rec.custom_name || rec.name}</span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {rec.widget_count}w
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveImported(rec)}
                    className="pr-2.5 pl-1 py-1.5 text-slate-500 hover:text-rose-400 transition-colors"
                    title="Remove from imported dashboards"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-medium px-2.5 py-1.5 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Dashboard</span>
          </button>
        </div>
      )}

      {/* Discovery Empty State when nothing is imported & nothing is being previewed */}
      {!activeDashboardId && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                Available Dashboards on {activeServerMeta?.name || 'Zabbix'} ({catalog.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Select any dashboard below to import it permanently into the portal or preview it live.
              </p>
            </div>
            {catalog.length > 0 && (
              <button
                type="button"
                disabled={importing}
                onClick={() => handleImportDashboards(catalog.map(c => c.dashboardid))}
                className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors"
              >
                {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>Import All ({catalog.length})</span>
              </button>
            )}
          </div>

          {loadingCatalog ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400 mx-auto mb-2" />
              Discovering dashboards via Zabbix API (dashboard.get)...
            </div>
          ) : catalog.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs space-y-2">
              <LayoutGrid className="w-8 h-8 text-slate-600 mx-auto" />
              <div>No dashboards found on this Zabbix server.</div>
              <div className="text-[11px] text-slate-500">
                Verify that your Zabbix API token user has read permission on the dashboards you created in Zabbix.
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {catalog.map((dash) => (
                <div
                  key={dash.dashboardid}
                  className="bg-slate-950/70 border border-slate-800 hover:border-indigo-500/40 rounded-2xl p-4 flex flex-col justify-between gap-4 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">{dash.name}</h3>
                      <span className="text-[10px] font-mono text-slate-500 bg-slate-900 px-2 py-0.5 rounded">
                        ID {dash.dashboardid}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5 text-indigo-400" />
                        {dash.page_count} {dash.page_count === 1 ? 'page' : 'pages'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
                        {dash.widget_count} {dash.widget_count === 1 ? 'widget' : 'widgets'}
                      </span>
                    </div>
                    {dash.widget_types.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {dash.widget_types.slice(0, 6).map((wt) => (
                          <span
                            key={wt}
                            className="px-2 py-0.5 bg-slate-900 border border-slate-800 rounded text-[10px] font-mono text-slate-400"
                          >
                            {wt}
                          </span>
                        ))}
                        {dash.widget_types.length > 6 && (
                          <span className="text-[10px] text-slate-500">+{dash.widget_types.length - 6}</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => handleImportDashboards([dash.dashboardid])}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Import</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDashboardId(dash.dashboardid);
                        setActivePageIndex(0);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-xl text-xs font-medium transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Active Zabbix Dashboard Canvas */}
      {activeDashboardId && (
        <div className="space-y-4">
          {/* Dashboard Toolbar: Page tabs, Time Range, Auto-refresh, Open in Zabbix */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-white">
                    {rendered?.name || imported.find(d => d.dashboardid === activeDashboardId)?.name || 'Loading dashboard...'}
                  </h2>
                  {isActivePreviewOnly && (
                    <button
                      type="button"
                      onClick={() => handleImportDashboards([activeDashboardId])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-semibold"
                    >
                      <Download className="w-3 h-3" />
                      <span>Save to Portal</span>
                    </button>
                  )}
                </div>
                {rendered && (
                  <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2 font-mono">
                    <span>{rendered.widgets.length} widgets</span>
                    <span>&bull;</span>
                    <span>Updated {new Date(rendered.refreshed_at).toLocaleTimeString()}</span>
                  </div>
                )}
              </div>

              {/* Multi-Page Switcher */}
              {rendered && rendered.pages.length > 1 && (
                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1 gap-1">
                  {rendered.pages.map((p, idx) => (
                    <button
                      key={p.dashboard_pageid}
                      type="button"
                      onClick={() => setActivePageIndex(idx)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                        activePageIndex === idx
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Time Range Selector */}
              <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-0.5 text-xs">
                {TIME_RANGES.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => setTimeRange(tr.id)}
                    className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                      timeRange === tr.id ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tr.label}
                  </button>
                ))}
              </div>

              {/* Auto-refresh */}
              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={autoRefreshSec}
                  onChange={(e) => setAutoRefreshSec(Number(e.target.value))}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none cursor-pointer"
                >
                  <option value={0} className="bg-slate-900">Auto: Off</option>
                  <option value={30} className="bg-slate-900">Auto: 30s</option>
                  <option value={60} className="bg-slate-900">Auto: 60s</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => fetchRenderedDashboard(activeDashboardId, activePageIndex, timeRange)}
                disabled={loadingRender}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRender ? 'animate-spin text-indigo-400' : ''}`} />
                <span>Refresh</span>
              </button>

              {rendered?.frontend_dashboard_url && (
                <a
                  href={rendered.frontend_dashboard_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-700 text-indigo-300 rounded-xl text-xs font-medium transition-colors"
                >
                  <span>Open in Zabbix</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Render Error */}
          {renderError && (
            <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl text-rose-300 text-xs flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="font-mono">{renderError}</span>
            </div>
          )}

          {/* Widgets Grid */}
          {loadingRender && !rendered ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl py-20 text-center text-slate-400 text-xs">
              <Loader2 className="w-7 h-7 animate-spin text-indigo-400 mx-auto mb-2.5" />
              Hydrating Zabbix dashboard widgets and time-series metrics...
            </div>
          ) : rendered && rendered.widgets.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl py-16 text-center text-slate-400 text-xs">
              This dashboard page currently has no widgets configured in Zabbix.
            </div>
          ) : rendered ? (
            <div
              className="grid gap-4"
              style={
                isDesktop
                  ? {
                      gridTemplateColumns: `repeat(${rendered.grid_columns}, minmax(0, 1fr))`,
                      gridAutoRows: 'minmax(68px, auto)'
                    }
                  : { gridTemplateColumns: 'minmax(0, 1fr)' }
              }
            >
              {rendered.widgets.map((widget) => {
                const colStart = Math.max(1, widget.x + 1);
                const colSpan = Math.min(rendered.grid_columns - widget.x, Math.max(1, widget.width));
                const rowStart = Math.max(1, widget.y + 1);
                const rowSpan = Math.max(2, widget.height);

                return (
                  <div
                    key={widget.widgetid}
                    style={
                      isDesktop
                        ? {
                            gridColumn: `${colStart} / span ${colSpan}`,
                            gridRow: `${rowStart} / span ${rowSpan}`
                          }
                        : undefined
                    }
                    className="min-w-0"
                  >
                    <ZabbixWidgetCard
                      widget={widget}
                      frontendDashboardUrl={rendered.frontend_dashboard_url}
                    />
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}

      {/* Import Dashboards Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">Import Dashboards from Zabbix</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Source: {activeServerMeta?.name || 'Active Zabbix Server'} ({catalog.length} found)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-800 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="Search Zabbix dashboards by name or widget type..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <button
                type="button"
                onClick={fetchCatalog}
                disabled={loadingCatalog}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingCatalog ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {loadingCatalog ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-indigo-400 mx-auto mb-2" />
                  Querying Zabbix dashboards...
                </div>
              ) : filteredModalCatalog.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  No matching Zabbix dashboards found.
                </div>
              ) : (
                filteredModalCatalog.map((dash) => {
                  const isChecked = selectedToImport.includes(dash.dashboardid);
                  return (
                    <label
                      key={dash.dashboardid}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-indigo-500/10 border-indigo-500/50'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectForImport(dash.dashboardid)}
                        className="mt-1 rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white truncate">{dash.name}</span>
                          {dash.is_imported ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                              Imported
                            </span>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-500 shrink-0">ID {dash.dashboardid}</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 mt-1 flex items-center gap-3">
                          <span>{dash.page_count} {dash.page_count === 1 ? 'page' : 'pages'}</span>
                          <span>&bull;</span>
                          <span>{dash.widget_count} {dash.widget_count === 1 ? 'widget' : 'widgets'}</span>
                        </div>
                        {dash.widget_types.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {dash.widget_types.map(wt => (
                              <span key={wt} className="px-1.5 py-0.5 bg-slate-900 border border-slate-800 rounded text-[10px] font-mono text-slate-400">
                                {wt}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-between gap-3 bg-slate-950/50">
              <span className="text-xs text-slate-400">
                {selectedToImport.length} {selectedToImport.length === 1 ? 'dashboard' : 'dashboards'} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedToImport.length === 0 || importing}
                  onClick={() => handleImportDashboards(selectedToImport)}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-xl text-xs font-semibold transition-colors"
                >
                  {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>Import Selected</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
