import React, { useEffect, useState } from 'react';
import { Server, Settings, CheckCircle2, Shield, Plus, RefreshCw, Trash2, Edit3, AlertCircle, Loader2 } from 'lucide-react';
import { ZabbixConnection } from '../types';

interface SettingsPageProps {
  onServerConfigured?: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onServerConfigured }) => {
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
  const [testingModal, setTestingModal] = useState(false);
  const [modalTestResult, setModalTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [resettingDb, setResettingDb] = useState(false);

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
    setModalTestResult(null);
    setShowConnModal(true);
  };

  const openEditModal = (conn: ZabbixConnection) => {
    setEditingConnId(conn.id);
    setConnName(conn.name);
    setFrontendUrl(conn.frontend_url);
    setApiUrl(conn.api_url);
    setApiToken(''); // Prompt for token
    setTimeoutSec(String(conn.timeout || 30));
    setTlsVerification(conn.tls_verification === 1);
    setModalTestResult(null);
    setShowConnModal(true);
  };

  const handleTestModalConn = async () => {
    if (!apiUrl) {
      setModalTestResult({ success: false, message: 'Please enter a Zabbix API URL first' });
      return;
    }
    setTestingModal(true);
    setModalTestResult(null);
    try {
      let aUrl = apiUrl.trim();
      if (!aUrl.startsWith('http://') && !aUrl.startsWith('https://')) {
        aUrl = 'http://' + aUrl;
      }
      let fUrl = (frontendUrl || aUrl).trim();
      if (!fUrl.startsWith('http://') && !fUrl.startsWith('https://')) {
        fUrl = 'http://' + fUrl;
      }

      const token = localStorage.getItem('sla_token');
      const res = await fetch('/api/zabbix/test-raw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          frontend_url: fUrl,
          api_url: aUrl,
          api_token: apiToken,
          timeout: parseInt(timeoutSec, 10) || 30,
          tls_verification: tlsVerification ? 1 : 0
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Connection test failed');
      setModalTestResult({ success: true, message: data.message });
    } catch (err: any) {
      setModalTestResult({ success: false, message: err.message });
    } finally {
      setTestingModal(false);
    }
  };

  const handleResetDatabase = async () => {
    if (!confirm('Are you sure you want to reset the database and clear all stored connections? This will remove all saved Zabbix credentials and restore clean defaults.')) {
      return;
    }
    setResettingDb(true);
    setError('');
    setSuccess('');
    try {
      const token = localStorage.getItem('sla_token');
      const res = await fetch('/api/settings/reset-database', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset database');
      setSuccess(data.message || 'Database reset successfully');
      fetchData();
      onServerConfigured?.();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setResettingDb(false);
    }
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
      onServerConfigured?.();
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
      let aUrl = apiUrl.trim();
      if (!aUrl.startsWith('http://') && !aUrl.startsWith('https://')) {
        aUrl = 'http://' + aUrl;
      }
      let fUrl = (frontendUrl || aUrl).trim();
      if (!fUrl.startsWith('http://') && !fUrl.startsWith('https://')) {
        fUrl = 'http://' + fUrl;
      }

      const payload: any = {
        name: connName,
        frontend_url: fUrl,
        api_url: aUrl,
        timeout: parseInt(timeoutSec, 10) || 30,
        tls_verification: tlsVerification ? 1 : 0
      };

      if (editingConnId) {
        // If updating the demo connection, require an actual token
        const existingConn = connections.find(c => c.id === editingConnId);
        const isPlaceholder = existingConn?.api_url?.includes('zabbix.enterprise.local') || existingConn?.api_token?.includes('mock_secret');
        if (isPlaceholder && !apiToken) {
          throw new Error('Please enter your actual Zabbix API Bearer token to connect to your server.');
        }
        if (apiToken) {
          payload.api_token = apiToken;
        }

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
        if (data.warning) setError(data.warning);
      } else {
        // Add new connection
        if (!apiToken) throw new Error('API Token is required for new connection');
        payload.api_token = apiToken;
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
        if (data.warning) setError(data.warning);
      }

      setShowConnModal(false);
      fetchData();
      onServerConfigured?.();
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
      onServerConfigured?.();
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
          {connections.map((c) => {
            const isPlaceholder = c.api_url?.includes('zabbix.enterprise.local') || c.api_token?.includes('mock_secret');
            return (
              <div key={c.id} className="bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-white text-base">{c.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {c.tls_verification === 0 ? 'SSL Verify: Disabled (Self-Signed Allowed)' : 'SSL Verify: Enforced'} • Timeout: {c.timeout || 30}s
                    </div>
                  </div>
                  <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    isPlaceholder
                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/25'
                      : c.is_connected
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/25'
                  }`}>
                    {isPlaceholder ? 'Demo Placeholder' : c.is_connected ? `Connected (${c.detected_version || 'Live'})` : 'Disconnected'}
                  </span>
                </div>

                {isPlaceholder && (
                  <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-[11px] text-amber-300">
                    This is an unconfigured demo template. Click <strong>Edit</strong> to enter your real Zabbix URL and API Token.
                  </div>
                )}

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
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 rounded-xl text-xs font-medium transition-colors border border-indigo-500/30"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{isPlaceholder ? 'Configure' : 'Edit'}</span>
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
            );
          })}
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
                  Zabbix API Bearer Token {editingConnId && !connections.find(c => c.id === editingConnId)?.api_token?.includes('mock_secret') && <span className="text-slate-500 lowercase font-normal">(leave blank to keep current)</span>}
                </label>
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder={editingConnId && !connections.find(c => c.id === editingConnId)?.api_token?.includes('mock_secret') ? '••••••••••••••••••••••••' : 'Enter your real Zabbix API token'}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-indigo-500 font-mono"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Created in Zabbix Web UI under <strong>Users &gt; API tokens</strong>.
                </span>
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
                      Recommended for on-premises Zabbix setups. Bypasses SSL certificate rejection for internal hostnames and self-signed certificates.
                    </div>
                  </div>
                </label>
              </div>

              {/* Test credentials result banner */}
              {modalTestResult && (
                <div className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  modalTestResult.success
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}>
                  {modalTestResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold">{modalTestResult.success ? 'Success' : 'Connection Test Failed'}</div>
                    <div className="mt-0.5 font-mono text-[11px]">{modalTestResult.message}</div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleTestModalConn}
                  disabled={testingModal}
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {testingModal ? <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>{testingModal ? 'Testing...' : 'Test Credentials'}</span>
                </button>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowConnModal(false)}
                    className="px-4 py-2 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-xl text-xs font-medium transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition-colors shadow-lg shadow-indigo-600/20"
                  >
                    {editingConnId ? 'Save & Connect' : 'Save Connection'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Database & Volume Reset Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Database & Docker Volume Reset</h3>
              <p className="text-xs text-slate-400">Clear cached connections or wipe persistent volumes on Ubuntu</p>
            </div>
          </div>
          <button
            onClick={handleResetDatabase}
            disabled={resettingDb}
            className="flex items-center gap-2 px-4 py-2 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 shrink-0"
          >
            {resettingDb ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            <span>Reset Database to Clean State</span>
          </button>
        </div>

        <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-4 text-xs text-slate-400 space-y-2">
          <p className="text-slate-300 font-medium">Why do I see dummy data after rebuilding Docker?</p>
          <p>
            Docker automatically preserves the mounted volume (<code>sla_data:/app/data</code>) across container rebuilds. To start with a completely fresh volume on your Ubuntu host, run:
          </p>
          <div className="bg-slate-900 border border-slate-800 px-3.5 py-2.5 rounded-lg font-mono text-emerald-400 text-xs select-all">
            docker compose down -v && docker compose up -d
          </div>
          <p className="text-[11px] text-slate-500">
            Or simply click <strong>Reset Database to Clean State</strong> above to wipe cached configuration directly in the application.
          </p>
        </div>
      </div>
    </div>
  );
};
