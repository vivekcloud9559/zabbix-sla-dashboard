import React, { useState, useEffect, useRef } from 'react';
import { User as UserIcon, LogOut, Key, CheckCircle2, Sun, Moon, Server, AlertCircle, ChevronDown, Check, Settings as SettingsIcon } from 'lucide-react';
import { ZabbixServerOption } from '../types';

interface TopNavProps {
  user: any;
  onLogout: () => void;
  darkMode: boolean;
  setDarkMode: (dark: boolean) => void;
  onNavigate?: (tab: string) => void;
  selectedServerId?: string;
  onSelectServer?: (id: string) => void;
  serverStatus?: any;
  onRefreshStatus?: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  user,
  onLogout,
  darkMode,
  setDarkMode,
  onNavigate,
  selectedServerId,
  onSelectServer,
  serverStatus,
  onRefreshStatus
}) => {
  const [showDropdown, setShowDropdown] = useState(false);
  const [showServerDropdown, setShowServerDropdown] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  
  const serverDropdownRef = useRef<HTMLDivElement>(null);
  const userDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (serverDropdownRef.current && !serverDropdownRef.current.contains(e.target as Node)) {
        setShowServerDropdown(false);
      }
      if (userDropdownRef.current && !userDropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const token = localStorage.getItem('sla_token');
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to change password');
      setMessage('Password changed successfully');
      setCurrentPassword('');
      setNewPassword('');
      setTimeout(() => setShowPasswordModal(false), 1500);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const availableServers: ZabbixServerOption[] = serverStatus?.available_servers || [];
  const activeServerName = serverStatus?.name || 'Zabbix Server';

  return (
    <header className="h-16 bg-slate-900 border-b border-slate-800 flex items-center justify-between px-6 shrink-0 z-20">
      <div className="flex items-center gap-4">
        {/* Multi-Server Switcher Dropdown */}
        <div className="relative" ref={serverDropdownRef}>
          <button
            onClick={() => setShowServerDropdown(!showServerDropdown)}
            className={`flex items-center gap-2.5 px-3 py-1.5 rounded-xl border text-xs transition-all shadow-sm ${
              serverStatus?.mode === 'live'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-slate-200 hover:bg-emerald-500/20'
                : serverStatus?.mode === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-300 hover:bg-rose-500/20'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20'
            }`}
            title="Click to switch Zabbix server or configure connections"
          >
            {serverStatus?.mode === 'live' ? (
              <Server className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : serverStatus?.mode === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <Server className="w-4 h-4 text-amber-400 shrink-0" />
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-slate-400 font-normal hidden sm:inline">Server:</span>
              <span className="font-semibold truncate max-w-[170px] text-white">
                {activeServerName}
              </span>
              {serverStatus?.mode === 'live' && serverStatus.version && (
                <span className="text-[10px] text-emerald-400 bg-emerald-500/20 px-1.5 py-0.5 rounded font-mono">
                  v{serverStatus.version}
                </span>
              )}
              {serverStatus?.mode === 'demo' && (
                <span className="text-[10px] text-amber-400 bg-amber-500/20 px-1.5 py-0.5 rounded font-medium">
                  Demo
                </span>
              )}
            </div>

            {serverStatus?.mode === 'live' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse ml-0.5" />
            )}

            <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${showServerDropdown ? 'rotate-180' : ''}`} />
          </button>

          {showServerDropdown && (
            <div className="absolute left-0 mt-2 w-80 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl py-2 z-50 overflow-hidden animate-in fade-in-50 slide-in-from-top-1 duration-150">
              <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  Switch Active Zabbix Server
                </span>
                <span className="text-[10px] text-slate-400">
                  {availableServers.length} Available
                </span>
              </div>

              <div className="max-h-64 overflow-y-auto py-1 divide-y divide-slate-800/40">
                {availableServers.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-slate-400 text-center">
                    No Zabbix servers configured yet.
                  </div>
                ) : (
                  availableServers.map((server) => {
                    const isSelected = selectedServerId === server.id || (!selectedServerId && serverStatus?.active_server_id === server.id);
                    return (
                      <button
                        key={server.id}
                        onClick={() => {
                          if (onSelectServer) onSelectServer(server.id);
                          setShowServerDropdown(false);
                        }}
                        className={`w-full px-4 py-2.5 text-left flex items-start justify-between gap-3 transition-colors ${
                          isSelected ? 'bg-indigo-600/15 border-l-2 border-indigo-500' : 'hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white truncate">
                              {server.name}
                            </span>
                            {server.is_demo ? (
                              <span className="text-[9px] px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded font-medium">Demo</span>
                            ) : (
                              <span className="text-[9px] px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded font-medium">Live</span>
                            )}
                          </div>
                          {server.url && (
                            <div className="text-[10px] text-slate-400 truncate mt-0.5 font-mono">
                              {server.url}
                            </div>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              <div className="p-2 border-t border-slate-800 bg-slate-950/50">
                <button
                  onClick={() => {
                    setShowServerDropdown(false);
                    if (onNavigate) onNavigate('settings');
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium transition-colors"
                >
                  <SettingsIcon className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Manage Servers in Settings</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-4">
        <button
          onClick={() => setDarkMode(!darkMode)}
          className="p-2.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors"
          title="Toggle Theme"
        >
          {darkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
        </button>

        <div className="relative" ref={userDropdownRef}>
          <button
            onClick={() => setShowDropdown(!showDropdown)}
            className="flex items-center gap-3 pl-3 pr-4 py-2 bg-slate-800/60 hover:bg-slate-800 border border-slate-700/60 rounded-xl transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-indigo-400 font-bold text-sm">
              {user?.username?.charAt(0).toUpperCase()}
            </div>
            <div className="text-left hidden sm:block">
              <div className="text-xs font-semibold text-white truncate max-w-[120px]">{user?.full_name}</div>
              <div className="text-[10px] text-indigo-400 font-medium">{user?.role}</div>
            </div>
          </button>

          {showDropdown && (
            <div className="absolute right-0 mt-2 w-56 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl py-2 z-50">
              <div className="px-4 py-2.5 border-b border-slate-800 mb-1">
                <div className="text-xs font-semibold text-white">{user?.full_name}</div>
                <div className="text-[11px] text-slate-400 truncate">{user?.email}</div>
              </div>

              <button
                onClick={() => { setShowDropdown(false); setShowPasswordModal(true); }}
                className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800 transition-colors"
              >
                <Key className="w-4 h-4 text-slate-400" />
                <span>Change Password</span>
              </button>

              <button
                onClick={() => { setShowDropdown(false); onLogout(); }}
                className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Change Password Modal */}
      {showPasswordModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-4">Change Password</h3>

            {error && <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs">{error}</div>}
            {message && <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-xs flex items-center gap-2"><CheckCircle2 className="w-4 h-4"/>{message}</div>}

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">Current Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 uppercase tracking-wider mb-1.5">New Password (Min 8 chars)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 hover:bg-slate-700 rounded-xl text-xs font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-medium transition-colors"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
};
