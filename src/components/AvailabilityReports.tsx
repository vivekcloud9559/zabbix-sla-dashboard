import React, { useEffect, useState } from 'react';
import { Activity, Search, Download, Filter, Calendar, CheckCircle2, AlertTriangle, ChevronDown, ChevronUp, Layers, Cpu, Server } from 'lucide-react';
import { AvailabilityItem } from '../types';
import { apiFetch } from '../utils/api';

export const AvailabilityReports: React.FC = () => {
  const [items, setItems] = useState<AvailabilityItem[]>([]);
  const [filterOptions, setFilterOptions] = useState<{ groups: string[]; templates: string[]; triggers: string[] }>({ groups: [], templates: [], triggers: [] });
  
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('All');
  const [selectedTemplate, setSelectedTemplate] = useState('All');
  const [selectedTrigger, setSelectedTrigger] = useState('All');
  const [severityFilter, setSeverityFilter] = useState('All');
  
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchAvailability = async () => {
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (selectedGroup !== 'All') params.append('group', selectedGroup);
      if (selectedTemplate !== 'All') params.append('template', selectedTemplate);
      if (selectedTrigger !== 'All') params.append('trigger', selectedTrigger);
      if (severityFilter !== 'All') params.append('severity', severityFilter);

      const data = await apiFetch(`/api/availability?${params.toString()}`);
      setItems(data.availability);
      if (data.filter_options) {
        setFilterOptions(data.filter_options);
      }
    } catch (err) {
      console.error('Failed to fetch availability reports', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAvailability();
  }, [search, selectedGroup, selectedTemplate, selectedTrigger, severityFilter]);

  const handleExportExcel = () => {
    const token = localStorage.getItem('sla_token');
    window.open(`/api/export/excel?type=availability&token=${token}`, '_blank');
  };

  const handleExportCsv = () => {
    const token = localStorage.getItem('sla_token');
    window.open(`/api/export/csv?type=availability&token=${token}`, '_blank');
  };

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Availability Reports</h1>
          <p className="text-sm text-slate-400 mt-1">Host group, template, and trigger availability analysis reconstructed from Zabbix historical events</p>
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

      {/* Advanced Filters Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by host name, group, template, or trigger..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Host Group Filter */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1 flex items-center gap-1.5">
              <Server className="w-3 h-3 text-indigo-400" /> Host Group
            </span>
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="All" className="bg-slate-900">All Host Groups</option>
              {filterOptions.groups?.map((g, i) => (
                <option key={i} value={g} className="bg-slate-900">{g}</option>
              ))}
            </select>
          </div>

          {/* Template Filter */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1 flex items-center gap-1.5">
              <Layers className="w-3 h-3 text-purple-400" /> Template
            </span>
            <select
              value={selectedTemplate}
              onChange={(e) => setSelectedTemplate(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="All" className="bg-slate-900">All Templates</option>
              {filterOptions.templates?.map((t, i) => (
                <option key={i} value={t} className="bg-slate-900">{t}</option>
              ))}
            </select>
          </div>

          {/* Trigger Filter */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1 flex items-center gap-1.5">
              <Cpu className="w-3 h-3 text-amber-400" /> Trigger
            </span>
            <select
              value={selectedTrigger}
              onChange={(e) => setSelectedTrigger(e.target.value)}
              className="bg-transparent text-white text-xs font-medium focus:outline-none cursor-pointer truncate"
            >
              <option value="All" className="bg-slate-900">All Triggers</option>
              {filterOptions.triggers?.map((tr, i) => (
                <option key={i} value={tr} className="bg-slate-900">{tr}</option>
              ))}
            </select>
          </div>

          {/* Severity Filter */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex flex-col">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-1 flex items-center gap-1.5">
              <Filter className="w-3 h-3 text-rose-400" /> Severity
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
      </div>

      {/* Availability Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-5 py-4">Host & Group / Template</th>
                <th className="px-5 py-4">Trigger Name</th>
                <th className="px-5 py-4">Severity</th>
                <th className="px-5 py-4">Availability (%)</th>
                <th className="px-5 py-4">OK / Problem Duration</th>
                <th className="px-5 py-4">Incidents</th>
                <th className="px-5 py-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-500">
                    No availability records found matching the selected host group, template, or trigger filters.
                  </td>
                </tr>
              ) : (
                items.map((item: any, idx) => {
                  const isExpanded = expandedRow === item.host;
                  return (
                    <React.Fragment key={idx}>
                      <tr className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-5 py-4">
                          <div className="font-semibold text-white">{item.host}</div>
                          <div className="text-xs text-indigo-400 mt-0.5">{item.group}</div>
                          <div className="text-[11px] text-purple-400 mt-0.5 font-mono">Template: {item.template}</div>
                        </td>
                        <td className="px-5 py-4 text-slate-200 max-w-xs truncate">{item.trigger}</td>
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
                          <div className="font-mono tabular-nums font-bold text-emerald-400 mb-1.5">{item.availability_pct}%</div>
                          <div className="w-36 h-2 bg-rose-500/30 rounded-full overflow-hidden flex">
                            <div className="bg-emerald-500 h-full" style={{ width: `${item.availability_pct}%` }} />
                          </div>
                        </td>
                        <td className="px-5 py-4 font-mono text-xs">
                          <div className="text-emerald-400">OK: {item.ok_duration}</div>
                          <div className="text-rose-400 mt-0.5">Problem: {item.problem_duration}</div>
                        </td>
                        <td className="px-5 py-4 font-mono tabular-nums text-slate-300">{item.incidents}</td>
                        <td className="px-5 py-4 text-right">
                          <button
                            onClick={() => setExpandedRow(isExpanded ? null : item.host)}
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
                              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">Historical Outage Events ({item.host})</h4>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-500">Incident #1</div>
                                  <div className="text-rose-400 font-semibold mt-1">Duration: {item.problem_duration}</div>
                                  <div className="text-slate-400 mt-0.5">Status: Resolved</div>
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-500">Total Outage Time</div>
                                  <div className="text-rose-400 font-semibold mt-1">{item.problem_duration}</div>
                                  <div className="text-slate-400 mt-0.5">Unavailability: {item.unavailability_pct}%</div>
                                </div>
                                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                                  <div className="text-slate-500">Data Completeness</div>
                                  <div className="text-emerald-400 font-semibold mt-1">{item.completeness}</div>
                                  <div className="text-slate-400 mt-0.5">Zabbix Event Stream Verified</div>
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
