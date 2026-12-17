import React from 'react';
import { LayoutDashboard, LayoutGrid, ShieldAlert, Activity, GitBranch, Users, Settings, FileText, Clock, ChevronLeft, ChevronRight } from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  userRole: string;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, setCurrentTab, userRole, collapsed, setCollapsed }) => {
  const isPlatformAdmin = userRole === 'Platform Admin';

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'zabbix-dashboards', label: 'Zabbix Dashboards', icon: LayoutGrid },
    { id: 'sla-reports', label: 'SLA Reports', icon: ShieldAlert },
    { id: 'excluded-downtimes', label: 'Excluded Downtimes', icon: Clock },
    { id: 'availability', label: 'Availability Reports', icon: Activity },
    { id: 'source-mapping', label: 'SLA Source Mapping', icon: GitBranch },
    ...(isPlatformAdmin ? [
      { id: 'users', label: 'User Management', icon: Users },
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'audit-logs', label: 'Audit Logs', icon: FileText }
    ] : [])
  ];

  return (
    <aside className={`${collapsed ? 'w-20' : 'w-64'} bg-slate-900 border-r border-slate-800 transition-all duration-300 flex flex-col shrink-0`}>
      <div className="h-16 flex items-center justify-between px-4 border-b border-slate-800">
        {!collapsed && (
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-600/30">
              <ShieldAlert className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold text-white tracking-tight text-base">SLA Insights</span>
          </div>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors mx-auto"
          title="Toggle Sidebar"
        >
          {collapsed ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
        </button>
      </div>

      <nav className="p-3 space-y-1.5 flex-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setCurrentTab(item.id)}
              className={`w-full flex items-center gap-3.5 px-3 py-3 rounded-xl font-medium text-sm transition-all ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/25'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
              }`}
              title={collapsed ? item.label : undefined}
            >
              <Icon className="w-5 h-5 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="p-4 border-t border-slate-800 m-3 bg-slate-950/40 rounded-2xl border">
          <div className="text-xs text-slate-400 uppercase tracking-wider font-semibold mb-1">Zabbix Status</div>
          <div className="flex items-center gap-2 text-xs text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Connected (7.0.2 LTS)</span>
          </div>
        </div>
      )}
    </aside>
  );
};
