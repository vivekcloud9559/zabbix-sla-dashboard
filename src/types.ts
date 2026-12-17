export interface User {
  id: string;
  username: string;
  full_name: string;
  email: string;
  role: 'Platform Admin' | 'Admin';
  status: 'active' | 'disabled';
  must_change_password: boolean;
}

export interface SlaItem {
  id: string;
  name: string;
  service_name: string;
  period: string;
  target_sli: number;
  achieved_sli: number;
  uptime: string;
  downtime: string;
  excluded_downtime: string;
  error_budget: string;
  status: 'Met' | 'Breached';
}

export interface AvailabilityItem {
  group: string;
  groups?: string[];
  template?: string;
  templateid?: string;
  host: string;
  hostid?: string;
  trigger: string;
  triggerid?: string;
  severity: string;
  period: string;
  total_duration: string;
  ok_duration: string;
  problem_duration: string;
  ok_seconds?: number;
  problem_seconds?: number;
  period_seconds?: number;
  availability_pct: number;
  unavailability_pct: number;
  ok_percent?: number;
  problem_percent?: number;
  incidents: number;
  problem_count?: number;
  completeness: string;
}

export interface AvailabilityReportSummary {
  total_rows: number;
  total_hosts: number;
  avg_ok_percent: number;
  avg_problem_percent: number;
  total_problems: number;
  timezone: string;
  date_from: string;
  date_to: string;
  ts_from: number;
  ts_to: number;
  period_seconds: number;
}

export interface ZabbixServerOption {
  id: string;
  name: string;
  url?: string;
  is_connected?: number;
  version?: string;
  is_demo?: boolean;
}

export interface HostGroupOption {
  groupid: string;
  name: string;
}

export interface TemplateGroupOption {
  groupid: string;
  name: string;
}

export interface HostOption {
  hostid: string;
  host: string;
  name: string;
  groups?: HostGroupOption[];
  parentTemplates?: TemplateOption[];
}

export interface TemplateOption {
  templateid: string;
  name: string;
}

export interface TriggerOption {
  triggerid: string;
  description: string;
  priority: string;
  is_prototype?: boolean;
}

export interface ZabbixConnection {
  id: string;
  name: string;
  frontend_url: string;
  api_url: string;
  api_token?: string;
  timeout: number;
  tls_verification: number;
  default_timezone: string;
  is_enabled: number;
  is_connected: number;
  detected_version: string;
  last_tested_at?: string;
}

export interface AuditLog {
  id: string;
  user_id: string;
  username: string;
  action: string;
  details: string;
  ip_address: string;
  timestamp: string;
}

export interface ZabbixDashboardPageSummary {
  dashboard_pageid: string;
  name: string;
  widget_count: number;
}

export interface ZabbixDashboardSummary {
  dashboardid: string;
  name: string;
  display_period?: string;
  auto_start?: string;
  page_count: number;
  widget_count: number;
  widget_types: string[];
  pages: ZabbixDashboardPageSummary[];
  is_imported?: boolean;
  imported_record_id?: string | null;
}

export interface ImportedZabbixDashboard {
  id: string;
  server_id: string;
  dashboardid: string;
  name: string;
  custom_name?: string | null;
  page_count: number;
  widget_count: number;
  imported_by: string;
  imported_at: string;
}

export interface HydratedZabbixWidget {
  widgetid: string;
  type: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  view_mode?: number;
  status: 'ok' | 'empty' | 'unsupported' | 'error';
  error?: string;
  data: any;
}

export interface RenderedZabbixDashboard {
  dashboardid: string;
  name: string;
  display_period: number;
  grid_columns: number;
  page_index: number;
  pages: Array<{
    dashboard_pageid: string;
    name: string;
    widget_count: number;
  }>;
  widgets: HydratedZabbixWidget[];
  frontend_dashboard_url?: string | null;
  time_range: string;
  refreshed_at: string;
  is_live: boolean;
}


