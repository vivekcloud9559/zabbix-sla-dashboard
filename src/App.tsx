/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Login } from './components/Login';
import { Sidebar } from './components/Sidebar';
import { TopNav } from './components/TopNav';
import { Dashboard } from './components/Dashboard';
import { ZabbixDashboards } from './components/ZabbixDashboards';
import { SlaReports } from './components/SlaReports';
import { ExcludedDowntimes } from './components/ExcludedDowntimes';
import { AvailabilityReports } from './components/AvailabilityReports';
import { SlaMapping } from './components/SlaMapping';
import { UserManagement } from './components/UserManagement';
import { SettingsPage } from './components/SettingsPage';
import { AuditLogsPage } from './components/AuditLogsPage';

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('sla_token'));
  const [user, setUser] = useState<any>(null);
  const [currentTab, setCurrentTab] = useState('dashboard');
  const [selectedSlaId, setSelectedSlaId] = useState('sla-1');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(true);
  const [loadingUser, setLoadingUser] = useState(true);
  
  // Multi-server state
  const [selectedServerId, setSelectedServerId] = useState<string>(() => localStorage.getItem('selected_zabbix_server_id') || '');
  const [serverStatus, setServerStatus] = useState<any>(null);

  const fetchServerStatus = useCallback(async (targetServerId?: string) => {
    const savedToken = localStorage.getItem('sla_token');
    if (!savedToken) return;

    try {
      const activeId = targetServerId !== undefined ? targetServerId : selectedServerId;
      const url = activeId ? `/api/zabbix/status?server_id=${encodeURIComponent(activeId)}` : '/api/zabbix/status';
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${savedToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setServerStatus(data);
        if (data.active_server_id && (!selectedServerId || selectedServerId === 'auto')) {
          setSelectedServerId(data.active_server_id);
          localStorage.setItem('selected_zabbix_server_id', data.active_server_id);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch zabbix status', e);
    }
  }, [selectedServerId]);

  useEffect(() => {
    const fetchMe = async () => {
      const savedToken = localStorage.getItem('sla_token');
      if (!savedToken) {
        setLoadingUser(false);
        return;
      }
      try {
        const res = await fetch('/api/auth/me', {
          headers: { 'Authorization': `Bearer ${savedToken}` }
        });
        const data = await res.json();
        if (res.ok) {
          setUser(data.user);
          setToken(savedToken);
          fetchServerStatus();
        } else {
          localStorage.removeItem('sla_token');
          setToken(null);
        }
      } catch (err) {
        console.error('Auth verification failed', err);
        localStorage.removeItem('sla_token');
        setToken(null);
      } finally {
        setLoadingUser(false);
      }
    };
    fetchMe();
  }, [token, fetchServerStatus]);

  // Listen for 401 session expiration events from apiFetch and cleanly show Login
  useEffect(() => {
    const handleSessionExpired = () => {
      localStorage.removeItem('sla_token');
      setToken(null);
      setUser(null);
    };
    window.addEventListener('sla:session-expired', handleSessionExpired);
    return () => window.removeEventListener('sla:session-expired', handleSessionExpired);
  }, []);

  // Periodic server health refresh
  useEffect(() => {
    if (!token) return;
    const interval = setInterval(() => {
      fetchServerStatus();
    }, 30000);
    return () => clearInterval(interval);
  }, [token, fetchServerStatus]);

  const handleSelectServer = (serverId: string) => {
    setSelectedServerId(serverId);
    localStorage.setItem('selected_zabbix_server_id', serverId);
    fetchServerStatus(serverId);
  };

  const handleLoginSuccess = (newToken: string, newUser: any) => {
    localStorage.setItem('sla_token', newToken);
    setToken(newToken);
    setUser(newUser);
    fetchServerStatus();
  };

  const handleLogout = async () => {
    try {
      const savedToken = localStorage.getItem('sla_token');
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${savedToken}` }
      });
    } catch (e) {
      // ignore
    }
    localStorage.removeItem('sla_token');
    setToken(null);
    setUser(null);
  };

  const handleSelectSlaForMapping = (slaId: string) => {
    setSelectedSlaId(slaId);
    setCurrentTab('source-mapping');
  };

  if (loadingUser) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-sm">
        Initializing SLA Insights platform...
      </div>
    );
  }

  if (!token || !user) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  const availableServers = serverStatus?.available_servers || [];

  return (
    <div className={`min-h-screen flex bg-slate-950 text-slate-100 ${darkMode ? 'dark' : ''}`}>
      <Sidebar
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        userRole={user.role}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <TopNav
          user={user}
          onLogout={handleLogout}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          onNavigate={setCurrentTab}
          selectedServerId={selectedServerId}
          onSelectServer={handleSelectServer}
          serverStatus={serverStatus}
          onRefreshStatus={() => fetchServerStatus()}
        />
        <main className="flex-1 overflow-y-auto bg-slate-950">
          {currentTab === 'dashboard' && (
            <Dashboard
              onNavigate={setCurrentTab}
              selectedServerId={selectedServerId}
            />
          )}
          {currentTab === 'zabbix-dashboards' && (
            <ZabbixDashboards
              selectedServerId={selectedServerId}
              onSelectServer={handleSelectServer}
              availableServers={availableServers}
              onNavigate={setCurrentTab}
            />
          )}
          {currentTab === 'sla-reports' && (
            <SlaReports
              onSelectSlaForMapping={handleSelectSlaForMapping}
              onNavigate={setCurrentTab}
              selectedServerId={selectedServerId}
              onSelectServer={handleSelectServer}
              availableServers={availableServers}
            />
          )}
          {currentTab === 'excluded-downtimes' && (
            <ExcludedDowntimes
              selectedServerId={selectedServerId}
            />
          )}
          {currentTab === 'availability' && (
            <AvailabilityReports
              selectedServerId={selectedServerId}
              onSelectServer={handleSelectServer}
              availableServers={availableServers}
              onNavigate={setCurrentTab}
            />
          )}
          {currentTab === 'source-mapping' && (
            <SlaMapping
              selectedSlaId={selectedSlaId}
              selectedServerId={selectedServerId}
            />
          )}
          {currentTab === 'users' && <UserManagement />}
          {currentTab === 'settings' && (
            <SettingsPage
              onServerConfigured={() => fetchServerStatus()}
            />
          )}
          {currentTab === 'audit-logs' && <AuditLogsPage />}
        </main>
      </div>
    </div>
  );
}
