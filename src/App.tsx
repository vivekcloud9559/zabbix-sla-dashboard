/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Login } from './components/Login';
import { Sidebar } from './components/Sidebar';
import { TopNav } from './components/TopNav';
import { Dashboard } from './components/Dashboard';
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
  }, [token]);

  const handleLoginSuccess = (newToken: string, newUser: any) => {
    localStorage.setItem('sla_token', newToken);
    setToken(newToken);
    setUser(newUser);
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
        />
        <main className="flex-1 overflow-y-auto bg-slate-950">
          {currentTab === 'dashboard' && <Dashboard />}
          {currentTab === 'sla-reports' && <SlaReports onSelectSlaForMapping={handleSelectSlaForMapping} />}
          {currentTab === 'excluded-downtimes' && <ExcludedDowntimes />}
          {currentTab === 'availability' && <AvailabilityReports />}
          {currentTab === 'source-mapping' && <SlaMapping selectedSlaId={selectedSlaId} />}
          {currentTab === 'users' && <UserManagement />}
          {currentTab === 'settings' && <SettingsPage />}
          {currentTab === 'audit-logs' && <AuditLogsPage />}
        </main>
      </div>
    </div>
  );
}
