import React, { useEffect, useState } from 'react';
import { Server, Settings, CheckCircle2, Shield, Plus, RefreshCw, Trash2, Edit3, AlertCircle, Loader2 } from 'lucide-react';
import { ZabbixConnection } from '../types';

export const SettingsPage: React.FC = () => {
  const [connections, setConnections] = useState<ZabbixConnection[]>([]);
  const [settings, setSettings] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);

  // Connection modal state
  const [showConnModal, setShowConnModal] = useState(false);
  const [editingConnId, setEditingConnId] = useState<string | null>(null);
  const [connName, setConnName] = useState('');
  const [frontendUrl, setFrontendUrl] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [timeoutSec, setTimeoutSec] = useState('30');
  const [tlsVerification, setTlsVerification] = useState(false); // false = ignore SSL errors for on-prem self-signed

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

  const openAddModal = () => {
    setEditingConnId(null);
    setConnName('');
    setFrontendUrl('');
    setApiUrl('');
    setApiToken('');
    setTimeoutSec('30');
    setTlsVerification(false);
    setShowConnModal(true);
  };

  const openEditModal = (conn: ZabbixConnection) => {
    setEditingConnId(conn.id);
    setConnName(conn.name);
    setFrontendUrl(conn.frontend_url);
    setApiUrl(conn.api_url);
    setApiToken(''); // keep blank unless user wants to change
    setTimeoutSec(String(conn.timeout || 30));
    setTlsVerification(conn.tls_verification === 1);
    setShowConnModal(true);
  };

  const handleTestConn = async (id: string) => {
    setTestingId(id);
    setError('');
    setSuccess('');
    try {
      const token = localStorage.getItem('sla_token');
      const res = await fetch(`/api/zabbix/connections/${id}/test`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Connection test failed');
      setSuccess(data.message || `Successfully connected to Zabbix ${data.version}`);
      fetchData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTestingId(null);
    }
  };

  const handleSaveConn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const token = localStorage.getItem('sla_token');
      const payload: any = {
        name: connName,
        frontend_url: frontendUrl,
        api_url: apiUrl,
        timeout: parseInt(timeoutSec, 10) || 30,
        tls_verification: tlsVerification ? 1 : 0
      };
      if (apiToken) {
        payload.api_token = apiToken;
      }

      if (editingConnId) {
        // Update existing connection
        const res = await fetch(`/api/zabbix/connections/${editingConnId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update connection');
        setSuccess(`Zabbix connection "${connName}" updated successfully ${data.connected ? `(Connected v${data.version})` : ''}`);
      } else {
        // Add new connection
        if (!apiToken) throw new Error('API Token is required for new connection');
        const res = await fetch('/api/zabbix/connections', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to add connection');
        setSuccess(`Zabbix connection "${connName}" added successfully ${data.connected ? `(Connected v${data.version})` : ''}`);
      }

      setShowConnModal(false);
      fetchData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteConn = async (id: string) => {
    if (!confirm('Are you sure you want to delete this Zabbix connection?')) return;
    setError('');
    setSuccess('');
    try {
      const token = localStorage.getItem('sla_token');
      await fetch(`/api/zabbix/connections/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setSuccess('Connection removed.');
      fetchData();
    } catch (err: any) {
      setError(err.message);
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

      {error && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-400"/>
          <span>{success}</span>
        </div>
      )}

      {/* Zabbix Connections Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Zabbix Server Connections</h3>
              <p className="text-xs text-slate-400">Native JSON-RPC API endpoint configurations (6.x & 7.x LTS)</p>
            </div>
          </div>
          <button
            onClick={openAddModal}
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
                <div>
                  <div className="font-bold text-white text-base">{c.name}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {c.tls_verification === 0 ? 'SSL Verify: Disabled (Self-Signed Allowed)' : 'SSL Verify: Enforced'} • Timeout: {c.timeout || 30}s
                  </div>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  c.is_connected ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25' : 'bg-rose-500/10 text-rose-400 border border-rose-500/25'
                }`}>
                  {c.is_connected ? `Connected (${c.detected_version || 'Live'})` : 'Disconnected'}
                </span>
              </div>

              <div className="space-y-1.5 text-xs font-mono text-slate-400 bg-slate-900/60 p-3 rounded-xl border border-slate-800/60">
                <div className="truncate">Frontend: <span className="text-slate-200">{c.frontend_url}</span></div>
                <div className="truncate">API URL: <span className="text-slate-200">{c.api_url}</span></div>
                {c.last_tested_at && (
                  <div className="text-[10px] text-slate-500">Last tested: {new Date(c.last_tested_at).toLocaleString()}</div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-900">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleTestConn(c.id)}
                    disabled={testingId === c.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 rounded-xl text-xs font-medium transition-colors"
                  >
                    {testingId === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    <span>{testingId === c.id ? 'Testing...' : 'Test Connection'}</span>
                  </button>
                  <button
                    onClick={() => openEditModal(c)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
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

      {/* Add / Edit Connection Modal */}
      {showConnModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-4">
              {editingConnId ? 'Edit Zabbix Server Connection' : 'Add Zabbix Server Connection'}
            </h3>
            <form onSubmit={handleSaveConn} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Connection Name</label>
                <input
                  type="text"
                  value={connName}
                  onChange={(e) => setConnName(e.target.value)}
                  required
                  placeholder="e.g. Primary Zabbix 7.0 LTS"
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
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Tip: If omitted, <code>/api_jsonrpc.php</code> is automatically appended.
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">
                  API Token {editingConnId && <span className="text-slate-500 lowercase font-normal">(leave blank to keep current)</span>}
                </label>
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  required={!editingConnId}
                  placeholder={editingConnId ? '••••••••••••••••••••••••' : 'Zabbix API Bearer token'}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Timeout (seconds)</label>
                  <input
                    type="number"
                    min="5"
                    max="120"
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="pt-2">
                <label className="flex items-start gap-3 p-3 bg-slate-950 border border-slate-800 rounded-xl cursor-pointer hover:border-slate-700 transition-colors">
                  <input
                    type="checkbox"
                    checked={!tlsVerification}
                    onChange={(e) => setTlsVerification(!e.target.checked)}
                    className="mt-0.5 rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <div className="text-xs font-medium text-white">Allow Self-Signed / Internal TLS Certificates</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Bypasses SSL rejection for on-prem Zabbix servers using self-signed certs or internal enterprise CAs.
                    </div>
                  </div>
                </label>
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
                  {editingConnId ? 'Save Changes' : 'Save Connection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
