import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Download,
  Filter,
  Server,
  Layers,
  Cpu,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Loader2
} from 'lucide-react';
import { AvailabilityItem, ZabbixServerOption, HostGroupOption, TemplateOption, TriggerOption } from '../types';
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

  // Search and severity filters
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('All');

  // Cascading Dropdown States (holding both ID and Name for optimal querying)
  const [hostGroups, setHostGroups] = useState<HostGroupOption[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState('All');
  const [selectedGroupName, setSelectedGroupName] = useState('All');
  const [loadingGroups, setLoadingGroups] = useState(false);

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

  // 2. Fetch live Templates (cascaded by selected Host Group)
  const fetchTemplates = useCallback(async (groupId: string, groupName: string) => {
    setLoadingTemplates(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      if (groupId !== 'All') {
        params.append('group_id', groupId);
        params.append('group_name', groupName);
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

  // 3. Fetch live Triggers (strictly cascaded by selected Template and Host Group)
  const fetchTriggers = useCallback(async (templateId: string, templateName: string, groupId: string) => {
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

  // 4. Fetch Availability Report data
  const fetchAvailability = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedServerId) params.append('server_id', selectedServerId);
      if (search) params.append('search', search);
      if (selectedGroupName !== 'All') {
        params.append('group', selectedGroupName);
        if (selectedGroupId !== 'All') params.append('group_id', selectedGroupId);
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
  }, [
    selectedServerId,
    search,
    selectedGroupName,
    selectedGroupId,
    selectedTemplateName,
    selectedTemplateId,
    selectedTriggerDescription,
    selectedTriggerId,
    severityFilter
  ]);

  // Initial load or when active server changes:
  // Reload host groups and initial templates, and reset child filters
  useEffect(() => {
    setSelectedGroupId('All');
    setSelectedGroupName('All');
    setSelectedTemplateId('All');
    setSelectedTemplateName('All');
    setSelectedTriggerId('All');
    setSelectedTriggerDescription('All');

    fetchHostGroups();
    fetchTemplates('All', 'All');
    fetchTriggers('All', 'All', 'All');
  }, [selectedServerId, fetchHostGroups, fetchTemplates, fetchTriggers]);

  // Trigger availability fetch whenever any filter changes
  useEffect(() => {
    fetchAvailability();
  }, [fetchAvailability]);

  // Handlers for cascading selections
  const handleHostGroupChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === 'All') {
      setSelectedGroupId('All');
      setSelectedGroupName('All');
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');
      fetchTemplates('All', 'All');
      fetchTriggers('All', 'All', 'All');
    } else {
      const match = hostGroups.find(g => g.groupid === val || g.name === val);
      const gid = match ? match.groupid : val;
      const gname = match ? match.name : val;
      setSelectedGroupId(gid);
      setSelectedGroupName(gname);

      // Reset downstream selections
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');

      // Fetch templates linked to this group
      fetchTemplates(gid, gname);
      // Fetch triggers for this group
      fetchTriggers('All', 'All', gid);
    }
  };

  const handleTemplateChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === 'All') {
      setSelectedTemplateId('All');
      setSelectedTemplateName('All');
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');
      fetchTriggers('All', 'All', selectedGroupId);
    } else {
      const match = templates.find(t => t.templateid === val || t.name === val);
      const tid = match ? match.templateid : val;
      const tname = match ? match.name : val;
      setSelectedTemplateId(tid);
      setSelectedTemplateName(tname);

      // Reset downstream trigger selection
      setSelectedTriggerId('All');
      setSelectedTriggerDescription('All');

      // Fetch only triggers belonging to this selected template
      fetchTriggers(tid, tname, selectedGroupId);
    }
  };

  const handleTriggerChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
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
    setSelectedTemplateId('All');
    setSelectedTemplateName('All');
    setSelectedTriggerId('All');
    setSelectedTriggerDescription('All');
    setSeverityFilter('All');
    fetchTemplates('All', 'All');
    fetchTriggers('All', 'All', 'All');
  };

  const handleExportExcel = () => {
    const token = localStorage.getItem('sla_token');
    const params = new URLSearchParams();
    params.append('type', 'availability');
    params.append('token', token || '');
    if (selectedServerId) params.append('server_id', selectedServerId);
    if (search) params.append('search', search);
    if (selectedGroupName !== 'All') {
      params.append('group', selectedGroupName);
      if (selectedGroupId !== 'All') params.append('group_id', selectedGroupId);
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
    window.open(`/api/export/excel?${params.toString()}`, '_blank');
  };

  const handleExportCsv = () => {
    const token = localStorage.getItem('sla_token');
    const params = new URLSearchParams();
    params.append('type', 'availability');
    params.append('token', token || '');
    if (selectedServerId) params.append('server_id', selectedServerId);
    if (search) params.append('search', search);
    if (selectedGroupName !== 'All') {
      params.append('group', selectedGroupName);
      if (selectedGroupId !== 'All') params.append('group_id', selectedGroupId);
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
    window.open(`/api/export/csv?${params.toString()}`, '_blank');
  };

  const activeServerMeta = availableServers.find(s => s.id === selectedServerId) || availableServers[0];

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
            Reconstructed host group, template, and trigger availability percentages from Zabbix event history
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

      {/* Connection Notification Banner */}
      {zabbixError ? (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-300">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-sm text-rose-200">Zabbix Query Warning</div>
              <div className="text-xs text-rose-300/80 mt-0.5 font-mono">{zabbixError}</div>
              <div className="text-[11px] text-slate-400 mt-1">Check that your Zabbix connection credentials and user group permissions allow reading hosts and triggers.</div>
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
              Currently showing demonstration metrics. Connect your on-premises Zabbix server in Settings to query live host groups, templates, and triggers.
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
        <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-300 uppercase tracking-wider">
            <Filter className="w-4 h-4 text-indigo-400" />
            <span>Cascading Live Filters</span>
            <span className="text-[11px] text-slate-400 font-normal lowercase">
              (Host Group &rarr; Linked Templates &rarr; Template Triggers)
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

        {/* Search bar */}
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by host name, group, template, or trigger text..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500 transition-colors"
          />
        </div>

        {/* 4-column cascading filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
              onChange={handleHostGroupChange}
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

          {/* 2. Template (Filtered by Host Group) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-purple-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-purple-400" /> 2. Template
              </span>
              {loadingTemplates && <Loader2 className="w-3 h-3 text-purple-400 animate-spin" />}
            </div>
            <select
              value={selectedTemplateId}
              onChange={handleTemplateChange}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="All" className="bg-slate-900">
                {selectedGroupId !== 'All' ? `All Templates in Group (${templates.length})` : `All Templates (${templates.length})`}
              </option>
              {templates.map((t) => (
                <option key={t.templateid} value={t.templateid} className="bg-slate-900">
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Trigger (Strictly Filtered by Selected Template) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-amber-500/60 transition-colors">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                <Cpu className="w-3 h-3 text-amber-400" /> 3. Trigger
              </span>
              {loadingTriggers && <Loader2 className="w-3 h-3 text-amber-400 animate-spin" />}
            </div>
            <select
              value={selectedTriggerId}
              onChange={handleTriggerChange}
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

          {/* 4. Severity Filter */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 flex flex-col focus-within:border-rose-500/60 transition-colors">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1 flex items-center gap-1.5">
              <Filter className="w-3 h-3 text-rose-400" /> 4. Severity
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
            </select>
          </div>
        </div>

        {/* Active Filter Chips */}
        {(selectedGroupName !== 'All' || selectedTemplateName !== 'All' || selectedTriggerDescription !== 'All' || severityFilter !== 'All' || search) && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-400 text-[11px] font-medium">Applied Filters:</span>
            {selectedGroupName !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 rounded-lg">
                Group: <strong className="text-white">{selectedGroupName}</strong>
                <button
                  onClick={() => handleHostGroupChange({ target: { value: 'All' } } as any)}
                  className="hover:text-rose-400 ml-0.5"
                >&times;</button>
              </span>
            )}
            {selectedTemplateName !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-purple-500/15 border border-purple-500/30 text-purple-300 rounded-lg">
                Template: <strong className="text-white">{selectedTemplateName}</strong>
                <button
                  onClick={() => handleTemplateChange({ target: { value: 'All' } } as any)}
                  className="hover:text-rose-400 ml-0.5"
                >&times;</button>
              </span>
            )}
            {selectedTriggerDescription !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500/15 border border-amber-500/30 text-amber-300 rounded-lg max-w-xs truncate">
                Trigger: <strong className="text-white truncate">{selectedTriggerDescription}</strong>
                <button
                  onClick={() => handleTriggerChange({ target: { value: 'All' } } as any)}
                  className="hover:text-rose-400 ml-0.5"
                >&times;</button>
              </span>
            )}
            {severityFilter !== 'All' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-500/15 border border-rose-500/30 text-rose-300 rounded-lg">
                Severity: <strong className="text-white">{severityFilter}</strong>
                <button
                  onClick={() => setSeverityFilter('All')}
                  className="hover:text-rose-400 ml-0.5"
                >&times;</button>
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
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-white">Availability Data Records</h3>
            <span className="text-xs text-slate-400 font-mono bg-slate-800 px-2 py-0.5 rounded-full">
              {items.length} {items.length === 1 ? 'record' : 'records'}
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
                <th className="px-5 py-4">Host Name & Group / Template</th>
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
                    No availability records found matching the selected host group, template, or trigger filters.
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
                  const rowKey = `${item.host}-${item.trigger}-${idx}`;
                  const isExpanded = expandedRow === rowKey;
                  return (
                    <React.Fragment key={rowKey}>
                      <tr className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-5 py-4">
                          <div className="font-semibold text-white">{item.host}</div>
                          <div className="text-xs text-indigo-400 mt-0.5">{item.group}</div>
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
                            'bg-purple-500/10 text-purple-400 border border-purple-500/25'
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
                            <span>{isExpanded ? 'Hide Incidents' : 'View Incidents'}</span>
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-950/60">
                          <td colSpan={7} className="px-8 py-4">
                            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-3">
                              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                                Historical Outage Analysis &mdash; {item.host}
                              </h4>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-400">Trigger Definition</div>
                                  <div className="text-white font-medium mt-1 truncate" title={item.trigger}>{item.trigger}</div>
                                  <div className="text-indigo-400 mt-0.5">Host Group: {item.group}</div>
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-400">Total Outage Time</div>
                                  <div className="text-rose-400 font-semibold mt-1">{item.problem_duration}</div>
                                  <div className="text-slate-400 mt-0.5">Unavailability: {item.unavailability_pct}%</div>
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-400">Data Source Status</div>
                                  <div className="text-emerald-400 font-semibold mt-1 flex items-center gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {isLive ? 'Live Zabbix API Stream' : 'Demonstration Data Set'}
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
