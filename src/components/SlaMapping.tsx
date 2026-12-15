import React, { useEffect, useState } from 'react';
import { GitBranch, Server, Activity, Cpu, CheckCircle2, AlertTriangle, Layers, ExternalLink } from 'lucide-react';

interface SlaMappingProps {
  selectedSlaId?: string;
  selectedServerId?: string;
}

export const SlaMapping: React.FC<SlaMappingProps> = ({ selectedSlaId = 'sla-1', selectedServerId }) => {
  const [mappingData, setMappingData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'tree' | 'table'>('tree');

  useEffect(() => {
    const fetchMapping = async () => {
      try {
        const token = localStorage.getItem('sla_token');
        const param = selectedServerId ? `?server_id=${encodeURIComponent(selectedServerId)}` : '';
        const res = await fetch(`/api/slas/${selectedSlaId}/mapping${param}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (res.ok) setMappingData(data);
      } catch (err) {
        console.error('Failed to fetch source mapping', err);
      } finally {
        setLoading(false);
      }
    };
    fetchMapping();
  }, [selectedSlaId, selectedServerId]);

  if (loading || !mappingData) {
    return <div className="p-8 text-center text-slate-400 text-sm">Loading source mapping hierarchy...</div>;
  }

  const { sla, source_mapping, tree } = mappingData;

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">SLA Source-of-Truth Mapping</h1>
          <p className="text-sm text-slate-400 mt-1">Complete end-to-end monitoring topology: SLA → Business Service → Trigger Expression → Host Item</p>
        </div>
        <div className="flex items-center gap-2 p-1 bg-slate-900 border border-slate-800 rounded-xl">
          <button
            onClick={() => setViewMode('tree')}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors ${viewMode === 'tree' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}
          >
            Topology Tree View
          </button>
          <button
            onClick={() => setViewMode('table')}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors ${viewMode === 'table' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}
          >
            Detailed Table View
          </button>
        </div>
      </div>

      {/* SLA Info Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs uppercase tracking-wider font-semibold text-indigo-400">Selected SLA Target</span>
            <span className="text-slate-600">•</span>
            <span className="text-xs text-emerald-400 font-semibold">{source_mapping.verification_status}</span>
          </div>
          <h2 className="text-xl font-bold text-white">{sla.name}</h2>
          <p className="text-xs text-slate-400 mt-1">Associated Zabbix Service: <span className="text-slate-200 font-medium">{sla.service_name}</span></p>
        </div>
        <div className="flex items-center gap-6 bg-slate-950/60 p-4 rounded-xl border border-slate-800">
          <div>
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Target SLO</div>
            <div className="text-lg font-bold font-mono text-white mt-0.5">{sla.target_sli}%</div>
          </div>
          <div className="w-px h-8 bg-slate-800" />
          <div>
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Achieved SLI</div>
            <div className="text-lg font-bold font-mono text-emerald-400 mt-0.5">{sla.achieved_sli}%</div>
          </div>
        </div>
      </div>

      {viewMode === 'tree' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 space-y-6 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4 flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-indigo-400" />
            <span>Zabbix Monitoring Topology Tree</span>
          </h3>

          <div className="space-y-4 font-mono text-sm">
            {/* Level 1: SLA */}
            <div className="p-4 bg-slate-950 border border-indigo-500/30 rounded-xl flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center font-bold">1</div>
                <div>
                  <div className="text-white font-sans font-bold">{tree.name}</div>
                  <div className="text-xs text-slate-400 font-sans">Zabbix SLA Definition</div>
                </div>
              </div>
              <span className="text-xs text-indigo-400 bg-indigo-500/10 px-3 py-1 rounded-full border border-indigo-500/20">Root SLA</span>
            </div>

            {/* Level 2: Service */}
            <div className="pl-8 relative before:absolute before:left-4 before:top-0 before:bottom-0 before:w-px before:bg-slate-800">
              {tree.children?.map((svc: any, i: number) => (
                <div key={i} className="space-y-4 mt-4">
                  <div className="p-4 bg-slate-950 border border-blue-500/30 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center font-bold">2</div>
                      <div>
                        <div className="text-white font-sans font-bold">{svc.name}</div>
                        <div className="text-xs text-slate-400 font-sans">Tags: {svc.tags}</div>
                      </div>
                    </div>
                    <span className="text-xs text-blue-400 bg-blue-500/10 px-3 py-1 rounded-full border border-blue-500/20">Business Service</span>
                  </div>

                  {/* Level 3: Triggers */}
                  <div className="pl-8 relative before:absolute before:left-4 before:top-0 before:bottom-0 before:w-px before:bg-slate-800">
                    {svc.children?.map((trg: any, j: number) => (
                      <div key={j} className="space-y-4 mt-4">
                        <div className="p-4 bg-slate-950 border border-amber-500/30 rounded-xl">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-lg bg-amber-600/20 text-amber-400 flex items-center justify-center font-bold">3</div>
                              <div>
                                <div className="text-white font-sans font-bold">{trg.name}</div>
                                <div className="text-xs text-amber-400/90 font-sans">Status: {trg.status}</div>
                              </div>
                            </div>
                            <span className="text-xs text-amber-400 bg-amber-500/10 px-3 py-1 rounded-full border border-amber-500/20">Zabbix Trigger</span>
                          </div>
                          <div className="text-xs text-slate-400 bg-slate-900 p-3 rounded-lg border border-slate-800 mt-2">
                            Expression: <span className="text-slate-200">{trg.expression}</span>
                          </div>
                        </div>

                        {/* Level 4: Hosts */}
                        <div className="pl-8 relative before:absolute before:left-4 before:top-0 before:bottom-0 before:w-px before:bg-slate-800">
                          {trg.children?.map((hst: any, k: number) => (
                            <div key={k} className="space-y-4 mt-4">
                              <div className="p-4 bg-slate-950 border border-purple-500/30 rounded-xl flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-lg bg-purple-600/20 text-purple-400 flex items-center justify-center font-bold">4</div>
                                  <div>
                                    <div className="text-white font-sans font-bold">{hst.name}</div>
                                    <div className="text-xs text-slate-400 font-sans">Host Group: {hst.group}</div>
                                  </div>
                                </div>
                                <span className="text-xs text-purple-400 bg-purple-500/10 px-3 py-1 rounded-full border border-purple-500/20">Monitored Host</span>
                              </div>

                              {/* Level 5: Items */}
                              <div className="pl-8 relative before:absolute before:left-4 before:top-0 before:bottom-0 before:w-px before:bg-slate-800">
                                {hst.children?.map((itm: any, l: number) => (
                                  <div key={l} className="mt-4 p-4 bg-slate-950 border border-emerald-500/30 rounded-xl flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                      <div className="w-8 h-8 rounded-lg bg-emerald-600/20 text-emerald-400 flex items-center justify-center font-bold">5</div>
                                      <div>
                                        <div className="text-white font-sans font-bold">{itm.name}</div>
                                        <div className="text-xs text-emerald-400 font-sans">Key: {itm.key}</div>
                                      </div>
                                    </div>
                                    <span className="text-xs text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20">Zabbix Item</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-950/80 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
                <tr>
                  <th className="px-5 py-4">SLA Name</th>
                  <th className="px-5 py-4">Service Name</th>
                  <th className="px-5 py-4">Service Tags</th>
                  <th className="px-5 py-4">Trigger Name & Expression</th>
                  <th className="px-5 py-4">Host Name</th>
                  <th className="px-5 py-4">Item Key</th>
                  <th className="px-5 py-4">Verification Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                <tr className="hover:bg-slate-800/40 transition-colors">
                  <td className="px-5 py-4 font-semibold text-white">{source_mapping.sla_name}</td>
                  <td className="px-5 py-4 text-slate-200">{source_mapping.service_name}</td>
                  <td className="px-5 py-4 font-mono text-xs text-slate-400">{source_mapping.service_tags}</td>
                  <td className="px-5 py-4">
                    <div className="text-white font-medium">{source_mapping.trigger_name}</div>
                    <div className="text-xs font-mono text-slate-400 mt-0.5 truncate max-w-xs">{source_mapping.trigger_expr}</div>
                  </td>
                  <td className="px-5 py-4 font-mono text-xs text-indigo-400">{source_mapping.host_name}</td>
                  <td className="px-5 py-4 font-mono text-xs text-slate-300">{source_mapping.item_key}</td>
                  <td className="px-5 py-4">
                    <span className="px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 rounded-full text-xs font-semibold">
                      {source_mapping.verification_status}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
