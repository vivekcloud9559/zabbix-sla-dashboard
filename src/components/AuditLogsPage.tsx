import React, { useEffect, useState } from 'react';
import { FileText, Shield, Calendar } from 'lucide-react';
import { AuditLog } from '../types';

export const AuditLogsPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        const token = localStorage.getItem('sla_token');
        const res = await fetch('/api/audit-logs', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (res.ok) setLogs(data.logs);
      } catch (err) {
        console.error('Failed to fetch audit logs', err);
      } finally {
        setLoading(false);
      }
    };
    fetchLogs();
  }, []);

  return (
    <div className="p-8 space-y-6 max-w-[1600px] mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Platform Audit Logs</h1>
        <p className="text-sm text-slate-400 mt-1">Immutable security event logging for logins, role modifications, settings changes, and API actions</p>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-950/80 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-5 py-4">Timestamp (UTC)</th>
                <th className="px-5 py-4">Username</th>
                <th className="px-5 py-4">Action</th>
                <th className="px-5 py-4">Details</th>
                <th className="px-5 py-4">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-500">
                    No audit log events recorded yet.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-4 font-mono text-xs text-slate-400">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="px-5 py-4 font-semibold text-white">@{log.username}</td>
                    <td className="px-5 py-4">
                      <span className="px-3 py-1 bg-indigo-500/10 text-indigo-400 border border-indigo-500/25 rounded-full text-xs font-semibold font-mono">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-slate-300 text-xs">{log.details}</td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-500">{log.ip_address}</td>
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
