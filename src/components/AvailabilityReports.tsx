import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Search,
  Download,
  Filter,
  Server,
  Monitor,
  Layers,
  FolderTree,
  Cpu,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Loader2,
  Calendar,
  Play,
  Clock,
  Activity,
  ShieldAlert
} from 'lucide-react';
import {
  AvailabilityItem,
  AvailabilityReportSummary,
  ZabbixServerOption,
  HostGroupOption,
  TemplateGroupOption,
  HostOption,
  TemplateOption,
  TriggerOption
} from '../types';
import { apiFetch, isSessionExpiredError } from '../utils/api';

interface AvailabilityReportsProps {
  selectedServerId?: string;
  onSelectServer?: (serverId: string) => void;
  availableServers?: ZabbixServerOption[];
  onNavigate?: (tab: string) => void;
}

interface AppliedReportFilters {
  groupid: string;
  groupName: string;
  hostid: string;
  hostName: string;
  templateid: string;
  templateName: string;
  triggerid: string;
  triggerDescription: string;
  dateFrom: string;
  dateTo: string;
}

function formatDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDefaultDateRange(): { from: string; to: string } {
  const now = new Date();
  const fromDate = new Date(now);
  fromDate.setDate(now.getDate() - 29);
  return {
    from: formatDateInput(fromDate),
    to: formatDateInput(now)
  };
}

export const AvailabilityReports: React.FC<AvailabilityReportsProps> = ({
  selectedServerId,
  onSelectServer,
  availableServers = [],
  onNavigate
}) => {
  const defaultRange = useMemo(() => getDefaultDateRange(), []);

  // Report results state
  const [items, setItems] = useState<AvailabilityItem[]>([]);
  const [summary, setSummary] = useState<AvailabilityReportSummary | null>(null);
  const [isLive, setIsLive] = useState<boolean | null>(null);
  const [zabbixError, setZabbixError] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [hasApplied, setHasApplied] = useState(false);
  const [appliedFilters, setAppliedFilters] = useState<AppliedReportFilters | null>(null);

  // Date range inputs (inclusive calendar dates)
  const [dateFrom, setDateFrom] = useState<string>(defaultRange.from);
  const [dateTo, setDateTo] = useState<string>(defaultRange.to);
  const [activePreset, setActivePreset] = useState<'7d' | '30d' | 'month' | 'custom'>('30d');

  // Filter Dropdown States
  // Required: Host Group
  const [hostGroups, setHostGroups] = useState<HostGroupOption[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedGroupName, setSelectedGroupName] = useState('');
  const [loadingGroups, setLoadingGroups] = useState(false);

  // Monitored Hosts in selected Host Group (preview + optional narrowing)
  const [hosts, setHosts] = useState<HostOption[]>([]);
  const [selectedHostId, setSelectedHostId] = useState('');
  const [selectedHostName, setSelectedHostName] = useState('');
  const [loadingHosts, setLoadingHosts] = useState(false);

  // UI-Only Filter: Template Group (narrows Template dropdown; NOT sent as a report parameter)
  const [templateGroups, setTemplateGroups] = useState<TemplateGroupOption[]>([]);
  const [selectedTemplateGroupId, setSelectedTemplateGroupId] = useState('');
  const [loadingTemplateGroups, setLoadingTemplateGroups] = useState(false);

  // Optional: Template (linked to selected Host Group, intersected with Template Group if selected)
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [selectedTemplateName, setSelectedTemplateName] = useState('');
  const [loadingTemplates, setLoadingTemplates] = useState(false);

  // Optional: Template Trigger (from selected Template)
  const [triggers, setTriggers] = useState<TriggerOption[]>([]);
  const [selectedTriggerId, setSelectedTriggerId] = useState('');
  const [selectedTriggerDescription, setSelectedTriggerDescription] = useState('');
  const [loadingTriggers, setLoadingTriggers] = useState(false);

  // Table client-side refinement filters
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  // Inline date validation
  const dateRangeError = useMemo(() => {
    if (!dateFrom || !dateTo) return 'Both Date From and Date To are required.';
    if (dateTo < dateFrom) return 'Date To must be on or after Date From.';
    return null;
  }, [dateFrom, dateTo]);

  // Detect if user changed filter selections since last Apply
  const hasUnappliedChanges = useMemo(() => {
    if (!hasApplied || !appliedFilters) return false;
    return (
      appliedFilters.groupid !== selectedGroupId ||
      appliedFilters.hostid !== selectedHostId ||
      appliedFilters.templateid !== selectedTemplateId ||
      appliedFilters.triggerid !== selectedTriggerId ||
      appliedFilters.dateFrom !== dateFrom ||
      appliedFilters.dateTo !== dateTo
    );
  }, [
    hasApplied,
    appliedFilters,
    selectedGroupId,
    selectedHostId,
    selectedTemplateId,
    selectedTriggerId,
    dateFrom,
    dateTo
  ]);

  // 1. Fetch Host Groups (hostgroup.get with hosts)
  const fetchHostGroups = useCallback(async () => {
    setLoadingGroups(true);
    try {
      const serverParam = selectedServerId ? `?server_id=${encodeURIComponent(selectedServerId)}` : '';
      const data = await apiFetch(`/api/zabbix/hostgroups${serverParam}`);
      setHostGroups(Array.isArray(data?.groups) ? data.groups : []);
      if (typeof data?.is_live === 'boolean') setIsLive(data.is_live);
      if (data?.server_url) setServerUrl(data.server_url);
      if (data?.error) setZabbixError(data.error);
    } catch (err) {
      if (isSessionExpiredError(err)) return;
      console.warn('Failed to fetch host groups:', err);
      setHostGroups([]);
    } finally {
      setLoadingGroups(false);
    }
  }, [selectedServerId]);

  // 2. Fetch Template Groups (UI-only filter: templategroup.get with 6.0 fallback)
  const fetchTemplateGroups = useCallback(async () => {
    setLoadingTemplateGroups(true);
    try {
      const serverParam = selectedServerId ? `?server_id=${encodeURIComponent(selectedServerId)}` : '';
      const data = await apiFetch(`/api/zabbix/templategroups${serverParam}`);
      setTemplateGroups(Array.isArray(data?.groups) ? data.groups : []);
    } catch (err) {
      if (isSessionExpiredError(err)) return;
      console.warn('Failed to fetch template groups:', err);
      setTemplateGroups([]);
    } finally {
      setLoadingTemplateGroups(false);
    }
  }, [selectedServerId]);

  // 3. Fetch Monitored Hosts in selected Host Group
  const fetchHostsForGroup = useCallback(async (groupId: string, groupName: string) => {
    if (!groupId) {
      setHosts([]);
      return;
    }
    setLoadingHosts(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      params.append('group_id', groupId);
      if (groupName) params.append('group_name', groupName);

      const data = await apiFetch(`/api/zabbix/hosts?${params.toString()}`);
      setHosts(Array.isArray(data?.hosts) ? data.hosts : []);
    } catch (err) {
      if (isSessionExpiredError(err)) return;
      console.warn('Failed to fetch hosts:', err);
      setHosts([]);
    } finally {
      setLoadingHosts(false);
    }
  }, [selectedServerId]);

  // 4. Fetch Templates linked to selected Host Group (intersected with optional Template Group / Host)
  const fetchTemplates = useCallback(async (
    groupId: string,
    groupName: string,
    templateGroupId: string,
    hostId: string,
    hostName: string
  ) => {
    if (!groupId) {
      setTemplates([]);
      return;
    }
    setLoadingTemplates(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      params.append('group_id', groupId);
      if (groupName) params.append('group_name', groupName);
      if (templateGroupId) params.append('template_group_id', templateGroupId);
      if (hostId) {
        params.append('host_id', hostId);
        if (hostName) params.append('host_name', hostName);
      }

      const data = await apiFetch(`/api/zabbix/templates?${params.toString()}`);
      setTemplates(Array.isArray(data?.templates) ? data.templates : []);
    } catch (err) {
      if (isSessionExpiredError(err)) return;
      console.warn('Failed to fetch templates:', err);
      setTemplates([]);
    } finally {
      setLoadingTemplates(false);
    }
  }, [selectedServerId]);

  // 5. Fetch Template Triggers using trigger.get with selected templateids
  const fetchTriggersForTemplate = useCallback(async (
    templateId: string,
    templateName: string,
    groupId: string,
    groupName: string,
    hostId: string,
    hostName: string
  ) => {
    if (!templateId) {
      setTriggers([]);
      return;
    }
    setLoadingTriggers(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      params.append('template_id', templateId);
      if (templateName) params.append('template_name', templateName);
      if (groupId) {
        params.append('group_id', groupId);
        if (groupName) params.append('group_name', groupName);
      }
      if (hostId) {
        params.append('host_id', hostId);
        if (hostName) params.append('host_name', hostName);
      }

      const data = await apiFetch(`/api/zabbix/triggers?${params.toString()}`);
      setTriggers(Array.isArray(data?.triggers) ? data.triggers : []);
    } catch (err) {
      if (isSessionExpiredError(err)) return;
      console.warn('Failed to fetch template triggers:', err);
      setTriggers([]);
    } finally {
      setLoadingTriggers(false);
    }
  }, [selectedServerId]);

  // Initial load or when active server changes
  useEffect(() => {
    setSelectedGroupId('');
    setSelectedGroupName('');
    setSelectedHostId('');
    setSelectedHostName('');
    setSelectedTemplateGroupId('');
    setSelectedTemplateId('');
    setSelectedTemplateName('');
    setSelectedTriggerId('');
    setSelectedTriggerDescription('');
    setHosts([]);
    setTemplates([]);
    setTriggers([]);
    setItems([]);
    setSummary(null);
    setHasApplied(false);
    setAppliedFilters(null);
    setZabbixError(null);

    fetchHostGroups();
    fetchTemplateGroups();
  }, [selectedServerId, fetchHostGroups, fetchTemplateGroups]);

  // Date range presets
  const applyDatePreset = (preset: '7d' | '30d' | 'month') => {
    const now = new Date();
    const to = formatDateInput(now);
    let from = to;
    if (preset === '7d') {
      const d = new Date(now);
      d.setDate(now.getDate() - 6);
      from = formatDateInput(d);
    } else if (preset === '30d') {
      const d = new Date(now);
      d.setDate(now.getDate() - 29);
      from = formatDateInput(d);
    } else if (preset === 'month') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      from = formatDateInput(d);
    }
    setDateFrom(from);
    setDateTo(to);
    setActivePreset(preset);
  };

  // Cascading dropdown handlers
  const handleHostGroupChange = (val: string) => {
    const match = hostGroups.find(g => g.groupid === val);
    const gid = match ? match.groupid : '';
    const gname = match ? match.name : '';

    setSelectedGroupId(gid);
    setSelectedGroupName(gname);
    setSelectedHostId('');
    setSelectedHostName('');
    setSelectedTemplateId('');
    setSelectedTemplateName('');
    setSelectedTriggerId('');
    setSelectedTriggerDescription('');
    setTriggers([]);

    if (gid) {
      fetchHostsForGroup(gid, gname);
      fetchTemplates(gid, gname, selectedTemplateGroupId, '', '');
    } else {
      setHosts([]);
      setTemplates([]);
    }
  };

  const handleTemplateGroupChange = (val: string) => {
    setSelectedTemplateGroupId(val);
    setSelectedTemplateId('');
    setSelectedTemplateName('');
    setSelectedTriggerId('');
    setSelectedTriggerDescription('');
    setTriggers([]);

    if (selectedGroupId) {
      fetchTemplates(selectedGroupId, selectedGroupName, val, selectedHostId, selectedHostName);
    }
  };

  const handleHostToggle = (host: HostOption | null) => {
    const nextHostId = host ? host.hostid : '';
    const nextHostName = host ? (host.name || host.host) : '';
    setSelectedHostId(nextHostId);
    setSelectedHostName(nextHostName);
    setSelectedTemplateId('');
    setSelectedTemplateName('');
    setSelectedTriggerId('');
    setSelectedTriggerDescription('');
    setTriggers([]);

    if (selectedGroupId) {
      fetchTemplates(selectedGroupId, selectedGroupName, selectedTemplateGroupId, nextHostId, nextHostName);
    }
  };

  const handleTemplateChange = (val: string) => {
    const match = templates.find(t => t.templateid === val);
    const tid = match ? match.templateid : '';
    const tname = match ? match.name : '';

    setSelectedTemplateId(tid);
    setSelectedTemplateName(tname);
    setSelectedTriggerId('');
    setSelectedTriggerDescription('');

    if (tid) {
      fetchTriggersForTemplate(tid, tname, selectedGroupId, selectedGroupName, selectedHostId, selectedHostName);
    } else {
      setTriggers([]);
    }
  };

  const handleTriggerChange = (val: string) => {
    const match = triggers.find(tr => tr.triggerid === val);
    setSelectedTriggerId(match ? match.triggerid : '');
    setSelectedTriggerDescription(match ? match.description : '');
  };

  // Build query params for /api/availability/report and exports (Template Group is intentionally excluded!)
  const buildReportParams = useCallback((filters: AppliedReportFilters, includeClientFilters = false) => {
    const params = new URLSearchParams();
    if (selectedServerId) params.append('server_id', selectedServerId);
    params.append('groupid', filters.groupid);
    if (filters.groupName) params.append('group_name', filters.groupName);
    params.append('date_from', filters.dateFrom);
    params.append('date_to', filters.dateTo);
    if (filters.hostid) {
      params.append('hostid', filters.hostid);
      if (filters.hostName) params.append('host', filters.hostName);
    }
    if (filters.templateid) {
      params.append('templateid', filters.templateid);
      if (filters.templateName) params.append('template_name', filters.templateName);
    }
    if (filters.triggerid) {
      params.append('triggerid', filters.triggerid);
      if (filters.triggerDescription) params.append('trigger_name', filters.triggerDescription);
    }
    if (includeClientFilters) {
      if (search.trim()) params.append('search', search.trim());
      if (severityFilter !== 'All') params.append('severity', severityFilter);
    }
    return params;
  }, [selectedServerId, search, severityFilter]);

  // Execute GET /api/availability/report ONLY when Apply is clicked
  const handleApplyReport = async () => {
    if (!selectedGroupId || dateRangeError) return;

    const currentFilters: AppliedReportFilters = {
      groupid: selectedGroupId,
      groupName: selectedGroupName,
      hostid: selectedHostId,
      hostName: selectedHostName,
      templateid: selectedTemplateId,
      templateName: selectedTemplateName,
      triggerid: selectedTriggerId,
      triggerDescription: selectedTriggerDescription,
      dateFrom,
      dateTo
    };

    setLoadingReport(true);
    setZabbixError(null);
    setExpandedRow(null);

    try {
      const params = buildReportParams(currentFilters, false);
      const data = await apiFetch(`/api/availability/report?${params.toString()}`);
      setItems(Array.isArray(data?.rows) ? data.rows : (Array.isArray(data?.availability) ? data.availability : []));
      setSummary(data?.summary || null);
      setIsLive(!!data?.is_live);
      setServerUrl(data?.server_url || null);
      setAppliedFilters(currentFilters);
      setHasApplied(true);
    } catch (err: any) {
      if (isSessionExpiredError(err)) return;
      console.error('Failed to run availability report:', err);
      setZabbixError(err.message || 'Failed to compute availability report from Zabbix');
      setItems([]);
      setSummary(null);
      setAppliedFilters(currentFilters);
      setHasApplied(true);
    } finally {
      setLoadingReport(false);
    }
  };

  const handleResetFilters = () => {
    const fresh = getDefaultDateRange();
    setSelectedGroupId('');
    setSelectedGroupName('');
    setSelectedHostId('');
    setSelectedHostName('');
    setSelectedTemplateGroupId('');
    setSelectedTemplateId('');
    setSelectedTemplateName('');
    setSelectedTriggerId('');
    setSelectedTriggerDescription('');
    setDateFrom(fresh.from);
    setDateTo(fresh.to);
    setActivePreset('30d');
    setSearch('');
    setSeverityFilter('All');
    setHosts([]);
    setTemplates([]);
    setTriggers([]);
    setItems([]);
    setSummary(null);
    setHasApplied(false);
    setAppliedFilters(null);
    setZabbixError(null);
    setExpandedRow(null);
  };

  const handleExport = (format: 'excel' | 'csv') => {
    if (!appliedFilters) return;
    const token = localStorage.getItem('sla_token');
    const params = buildReportParams(appliedFilters, true);
    params.append('type', 'availability');
    params.append('token', token || '');
    const a = document.createElement('a');
    a.href = `/api/export/${format}?${params.toString()}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Client-side search & severity refinement over loaded rows (preserves trigger, host sort order)
  const filteredItems = useMemo(() => {
    let result = items;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter(item =>
        item.trigger.toLowerCase().includes(q) ||
        item.host.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.template && item.template.toLowerCase().includes(q))
      );
    }
    if (severityFilter !== 'All') {
      result = result.filter(item => item.severity === severityFilter);
    }
    return result;
  }, [items, search, severityFilter]);

  // Dynamic summary for filtered view vs full report summary
  const displayedSummary = useMemo(() => {
    if (!summary) return null;
    if (!search.trim() && severityFilter === 'All') return summary;
    const totalRows = filteredItems.length;
    const totalHosts = new Set(filteredItems.map(r => r.hostid || r.host)).size;
    const avgOk = totalRows > 0
      ? Number((filteredItems.reduce((acc, r) => acc + (r.ok_percent ?? r.availability_pct), 0) / totalRows).toFixed(4))
      : 100;
    const avgProblem = Number((100 - avgOk).toFixed(4));
    const totalProblems = filteredItems.reduce((acc, r) => acc + (r.problem_count ?? r.incidents), 0);
    return {
      ...summary,
      total_rows: totalRows,
      total_hosts: totalHosts,
      avg_ok_percent: avgOk,
      avg_problem_percent: avgProblem,
      total_problems: totalProblems
    };
  }, [summary, filteredItems, search, severityFilter]);

  const activeServerMeta = availableServers.find(s => s.id === selectedServerId) || availableServers[0];
  const canApply = Boolean(selectedGroupId) && !dateRangeError && !loadingReport;

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      {/* Header and Server Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-white">Availability Reports</h1>
            {isLive === true ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live Zabbix Event Engine
              </span>
            ) : isLive === false ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                Demonstration Mode
              </span>
            ) : null}
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Trigger-event availability calculated per trigger&ndash;host pair from Zabbix event state transitions
          </p>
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
            onClick={() => handleExport('excel')}
            disabled={!hasApplied || !appliedFilters || loadingReport}
            className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
            title={hasApplied ? 'Export current availability report to Excel' : 'Select a Host Group and click Apply first'}
          >
            <Download className="w-4 h-4 text-indigo-400" />
            <span>Export Excel</span>
          </button>
          <button
            onClick={() => handleExport('csv')}
            disabled={!hasApplied || !appliedFilters || loadingReport}
            className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
            title={hasApplied ? 'Export current availability report to CSV' : 'Select a Host Group and click Apply first'}
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Error / Mode Banner */}
      {zabbixError ? (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-300">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-rose-200">Availability Report Error</div>
              <div className="text-xs text-rose-300/90 mt-0.5 font-mono">{zabbixError}</div>
              <div className="text-[11px] text-slate-400 mt-1">
                Zabbix event or trigger queries failed; no partial or default healthy data was substituted. Verify API permissions and server reachability.
              </div>
            </div>
          </div>
          {onNavigate && (
            <button
              onClick={() => onNavigate('settings')}
              className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold shrink-0 transition-colors"
            >
              Configure Connection
            </button>
          )}
        </div>
      ) : isLive === false ? (
        <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-300">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="text-xs text-amber-200">
              Demonstration mode active. Configure your Zabbix server in Settings to compute live availability directly from Zabbix trigger events.
            </div>
          </div>
          {onNavigate && (
            <button
              onClick={() => onNavigate('settings')}
              className="px-3 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold shrink-0 transition-colors"
            >
              Add Connection
            </button>
          )}
        </div>
      ) : null}

      {/* Report Query Configuration Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-300 uppercase tracking-wider">
            <Filter className="w-4 h-4 text-indigo-400" />
            <span>Report Parameters</span>
            <span className="text-[11px] text-slate-400 font-normal normal-case">
              Select a Host Group and date window, then click Apply
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Quick Date Presets */}
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => applyDatePreset('7d')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                  activePreset === '7d' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Last 7 Days
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset('30d')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                  activePreset === '30d' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Last 30 Days
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset('month')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                  activePreset === 'month' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Current Month
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white px-2.5 py-1.5 hover:bg-slate-800 rounded-lg transition-colors"
              title="Reset all report parameters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Row 1: Primary Zabbix Scope Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* 1. Host Group (Required) */}
          <div className={`bg-slate-950 border rounded-xl px-3.5 py-2.5 flex flex-col transition-colors ${
            !selectedGroupId ? 'border-indigo-500/50' : 'border-slate-800 focus-within:border-indigo-500/70'
          }`}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-300 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Server className="w-3 h-3 text-indigo-400" />
                Host Group <span className="text-rose-400">*</span>
              </span>
              {loadingGroups && <Loader2 className="w-3 h-3 text-indigo-400 animate-spin" />}
            </div>
            <select
              value={selectedGroupId}
              onChange={(e) => handleHostGroupChange(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="" className="bg-slate-900">
                -- Select Host Group ({hostGroups.length}) --
              </option>
              {hostGroups.map((g) => (
                <option key={g.groupid} value={g.groupid} className="bg-slate-900">
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Template Group (Optional, UI-Only Narrower) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-sky-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <FolderTree className="w-3 h-3 text-sky-400" />
                Template Group <span className="text-[9px] text-slate-500 normal-case font-normal">(UI filter)</span>
              </span>
              {loadingTemplateGroups && <Loader2 className="w-3 h-3 text-sky-400 animate-spin" />}
            </div>
            <select
              value={selectedTemplateGroupId}
              onChange={(e) => handleTemplateGroupChange(e.target.value)}
              disabled={!selectedGroupId}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <option value="" className="bg-slate-900">
                All Template Groups ({templateGroups.length})
              </option>
              {templateGroups.map((tg) => (
                <option key={tg.groupid} value={tg.groupid} className="bg-slate-900">
                  {tg.name}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Template (Optional, restricted to templates linked to selected Host Group) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-purple-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-purple-400" />
                Template <span className="text-[9px] text-slate-500 normal-case font-normal">(optional)</span>
              </span>
              {loadingTemplates && <Loader2 className="w-3 h-3 text-purple-400 animate-spin" />}
            </div>
            <select
              value={selectedTemplateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              disabled={!selectedGroupId || loadingTemplates}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <option value="" className="bg-slate-900">
                {selectedGroupId
                  ? `All Linked Templates (${templates.length})`
                  : 'Select Host Group first'}
              </option>
              {templates.map((t) => (
                <option key={t.templateid} value={t.templateid} className="bg-slate-900">
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Template Trigger (Optional, from selected Template) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-amber-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Cpu className="w-3 h-3 text-amber-400" />
                Template Trigger <span className="text-[9px] text-slate-500 normal-case font-normal">(optional)</span>
              </span>
              {loadingTriggers && <Loader2 className="w-3 h-3 text-amber-400 animate-spin" />}
            </div>
            <select
              value={selectedTriggerId}
              onChange={(e) => handleTriggerChange(e.target.value)}
              disabled={!selectedTemplateId || loadingTriggers}
              title={selectedTriggerDescription || undefined}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer truncate disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <option value="" className="bg-slate-900">
                {selectedTemplateId
                  ? `All Triggers in Template (${triggers.length})`
                  : 'Select Template first'}
              </option>
              {triggers.map((tr) => (
                <option key={tr.triggerid} value={tr.triggerid} className="bg-slate-900">
                  {tr.description}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Inclusive Date Range + Apply Action */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className={`bg-slate-950 border rounded-xl px-3.5 py-2 flex flex-col ${
              dateRangeError ? 'border-rose-500/60' : 'border-slate-800 focus-within:border-indigo-500/60'
            }`}>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-0.5 flex items-center gap-1">
                <Calendar className="w-3 h-3 text-indigo-400" />
                Date From (00:00:00) <span className="text-rose-400">*</span>
              </span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setActivePreset('custom');
                }}
                className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
              />
            </div>

            <div className={`bg-slate-950 border rounded-xl px-3.5 py-2 flex flex-col ${
              dateRangeError ? 'border-rose-500/60' : 'border-slate-800 focus-within:border-indigo-500/60'
            }`}>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-0.5 flex items-center gap-1">
                <Calendar className="w-3 h-3 text-indigo-400" />
                Date To (23:59:59) <span className="text-rose-400">*</span>
              </span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setActivePreset('custom');
                }}
                className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
              />
            </div>

            {dateRangeError && (
              <span className="text-xs text-rose-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {dateRangeError}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {hasUnappliedChanges && (
              <span className="text-xs text-amber-400 font-medium">
                Parameters modified &mdash; click Apply to refresh
              </span>
            )}
            <button
              type="button"
              onClick={handleApplyReport}
              disabled={!canApply}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold transition-colors shadow-sm"
            >
              {loadingReport ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Calculating...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Apply</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Monitored Hosts Preview in Selected Host Group (includes multi-group hosts) */}
        {selectedGroupId && (
          <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-semibold flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-cyan-400" />
                Monitored Hosts in &ldquo;{selectedGroupName}&rdquo; ({hosts.length})
              </span>
              {selectedHostId ? (
                <button
                  type="button"
                  onClick={() => handleHostToggle(null)}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 underline"
                >
                  Include all hosts in group
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">
                  Optional: click a host to narrow templates &amp; report
                </span>
              )}
            </div>
            {loadingHosts ? (
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" /> Loading monitored hosts in group...
              </div>
            ) : hosts.length === 0 ? (
              <div className="text-xs text-slate-400">No monitored hosts found in this host group.</div>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                {hosts.map((h) => {
                  const isSelected = selectedHostId === h.hostid;
                  const tplCount = h.parentTemplates?.length ?? 0;
                  return (
                    <button
                      type="button"
                      key={h.hostid}
                      onClick={() => handleHostToggle(isSelected ? null : h)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border ${
                        isSelected
                          ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                          : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-600 hover:text-white'
                      }`}
                      title={
                        h.groups && h.groups.length > 1
                          ? `Member of ${h.groups.length} groups: ${h.groups.map(g => g.name).join(', ')}`
                          : h.name || h.host
                      }
                    >
                      {h.name || h.host}
                      {tplCount > 0 && (
                        <span className="ml-1.5 text-[10px] text-slate-400">({tplCount} tpl)</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Summary KPI Strip */}
      {hasApplied && displayedSummary && !zabbixError && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
              <span>Average OK (%)</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-400">
              {displayedSummary.avg_ok_percent.toFixed(4)}%
            </div>
            <div className="mt-1 text-[11px] text-slate-400 font-mono">
              Problem Avg: {displayedSummary.avg_problem_percent.toFixed(4)}%
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
              <span>Total Problems</span>
              <ShieldAlert className="w-4 h-4 text-rose-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {displayedSummary.total_problems.toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Sum of problem transitions across rows
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
              <span>Trigger&ndash;Host Pairs</span>
              <Activity className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
              {displayedSummary.total_rows.toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Across {displayedSummary.total_hosts} monitored {displayedSummary.total_hosts === 1 ? 'host' : 'hosts'}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
              <span>Evaluated Window</span>
              <Clock className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="mt-2 text-sm font-semibold font-mono text-white">
              {displayedSummary.date_from} &rarr; {displayedSummary.date_to}
            </div>
            <div className="mt-1 text-[11px] text-cyan-300 font-mono">
              TZ: {displayedSummary.timezone} (00:00:00 &ndash; 23:59:59)
            </div>
          </div>
        </div>
      )}

      {/* Availability Report Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-white">Availability Report Results</h3>
            {hasApplied && (
              <>
                <span className="text-xs text-slate-400 font-mono bg-slate-800 px-2 py-0.5 rounded-full">
                  {filteredItems.length} {filteredItems.length === 1 ? 'row' : 'rows'}
                </span>
                {appliedFilters?.groupName && (
                  <span className="text-xs text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 rounded-full">
                    {appliedFilters.groupName}
                  </span>
                )}
                {appliedFilters?.templateName && (
                  <span className="text-xs text-purple-300 bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 rounded-full">
                    {appliedFilters.templateName}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Client-side result search & severity refinement */}
          {hasApplied && items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter rows by trigger, host, template..."
                  className="bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-white text-xs focus:outline-none focus:border-indigo-500 w-64"
                />
              </div>
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-white text-xs focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="All" className="bg-slate-900">All Severities</option>
                <option value="Disaster" className="bg-slate-900">Disaster</option>
                <option value="High" className="bg-slate-900">High</option>
                <option value="Average" className="bg-slate-900">Average</option>
                <option value="Warning" className="bg-slate-900">Warning</option>
                <option value="Information" className="bg-slate-900">Information</option>
                <option value="Not classified" className="bg-slate-900">Not classified</option>
              </select>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-5 py-4">Trigger Name</th>
                <th className="px-5 py-4">Host &amp; Group / Template</th>
                <th className="px-5 py-4">Severity</th>
                <th className="px-5 py-4">OK / Problem (%)</th>
                <th className="px-5 py-4">OK / Problem Duration</th>
                <th className="px-5 py-4">Problems</th>
                <th className="px-5 py-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {loadingReport ? (
                <tr>
                  <td colSpan={7} className="px-5 py-14 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-400 mx-auto mb-2" />
                    Reconstructing trigger event timeline from {activeServerMeta?.name || 'Zabbix'}...
                  </td>
                </tr>
              ) : !hasApplied ? (
                <tr>
                  <td colSpan={7} className="px-5 py-14 text-center">
                    <div className="max-w-md mx-auto space-y-2">
                      <Server className="w-8 h-8 text-indigo-400/70 mx-auto" />
                      <div className="text-sm font-semibold text-white">Select a Host Group to Run Report</div>
                      <p className="text-xs text-slate-400">
                        Choose a required Host Group, optionally narrow by Template Group, Template, and Template Trigger, set your inclusive Date From / Date To window, and click <span className="text-indigo-400 font-semibold">Apply</span>.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    {zabbixError
                      ? 'Unable to display availability rows because the Zabbix query returned an error.'
                      : 'No active, monitored trigger–host pairs matched the applied filters.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item, idx) => {
                  const rowKey = `${item.triggerid || item.trigger}-${item.hostid || item.host}-${idx}`;
                  const isExpanded = expandedRow === rowKey;
                  const okPct = item.ok_percent ?? item.availability_pct;
                  const probPct = item.problem_percent ?? item.unavailability_pct;
                  const probCount = item.problem_count ?? item.incidents;
                  const allGroupsTooltip = Array.isArray(item.groups) && item.groups.length > 0
                    ? item.groups.join(', ')
                    : item.group;

                  return (
                    <React.Fragment key={rowKey}>
                      <tr className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-5 py-4 text-slate-100 font-medium max-w-md" title={item.trigger}>
                          <div className="line-clamp-2">{item.trigger}</div>
                        </td>
                        <td className="px-5 py-4">
                          <div className="font-semibold text-white">{item.host}</div>
                          <div className="text-xs text-indigo-400 mt-0.5" title={allGroupsTooltip}>
                            {item.group}
                          </div>
                          {item.template && (
                            <div className="text-[11px] text-purple-400 mt-0.5 font-mono">
                              {item.template}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                            item.severity === 'Disaster' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/25' :
                            item.severity === 'High' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/25' :
                            item.severity === 'Average' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/25' :
                            item.severity === 'Warning' ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/25' :
                            'bg-slate-700/40 text-slate-300 border border-slate-600/40'
                          }`}>
                            {item.severity}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums text-xs mb-1.5 w-44">
                            <span className="font-bold text-emerald-400">{okPct.toFixed(4)}%</span>
                            <span className="text-rose-400">{probPct.toFixed(4)}%</span>
                          </div>
                          <div className="w-44 h-2 bg-rose-500/35 rounded-full overflow-hidden flex">
                            <div
                              className="bg-emerald-500 h-full transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.max(0, okPct))}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-5 py-4 font-mono text-xs whitespace-nowrap">
                          <div className="text-emerald-400">OK: {item.ok_duration}</div>
                          <div className="text-rose-400 mt-0.5">Prob: {item.problem_duration}</div>
                        </td>
                        <td className="px-5 py-4 font-mono tabular-nums text-slate-200 font-semibold">
                          {probCount}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedRow(isExpanded ? null : rowKey)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition-colors"
                          >
                            <span>{isExpanded ? 'Hide' : 'Details'}</span>
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-950/60">
                          <td colSpan={7} className="px-8 py-4">
                            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-3">
                              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                                Event Timeline Breakdown &mdash; {item.host} ({item.period})
                              </h4>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-1">
                                  <div className="text-slate-400">Trigger &amp; Membership</div>
                                  <div className="text-white font-medium">{item.trigger}</div>
                                  {item.triggerid && <div className="text-slate-500">Trigger ID: {item.triggerid}</div>}
                                  <div className="text-indigo-400">Host Groups: {allGroupsTooltip}</div>
                                  {item.template && <div className="text-purple-400">Template: {item.template}</div>}
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-1">
                                  <div className="text-slate-400">Calculated Intervals</div>
                                  <div className="text-emerald-400">
                                    OK: {item.ok_duration} ({(item.ok_seconds ?? 0).toLocaleString()}s)
                                  </div>
                                  <div className="text-rose-400">
                                    Problem: {item.problem_duration} ({(item.problem_seconds ?? 0).toLocaleString()}s)
                                  </div>
                                  <div className="text-slate-400">
                                    Window: {item.total_duration} ({(item.period_seconds ?? 0).toLocaleString()}s)
                                  </div>
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 space-y-1">
                                  <div className="text-slate-400">Calculation Source</div>
                                  <div className="text-emerald-400 font-semibold flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {isLive ? 'Zabbix Trigger Events (source=0, object=0)' : 'Demonstration Dataset'}
                                  </div>
                                  <div className="text-slate-400">
                                    Problems Counted: <span className="text-white">{probCount}</span>
                                  </div>
                                  <div className="text-slate-500 text-[11px] truncate">
                                    {serverUrl || 'Demo Zabbix'}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
