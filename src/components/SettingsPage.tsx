import React, { useEffect, useState } from 'react';
import { Server, Settings, CheckCircle2, Shield, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { ZabbixConnection } from '../types';

export const SettingsPage: React.FC = () => {
  const [connections, setConnections] = useState<ZabbixConnection[]>([]);
  const [settings, setSettings] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  // New connection form
  const [showConnModal, setShowConnModal] = useState(false);
  const [connName, setConnName] = useState('');
  const [frontendUrl, setFrontendUrl] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [apiToken, setApiToken] = useState('');

  const fetchData = async () => {
    try {
      const token = localStorage.getItem('sla_token');
      const [connRes, setsRes] = await Promise.all([
        fetch('/api/zabbix/connections', { headers: { 'Authorization': `Bearer ${token}` } }),
        fetch('/api/settings', { headers: { 'Authorization': `Bearer ${token}` } })
      ]);
      const connData = await connRes.json();
      const setsData = await setsRes.json();
      if (connRes.ok) setConnections(connData.connections);
      if (setsRes.ok) setSettings(setsData.settings);
    } catch (err) {
      console.error('Failed to load settings', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleTestConn = async (id: string) => {
    try {
      const token = localStorage.getItem('sla_token');
      const res = await fetch(`/api/zabbix/connections/${id}/test`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Connection test failed');
      alert(data.message);
      fetchData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleAddConn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const token = localStorage.getItem('sla_token');
      const res = await fetch('/api/zabbix/connections', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ name: connName, frontend_url: frontendUrl, api_url: apiUrl, api_token: apiToken })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add connection');
      setSuccess('Zabbix connection added successfully');
      setShowConnModal(false);
      setConnName('');
      setFrontendUrl('');
      setApiUrl('');
      setApiToken('');
      fetchData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteConn = async (id: string) => {
    if (!confirm('Are you sure you want to delete this Zabbix connection?')) return;
    try {
      const token = localStorage.getItem('sla_token');
      await fetch(`/api/zabbix/connections/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      fetchData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const token = localStorage.getItem('sla_token');
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ settings })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save settings');
      setSuccess('Platform settings saved successfully');
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="p-8 space-y-8 max-w-[1600px] mx-auto">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Platform Settings & Zabbix Connections</h1>
        <p className="text-sm text-slate-400 mt-1">Configure Zabbix JSON-RPC API endpoints, authentication tokens, and general platform parameters</p>
      </div>

      {error && <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs">{error}</div>}
      {success && <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-xs flex items-center gap-2"><CheckCircle2 className="w-4 h-4"/>{success}</div>}

      {/* Zabbix Connections Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Zabbix Server Connections</h3>
              <p className="text-xs text-slate-400">Native JSON-RPC API endpoint configurations</p>
            </div>
          </div>
          <button
            onClick={() => setShowConnModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition-colors shadow-lg shadow-indigo-600/20"
          >
            <Plus className="w-4 h-4" />
            <span>Add Connection</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {connections.map((c) => (
            <div key={c.id} className="bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="font-bold text-white text-base">{c.name}</div>
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  c.is_connected ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' : 'bg-rose-500/10 text-rose-400 border border-rose-500/25'
                }`}>
                  {c.is_connected ? `Connected (${c.detected_version})` : 'Disconnected'}
                </span>
              </div>

              <div className="space-y-1.5 text-xs font-mono text-slate-400">
                <div>Frontend: <span className="text-slate-200">{c.frontend_url}</span></div>
                <div>API URL: <span className="text-slate-200">{c.api_url}</span></div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-900">
                <button
                  onClick={() => handleTestConn(c.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Test Connection</span>
                </button>
                <button
                  onClick={() => handleDeleteConn(c.id)}
                  className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
                  title="Delete Connection"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* General Platform Settings */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-purple-600/20 border border-purple-500/30 flex items-center justify-center text-purple-400">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">General & Security Settings</h3>
            <p className="text-xs text-slate-400">Organization details and session policies</p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4 max-w-2xl">
          <div>
            <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Application Name</label>
            <input
              type="text"
              value={settings.app_name || ''}
              onChange={(e) => setSettings({ ...settings, app_name: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Organization Name</label>
            <input
              type="text"
              value={settings.organization_name || ''}
              onChange={(e) => setSettings({ ...settings, organization_name: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Default Timezone</label>
            <input
              type="text"
              value={settings.default_timezone || 'UTC'}
              onChange={(e) => setSettings({ ...settings, default_timezone: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
            />
          </div>

          <button
            type="submit"
            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition-colors shadow-lg shadow-indigo-600/20"
          >
            Save Settings
          </button>
        </form>
      </div>

      {/* Add Connection Modal */}
      {showConnModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-4">Add Zabbix Server Connection</h3>
            <form onSubmit={handleAddConn} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Connection Name</label>
                <input
                  type="text"
                  value={connName}
                  onChange={(e) => setConnName(e.target.value)}
                  required
                  placeholder="Primary Zabbix 7.0 LTS"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Zabbix Frontend URL</label>
                <input
                  type="url"
                  value={frontendUrl}
                  onChange={(e) => setFrontendUrl(e.target.value)}
                  required
                  placeholder="https://zabbix.yourcompany.com"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Zabbix API URL (JSON-RPC)</label>
                <input
                  type="url"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  required
                  placeholder="https://zabbix.yourcompany.com/api_jsonrpc.php"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">API Token</label>
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  required
                  placeholder="Zabbix API Bearer token"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setShowConnModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-xl text-xs font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-medium transition-colors"
                >
                  Save Connection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
