import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Download,
  Filter,
  Server,
  Monitor,
  Layers,
  Cpu,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Loader2,
  Calendar
} from 'lucide-react';
import {
  AvailabilityItem,
  ZabbixServerOption,
  HostGroupOption,
  HostOption,
  TemplateOption,
  TriggerOption
} from '../types';
import { apiFetch } from '../utils/api';

interface AvailabilityReportsProps {
  selectedServerId?: string;
  onSelectServer?: (serverId: string) => void;
  availableServers?: ZabbixServerOption[];
  onNavigate?: (tab: string) => void;
}

export const AvailabilityReports: React.FC<AvailabilityReportsProps> = ({
  selectedServerId,
  onSelectServer,
  availableServers = [],
  onNavigate
}) => {
  const [items, setItems] = useState<AvailabilityItem[]>([]);
  const [isLive, setIsLive] = useState(false);
  const [zabbixError, setZabbixError] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Search, severity, and period filters
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [periodFilter, setPeriodFilter] = useState('last_30_days');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Cascading Dropdown States: 1. Host Group -> 2. Host -> 3. Template -> 4. Trigger
  const [hostGroups, setHostGroups] = useState<HostGroupOption[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState('All');
  const [selectedGroupName, setSelectedGroupName] = useState('All');
  const [loadingGroups, setLoadingGroups] = useState(false);

  const [hosts, setHosts] = useState<HostOption[]>([]);
  const [selectedHostId, setSelectedHostId] = useState('All');
  const [selectedHostName, setSelectedHostName] = useState('All');
  const [loadingHosts, setLoadingHosts] = useState(false);

  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('All');
  const [selectedTemplateName, setSelectedTemplateName] = useState('All');
  const [loadingTemplates, setLoadingTemplates] = useState(false);

  const [triggers, setTriggers] = useState<TriggerOption[]>([]);
  const [selectedTriggerId, setSelectedTriggerId] = useState('All');
  const [selectedTriggerDescription, setSelectedTriggerDescription] = useState('All');
  const [loadingTriggers, setLoadingTriggers] = useState(false);

  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  // 1. Fetch live Host Groups for the active server
  const fetchHostGroups = useCallback(async () => {
    setLoadingGroups(true);
    try {
      const serverParam = selectedServerId ? `?server_id=${encodeURIComponent(selectedServerId)}` : '';
      const data = await apiFetch(`/api/zabbix/hostgroups${serverParam}`);
      if (data && Array.isArray(data.groups)) {
        setHostGroups(data.groups);
      } else {
        setHostGroups([]);
      }
    } catch (err) {
      console.warn('Failed to fetch host groups:', err);
      setHostGroups([]);
    } finally {
      setLoadingGroups(false);
    }
  }, [selectedServerId]);

  // 2. Fetch live Hosts belonging to the selected Host Group (includes multi-group hosts)
  const fetchHosts = useCallback(async (groupId: string, groupName: string) => {
    setLoadingHosts(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      if (groupId !== 'All') {
        params.append('group_id', groupId);
        params.append('group_name', groupName);
      }

      const data = await apiFetch(`/api/zabbix/hosts?${params.toString()}`);
      if (data && Array.isArray(data.hosts)) {
        setHosts(data.hosts);
      } else {
        setHosts([]);
      }
    } catch (err) {
      console.warn('Failed to fetch hosts:', err);
      setHosts([]);
    } finally {
      setLoadingHosts(false);
    }
  }, [selectedServerId]);

  // 3. Fetch live Templates (strictly attached to selected Host, or to hosts in selected Host Group)
  const fetchTemplates = useCallback(async (
    groupId: string,
    groupName: string,
    hostId: string,
    hostName: string
  ) => {
    setLoadingTemplates(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      if (groupId !== 'All') {
        params.append('group_id', groupId);
        params.append('group_name', groupName);
      }
      if (hostId !== 'All') {
        params.append('host_id', hostId);
        params.append('host_name', hostName);
      }

      const data = await apiFetch(`/api/zabbix/templates?${params.toString()}`);
      if (data && Array.isArray(data.templates)) {
        setTemplates(data.templates);
      } else {
        setTemplates([]);
      }
    } catch (err) {
      console.warn('Failed to fetch templates:', err);
      setTemplates([]);
    } finally {
      setLoadingTemplates(false);
    }
  }, [selectedServerId]);

  // 4. Fetch live Triggers (strictly coming from selected Template, or scoped to selected Host / Host Group)
  const fetchTriggers = useCallback(async (
    templateId: string,
    templateName: string,
    groupId: string,
    groupName: string,
    hostId: string,
    hostName: string
  ) => {
    setLoadingTriggers(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      if (templateId !== 'All') {
        params.append('template_id', templateId);
        params.append('template_name', templateName);
      }
      if (groupId !== 'All') {
        params.append('group_id', groupId);
        params.append('group_name', groupName);
      }
      if (hostId !== 'All') {
        params.append('host_id', hostId);
        params.append('host_name', hostName);
      }

      const data = await apiFetch(`/api/zabbix/triggers?${params.toString()}`);
      if (data && Array.isArray(data.triggers)) {
        setTriggers(data.triggers);
      } else {
        setTriggers([]);
      }
    } catch (err) {
      console.warn('Failed to fetch triggers:', err);
      setTriggers([]);
    } finally {
      setLoadingTriggers(false);
    }
  }, [selectedServerId]);

  // Build query params shared by report table and exports
  const buildFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (selectedServerId) params.append('server_id', selectedServerId);
    if (search) params.append('search', search);
    if (selectedGroupName !== 'All') {
      params.append('group', selectedGroupName);
      if (selectedGroupId !== 'All') params.append('group_id', selectedGroupId);
    }
    if (selectedHostName !== 'All') {
      params.append('host', selectedHostName);
      if (selectedHostId !== 'All') params.append('host_id', selectedHostId);
    }
    if (selectedTemplateName !== 'All') {
      params.append('template', selectedTemplateName);
      if (selectedTemplateId !== 'All') params.append('template_id', selectedTemplateId);
    }
    if (selectedTriggerDescription !== 'All') {
      params.append('trigger', selectedTriggerDescription);
      if (selectedTriggerId !== 'All') params.append('trigger_id', selectedTriggerId);
    }
    if (severityFilter !== 'All') params.append('severity', severityFilter);
    if (periodFilter) params.append('period', periodFilter);
    if (periodFilter === 'custom') {
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);
    }
    return params;
  }, [
    selectedServerId,
    search,
    selectedGroupName,
    selectedGroupId,
    selectedHostName,
    selectedHostId,
    selectedTemplateName,
    selectedTemplateId,
    selectedTriggerDescription,
    selectedTriggerId,
    severityFilter,
    periodFilter,
    startDate,
    endDate
  ]);

  // 5. Fetch Availability Report data
  const fetchAvailability = useCallback(async () => {
    setLoading(true);
    try {
      const params = buildFilterParams();
      const data = await apiFetch(`/api/availability?${params.toString()}`);
      setItems(data.availability || []);
      setIsLive(!!data.is_live);
      setZabbixError(data.error || null);
      setServerUrl(data.server_url || null);
    } catch (err: any) {
      console.error('Failed to fetch availability reports', err);
      setZabbixError(err.message || 'Failed to query availability reports');
    } finally {
      setLoading(false);
    }
  }, [buildFilterParams]);

  // Initial load or when active server changes
  useEffect(() => {
    setSelectedGroupId('All');
    setSelectedGroupName('All');
    setSelectedHostId('All');
    setSelectedHostName('All');
    setSelectedTemplateId('All');
    setSelectedTemplateName('All');
    setSelectedTriggerId('All');
    setSelectedTriggerDescription('All');

    fetchHostGroups();
    fetchHosts('All', 'All');
    fetchTemplates('All', 'All', 'All', 'All');
    fetchTriggers('All', 'All', 'All', 'All', 'All', 'All');
  }, [selectedServerId, fetchHostGroups, fetchHosts, fetchTemplates, fetchTriggers]);

  // Trigger availability fetch whenever any filter changes
  useEffect(() => {
    fetchAvailability();
  }, [fetchAvailability]);

  // Cascading change handlers
  const handleHostGroupChange = (val: string) => {
    if (val === 'All') {
      setSelectedGroupId('All');
      setSelectedGroupName('All');
      setSelectedHostId('All');
      setSelectedHostName('All');
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');
      fetchHosts('All', 'All');
      fetchTemplates('All', 'All', 'All', 'All');
      fetchTriggers('All', 'All', 'All', 'All', 'All', 'All');
    } else {
      const match = hostGroups.find(g => g.groupid === val || g.name === val);
      const gid = match ? match.groupid : val;
      const gname = match ? match.name : val;
      setSelectedGroupId(gid);
      setSelectedGroupName(gname);

      // Reset downstream selections
      setSelectedHostId('All');
      setSelectedHostName('All');
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');

      // Cascade: Fetch all hosts in group, templates attached to hosts in group, and triggers in group
      fetchHosts(gid, gname);
      fetchTemplates(gid, gname, 'All', 'All');
      fetchTriggers('All', 'All', gid, gname, 'All', 'All');
    }
  };

  const handleHostChange = (val: string) => {
    if (val === 'All') {
      setSelectedHostId('All');
      setSelectedHostName('All');
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');
      fetchTemplates(selectedGroupId, selectedGroupName, 'All', 'All');
      fetchTriggers('All', 'All', selectedGroupId, selectedGroupName, 'All', 'All');
    } else {
      const match = hosts.find(h => h.hostid === val || h.name === val || h.host === val);
      const hid = match ? match.hostid : val;
      const hname = match ? (match.name || match.host) : val;
      setSelectedHostId(hid);
      setSelectedHostName(hname);

      // Reset downstream selections
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');

      // Cascade: Fetch ONLY templates attached to this host, and triggers for this host
      fetchTemplates(selectedGroupId, selectedGroupName, hid, hname);
      fetchTriggers('All', 'All', selectedGroupId, selectedGroupName, hid, hname);
    }
  };

  const handleTemplateChange = (val: string) => {
    if (val === 'All') {
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');
      fetchTriggers('All', 'All', selectedGroupId, selectedGroupName, selectedHostId, selectedHostName);
    } else {
      const match = templates.find(t => t.templateid === val || t.name === val);
      const tid = match ? match.templateid : val;
      const tname = match ? match.name : val;
      setSelectedTemplateId(tid);
      setSelectedTemplateName(tname);

      // Reset downstream trigger selection
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');

      // Cascade: Fetch ONLY triggers coming from this selected template
      fetchTriggers(tid, tname, selectedGroupId, selectedGroupName, selectedHostId, selectedHostName);
    }
  };

  const handleTriggerChange = (val: string) => {
    if (val === 'All') {
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');
    } else {
      const match = triggers.find(tr => tr.triggerid === val || tr.description === val);
      setSelectedTriggerId(match ? match.triggerid : val);
      setSelectedTriggerDescription(match ? match.description : val);
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setSelectedGroupId('All');
    setSelectedGroupName('All');
    setSelectedHostId('All');
    setSelectedHostName('All');
    setSelectedTemplateId('All');
    setSelectedTemplateName('All');
    setSelectedTriggerId('All');
    setSelectedTriggerDescription('All');
    setSeverityFilter('All');
    setPeriodFilter('last_30_days');
    setStartDate('');
    setEndDate('');
    fetchHosts('All', 'All');
    fetchTemplates('All', 'All', 'All', 'All');
    fetchTriggers('All', 'All', 'All', 'All', 'All', 'All');
  };

  const handleExport = (format: 'excel' | 'csv') => {
    const token = localStorage.getItem('sla_token');
    const params = buildFilterParams();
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

  const activeServerMeta = availableServers.find(s => s.id === selectedServerId) || availableServers[0];
  const uniqueHostsInTable = new Set(items.map(i => i.host)).size;

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      {/* Header and Server Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-white">Availability Reports</h1>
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
          <p className="text-sm text-slate-400 mt-1">
            Reconstructed host group, host, template, and trigger availability percentages from Zabbix event history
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
            className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-indigo-400" />
            <span>Export Excel</span>
          </button>
          <button
            onClick={() => handleExport('csv')}
            className="flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl text-xs font-semibold text-white transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Connection Notification Banner */}
      {zabbixError ? (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-300">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-rose-200">Zabbix Query Warning</div>
              <div className="text-xs text-rose-300/80 mt-0.5 font-mono">{zabbixError}</div>
              <div className="text-[11px] text-slate-400 mt-1">Check that your Zabbix connection credentials and user group permissions allow reading hosts, templates, triggers, and events.</div>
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
      ) : !isLive ? (
        <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-300">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="text-xs text-amber-200">
              Currently showing demonstration metrics. Connect your on-premises Zabbix server in Settings to query live host groups, hosts, templates, and triggers.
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

      {/* Cascading Filter Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-300 uppercase tracking-wider">
            <Filter className="w-4 h-4 text-indigo-400" />
            <span>Cascading Live Filters</span>
            <span className="text-[11px] text-slate-400 font-normal lowercase">
              (Host Group &rarr; Host &rarr; Attached Templates &rarr; Template Triggers)
            </span>
          </div>

          <button
            onClick={handleResetFilters}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white px-2.5 py-1 hover:bg-slate-800 rounded-lg transition-colors"
            title="Reset all filters"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>

        {/* Search + Reporting Period Row */}
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by host name, host group, template, or trigger text..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500 transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 flex flex-col">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-0.5 flex items-center gap-1">
                <Calendar className="w-3 h-3 text-indigo-400" /> Reporting Period
              </span>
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
                  <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-0.5">Start Date</span>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
                  />
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
                  <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-0.5">End Date</span>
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

        {/* 5-column cascading filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* 1. Host Group */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-indigo-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Server className="w-3 h-3 text-indigo-400" /> 1. Host Group
              </span>
              {loadingGroups && <Loader2 className="w-3 h-3 text-indigo-400 animate-spin" />}
            </div>
            <select
              value={selectedGroupId}
              onChange={(e) => handleHostGroupChange(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="All" className="bg-slate-900">All Host Groups ({hostGroups.length})</option>
              {hostGroups.map((g) => (
                <option key={g.groupid} value={g.groupid} className="bg-slate-900">
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Host (All hosts belonging to selected Host Group, including multi-group hosts) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-cyan-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Monitor className="w-3 h-3 text-cyan-400" /> 2. Host
              </span>
              {loadingHosts && <Loader2 className="w-3 h-3 text-cyan-400 animate-spin" />}
            </div>
            <select
              value={selectedHostId}
              onChange={(e) => handleHostChange(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="All" className="bg-slate-900">
                {selectedGroupId !== 'All' ? `All Hosts in Group (${hosts.length})` : `All Hosts (${hosts.length})`}
              </option>
              {hosts.map((h) => (
                <option key={h.hostid} value={h.hostid} className="bg-slate-900">
                  {h.name || h.host}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Template (Strictly linked to selected Host or Hosts in Group) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-purple-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-purple-400" /> 3. Template
              </span>
              {loadingTemplates && <Loader2 className="w-3 h-3 text-purple-400 animate-spin" />}
            </div>
            <select
              value={selectedTemplateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="All" className="bg-slate-900">
                {selectedHostId !== 'All'
                  ? `All Templates on Host (${templates.length})`
                  : selectedGroupId !== 'All'
                    ? `All Templates in Group (${templates.length})`
                    : `All Templates (${templates.length})`}
              </option>
              {templates.map((t) => (
                <option key={t.templateid} value={t.templateid} className="bg-slate-900">
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Trigger (Strictly from Selected Template) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-amber-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Cpu className="w-3 h-3 text-amber-400" /> 4. Trigger
              </span>
              {loadingTriggers && <Loader2 className="w-3 h-3 text-amber-400 animate-spin" />}
            </div>
            <select
              value={selectedTriggerId}
              onChange={(e) => handleTriggerChange(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer truncate"
              title={selectedTriggerDescription !== 'All' ? selectedTriggerDescription : undefined}
            >
              <option value="All" className="bg-slate-900">
                {selectedTemplateId !== 'All'
                  ? `All Triggers in Template (${triggers.length})`
                  : `All Triggers (${triggers.length})`}
              </option>
              {triggers.map((tr) => (
                <option key={tr.triggerid} value={tr.triggerid} className="bg-slate-900">
                  {tr.description}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Severity Filter */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-rose-500/60 transition-colors">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1 flex items-center gap-1.5">
              <Filter className="w-3 h-3 text-rose-400" /> 5. Severity
            </span>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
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
        </div>

        {/* Hosts in Selected Host Group quick overview bar */}
        {selectedGroupId !== 'All' && (
          <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-semibold flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-cyan-400" />
                Hosts in &ldquo;{selectedGroupName}&rdquo; ({hosts.length})
              </span>
              {selectedHostId !== 'All' && (
                <button
                  onClick={() => handleHostChange('All')}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 underline"
                >
                  Show all hosts in group
                </button>
              )}
            </div>
            {loadingHosts ? (
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" /> Loading hosts in group...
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
                      key={h.hostid}
                      onClick={() => handleHostChange(isSelected ? 'All' : h.hostid)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border ${
                        isSelected
                          ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                          : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-600 hover:text-white'
                      }`}
                      title={
                        h.groups && h.groups.length > 1
                          ? `Groups: ${h.groups.map(g => g.name).join(', ')}`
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

        {/* Active Filter Chips */}
        {(selectedGroupName !== 'All' || selectedHostName !== 'All' || selectedTemplateName !== 'All' || selectedTriggerDescription !== 'All' || severityFilter !== 'All' || search) && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-400 text-[11px] font-medium">Applied Filters:</span>
            {selectedGroupName !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 rounded-lg">
                Group: <strong className="text-white">{selectedGroupName}</strong>
                <button onClick={() => handleHostGroupChange('All')} className="hover:text-rose-400 ml-0.5">&times;</button>
              </span>
            )}
            {selectedHostName !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 rounded-lg">
                Host: <strong className="text-white">{selectedHostName}</strong>
                <button onClick={() => handleHostChange('All')} className="hover:text-rose-400 ml-0.5">&times;</button>
              </span>
            )}
            {selectedTemplateName !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-purple-500/15 border border-purple-500/30 text-purple-300 rounded-lg">
                Template: <strong className="text-white">{selectedTemplateName}</strong>
                <button onClick={() => handleTemplateChange('All')} className="hover:text-rose-400 ml-0.5">&times;</button>
              </span>
            )}
            {selectedTriggerDescription !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500/15 border border-amber-500/30 text-amber-300 rounded-lg max-w-xs truncate">
                Trigger: <strong className="text-white truncate">{selectedTriggerDescription}</strong>
                <button onClick={() => handleTriggerChange('All')} className="hover:text-rose-400 ml-0.5">&times;</button>
              </span>
            )}
            {severityFilter !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-500/15 border border-rose-500/30 text-rose-300 rounded-lg">
                Severity: <strong className="text-white">{severityFilter}</strong>
                <button onClick={() => setSeverityFilter('All')} className="hover:text-rose-400 ml-0.5">&times;</button>
              </span>
            )}
            {search && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-800 border border-slate-700 text-slate-300 rounded-lg">
                Search: &ldquo;{search}&rdquo;
                <button onClick={() => setSearch('')} className="hover:text-rose-400 ml-0.5">&times;</button>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Availability Report Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-white">Availability Data Records</h3>
            <span className="text-xs text-slate-400 font-mono bg-slate-800 px-2 py-0.5 rounded-full">
              {items.length} {items.length === 1 ? 'record' : 'records'}
            </span>
            <span className="text-xs text-cyan-300 font-mono bg-cyan-500/10 border border-cyan-500/20 px-2 py-0.5 rounded-full">
              {uniqueHostsInTable} {uniqueHostsInTable === 1 ? 'host' : 'hosts'}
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
                <th className="px-5 py-4">Host Name &amp; Group / Template</th>
                <th className="px-5 py-4">Trigger Name</th>
                <th className="px-5 py-4">Severity</th>
                <th className="px-5 py-4">Availability (%)</th>
                <th className="px-5 py-4">OK / Problem Duration</th>
                <th className="px-5 py-4">Incidents</th>
                <th className="px-5 py-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-400 mx-auto mb-2" />
                    Fetching availability metrics from {activeServerMeta?.name || 'Zabbix'}...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    No availability records found matching the selected host group, host, template, or trigger filters.
                    <div className="mt-2">
                      <button
                        onClick={handleResetFilters}
                        className="text-xs text-indigo-400 hover:text-indigo-300 underline"
                      >
                        Reset filters to view all records
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => {
                  const rowKey = `${item.hostid || item.host}-${item.triggerid || item.trigger}-${idx}`;
                  const isExpanded = expandedRow === rowKey;
                  const allGroupsTooltip = Array.isArray(item.groups) && item.groups.length > 0
                    ? item.groups.join(', ')
                    : item.group;
                  return (
                    <React.Fragment key={rowKey}>
                      <tr className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-5 py-4">
                          <div className="font-semibold text-white">{item.host}</div>
                          <div className="text-xs text-indigo-400 mt-0.5" title={allGroupsTooltip}>
                            {item.group}
                          </div>
                          {item.template && (
                            <div className="text-[11px] text-purple-400 mt-0.5 font-mono">
                              Template: {item.template}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-4 text-slate-200 max-w-sm truncate" title={item.trigger}>
                          {item.trigger}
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
                          <div className="font-mono tabular-nums font-bold text-emerald-400 mb-1.5">
                            {item.availability_pct}%
                          </div>
                          <div className="w-36 h-2 bg-rose-500/30 rounded-full overflow-hidden flex">
                            <div className="bg-emerald-500 h-full transition-all duration-300" style={{ width: `${item.availability_pct}%` }} />
                          </div>
                        </td>
                        <td className="px-5 py-4 font-mono text-xs">
                          <div className="text-emerald-400">OK: {item.ok_duration}</div>
                          <div className="text-rose-400 mt-0.5">Problem: {item.problem_duration}</div>
                        </td>
                        <td className="px-5 py-4 font-mono tabular-nums text-slate-300">
                          {item.incidents}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <button
                            onClick={() => setExpandedRow(isExpanded ? null : rowKey)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition-colors"
                          >
                            <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-950/60">
                          <td colSpan={7} className="px-8 py-4">
                            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-3">
                              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                                Historical Outage Analysis &mdash; {item.host} ({item.period})
                              </h4>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-400">Trigger &amp; Membership</div>
                                  <div className="text-white font-medium mt-1" title={item.trigger}>{item.trigger}</div>
                                  <div className="text-indigo-400 mt-1">All Host Groups: {allGroupsTooltip}</div>
                                  {item.template && (
                                    <div className="text-purple-400 mt-0.5">Template: {item.template}</div>
                                  )}
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-400">Total Outage Time</div>
                                  <div className="text-rose-400 font-semibold mt-1">{item.problem_duration}</div>
                                  <div className="text-slate-400 mt-0.5">Unavailability: {item.unavailability_pct}%</div>
                                  <div className="text-slate-400 mt-0.5">Total Window: {item.total_duration}</div>
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-400">Data Source Status</div>
                                  <div className="text-emerald-400 font-semibold mt-1 flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {isLive ? 'Live Zabbix Event History' : 'Demonstration Data Set'}
                                  </div>
                                  <div className="text-slate-400 mt-0.5 font-mono text-[11px]">
                                    {serverUrl || 'zabbix.enterprise.local'}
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
