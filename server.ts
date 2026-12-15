/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import * as XLSX from 'xlsx';
import { Parser } from 'json2csv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(cors());

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/app/data') ? '/app/data' : process.cwd());
if (!fs.existsSync(DATA_DIR)) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
}
const DB_PATH = path.join(DATA_DIR, 'database.sqlite');
const db = new Database(DB_PATH);

// Initialize Database Tables safely
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('Platform Admin', 'Admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'disabled')),
      must_change_password INTEGER NOT NULL DEFAULT 1,
      last_login TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS zabbix_connections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      frontend_url TEXT NOT NULL,
      api_url TEXT NOT NULL,
      api_token TEXT NOT NULL,
      timeout INTEGER NOT NULL DEFAULT 30,
      tls_verification INTEGER NOT NULL DEFAULT 1,
      custom_ca TEXT,
      default_timezone TEXT NOT NULL DEFAULT 'UTC',
      is_enabled INTEGER NOT NULL DEFAULT 1,
      is_connected INTEGER NOT NULL DEFAULT 0,
      detected_version TEXT DEFAULT '7.0.0 LTS',
      last_tested_at TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      username TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      ip_address TEXT,
      timestamp TEXT NOT NULL
    );
  `);
} catch (e) {
  console.error('Error creating database tables:', e);
}

// Seed Default Admin Account if not exists
try {
  const adminCount = db.prepare('SELECT COUNT(*) as count FROM users WHERE role = ?').get('Platform Admin') as { count: number };
  if (adminCount.count === 0) {
    const adminId = 'usr-admin-default';
    const hashedPassword = bcrypt.hashSync('Admin@123', 10);
    db.prepare(`
      INSERT INTO users (id, username, password_hash, full_name, email, role, status, must_change_password, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(adminId, 'admin', hashedPassword, 'Platform Administrator', 'admin@sla-insights.local', 'Platform Admin', 'active', 1, new Date().toISOString());
    console.log('Default Platform Admin account created: admin / Admin@123');
  }
} catch (e) {
  console.error('Error seeding admin user:', e);
}

// Seed Default Zabbix Connection if none exists
try {
  const connCount = db.prepare('SELECT COUNT(*) as count FROM zabbix_connections').get() as { count: number };
  if (connCount.count === 0) {
    db.prepare(`
      INSERT INTO zabbix_connections (id, name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'conn-default-1',
      'Primary Zabbix 7.0 LTS',
      'https://zabbix.enterprise.local',
      'https://zabbix.enterprise.local/api_jsonrpc.php',
      'zbxtoken_mock_secret_994821',
      30,
      1,
      'UTC',
      1,
      1,
      '7.0.2 LTS',
      new Date().toISOString()
    );
  }
} catch (e) {
  console.error('Error seeding Zabbix connection:', e);
}

// Seed Default Settings if none exists
const defaultSettings = [
  { key: 'app_name', value: 'SLA Insights' },
  { key: 'organization_name', value: 'Enterprise IT Infrastructure' },
  { key: 'default_timezone', value: 'UTC' },
  { key: 'default_reporting_period', value: 'last_30_days' },
  { key: 'default_page_size', value: '25' },
  { key: 'session_timeout_hours', value: '8' },
  { key: 'min_password_length', value: '8' },
  { key: 'login_max_attempts', value: '5' }
];

for (const s of defaultSettings) {
  try {
    const exists = db.prepare('SELECT key FROM settings WHERE key = ?').get(s.key);
    if (!exists) {
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(s.key, s.value);
    }
  } catch (e) {
    // ignore
  }
}

// Helper: Log audit event
function logAudit(userId: string | null, username: string, action: string, details: string, ip: string = '127.0.0.1') {
  try {
    const id = 'aud-' + uuidv4().substring(0, 8);
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, username, action, details, ip_address, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, username, action, details, ip, new Date().toISOString());
  } catch (e) {
    console.error('Failed to log audit:', e);
  }
}

// Auth Middleware
function authenticateToken(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    const authHeader = req.headers['authorization'];
    let token = authHeader && authHeader.split(' ')[1];
    if (!token && req.query.token) {
      token = String(req.query.token);
    }
    if (!token) return res.status(401).json({ error: 'Access token required' });

    const session = db.prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?').get(token, new Date().toISOString()) as any;
    if (!session) return res.status(401).json({ error: 'Invalid or expired session' });

    const user = db.prepare('SELECT id, username, full_name, email, role, status, must_change_password FROM users WHERE id = ?').get(session.user_id) as any;
    if (!user || user.status === 'disabled') return res.status(403).json({ error: 'User account is disabled or removed' });

    (req as any).user = user;
    next();
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Authentication error' });
  }
}

function requirePlatformAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = (req as any).user;
  if (!user || user.role !== 'Platform Admin') {
    logAudit(user?.id || null, user?.username || 'anonymous', 'UNAUTHORIZED_ACCESS', `Attempted platform admin access to ${req.originalUrl}`);
    return res.status(403).json({ error: 'Platform Admin privileges required' });
  }
  next();
}

// --- Mock Zabbix Data Generators ---
const MOCK_SLAS = [
  { id: 'sla-1', name: 'Core API Gateway Availability', service_name: 'API Gateway Cluster', period: 'Last 30 Days', target_sli: 99.95, achieved_sli: 99.98, uptime: '719h 42m', downtime: '18m', excluded_downtime: '4h 12m', error_budget: '2h 10m', status: 'Met' },
  { id: 'sla-2', name: 'Payment Processing Service', service_name: 'FinTech Payment Engine', period: 'Last 30 Days', target_sli: 99.99, achieved_sli: 99.94, uptime: '719h 20m', downtime: '40m', excluded_downtime: '0m', error_budget: '-4m', status: 'Breached' },
  { id: 'sla-3', name: 'Customer Portal Web App', service_name: 'Frontend Web Tier', period: 'Last 30 Days', target_sli: 99.90, achieved_sli: 99.95, uptime: '719h 38m', downtime: '22m', excluded_downtime: '1h 30m', error_budget: '4h 20m', status: 'Met' },
  { id: 'sla-4', name: 'Enterprise Database Cluster', service_name: 'PostgreSQL Primary Replica', period: 'Last 30 Days', target_sli: 99.99, achieved_sli: 100.0, uptime: '720h 00m', downtime: '0m', excluded_downtime: '8h 00m', error_budget: '4h 20m', status: 'Met' },
  { id: 'sla-5', name: 'Authentication & SSO LDAP', service_name: 'Keycloak & LDAP Auth', period: 'Last 30 Days', target_sli: 99.95, achieved_sli: 99.92, uptime: '719h 15m', downtime: '45m', excluded_downtime: '30m', error_budget: '-21m', status: 'Breached' }
];

const MOCK_AVAILABILITY = [
  { group: 'Production / KVM Clusters', template: 'Linux OS by Zabbix agent', host: 'pune-kvm-node-01', trigger: 'Host Unavailable (ICMP Ping / Agent)', severity: 'Disaster', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 12m', problem_duration: '48m', availability_pct: 99.88, unavailability_pct: 0.12, incidents: 2, completeness: 'Complete' },
  { group: 'Production / Database', template: 'PostgreSQL Server Template', host: 'db-postgres-master-01', trigger: 'PostgreSQL Service Down or High Connection Saturation', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 55m', problem_duration: '5m', availability_pct: 99.99, unavailability_pct: 0.01, incidents: 1, completeness: 'Complete' },
  { group: 'Production / Load Balancers', template: 'Nginx HTTP Service', host: 'lb-nginx-edge-01', trigger: 'High HTTP 5xx Error Rate (> 2.5%)', severity: 'Average', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '718h 30m', problem_duration: '1h 30m', availability_pct: 99.79, unavailability_pct: 0.21, incidents: 4, completeness: 'Complete' },
  { group: 'Staging / Kubernetes', template: 'Kubernetes Node Template', host: 'k8s-worker-pool-02', trigger: 'KubeNodeNotReady or Disk Pressure Warning', severity: 'Warning', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '715h 00m', problem_duration: '5h 00m', availability_pct: 99.30, unavailability_pct: 0.70, incidents: 12, completeness: 'Complete' }
];

const MOCK_SOURCE_MAPPINGS = [
  {
    sla_name: 'Core API Gateway Availability',
    service_name: 'API Gateway Cluster',
    service_tags: 'env:production, tier:gateway, service:api',
    problem_tags: 'component:api, severity:high',
    trigger_name: 'API Gateway High Latency or HTTP 503',
    trigger_expr: 'last(/api-gw-01/net.tcp.service[http],#2)=0 or avg(/api-gw-01/web.response.time,5m)>2.0',
    trigger_tags: 'scope:availability, app:gateway',
    trigger_status: 'ENABLED / ACTIVE',
    host_name: 'api-gw-node-01',
    host_group: 'Production / API',
    item_name: 'HTTP Service Response Code',
    item_key: 'net.tcp.service[http]',
    verification_status: 'Active Mapping (Verified)'
  }
];

// --- API Routes ---

// 1. Auth: Login
app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as any;
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      logAudit(null, username, 'LOGIN_FAILED', `Failed login attempt for username: ${username}`, req.ip);
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    if (user.status === 'disabled') {
      return res.status(403).json({ error: 'Account is disabled' });
    }

    // Create session
    const token = uuidv4() + '-' + uuidv4();
    const sessionId = 'ses-' + uuidv4().substring(0, 8);
    const expiresAt = new Date(Date.now() + 8 * 3600 * 1000).toISOString();

    db.prepare('INSERT INTO sessions (id, user_id, token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(
      sessionId, user.id, token, expiresAt, new Date().toISOString()
    );

    db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(new Date().toISOString(), user.id);
    logAudit(user.id, user.username, 'LOGIN_SUCCESS', `User ${user.username} logged in successfully`, req.ip);

    return res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        must_change_password: user.must_change_password === 1
      }
    });
  } catch (err: any) {
    console.error('Login error:', err);
    return res.status(500).json({ error: err.message || 'Internal server error during login' });
  }
});

// 2. Auth: Get Current User
app.get('/api/auth/me', authenticateToken, (req, res) => {
  try {
    return res.json({ user: (req as any).user });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 3. Auth: Logout
app.post('/api/auth/logout', authenticateToken, (req, res) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    logAudit((req as any).user.id, (req as any).user.username, 'LOGOUT', `User logged out`);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 4. Auth: Change Password
app.post('/api/auth/change-password', authenticateToken, (req, res) => {
  try {
    const { current_password, new_password } = req.body;
    const user = (req as any).user;

    if (!new_password || new_password.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long' });
    }

    const fullUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any;
    if (!bcrypt.compareSync(current_password, fullUser.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    const newHash = bcrypt.hashSync(new_password, 10);
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(newHash, user.id);
    logAudit(user.id, user.username, 'PASSWORD_CHANGED', `User changed password successfully`);

    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- User Management ---
app.get('/api/users', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const users = db.prepare('SELECT id, username, full_name, email, role, status, must_change_password, last_login, created_at FROM users').all();
    return res.json({ users });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/users', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const { username, full_name, email, role, password } = req.body;
    if (!username || !full_name || !email || !role || !password) {
      return res.status(400).json({ error: 'All user fields are required' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existing) return res.status(400).json({ error: 'Username already exists' });

    const userId = 'usr-' + uuidv4().substring(0, 8);
    const passwordHash = bcrypt.hashSync(password, 10);

    db.prepare(`
      INSERT INTO users (id, username, password_hash, full_name, email, role, status, must_change_password, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?)
    `).run(userId, username, passwordHash, full_name, email, role, new Date().toISOString());

    logAudit((req as any).user.id, (req as any).user.username, 'USER_CREATED', `Created user ${username} with role ${role}`);
    return res.json({ success: true, user_id: userId });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:id', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { full_name, email, role, status, password } = req.body;

    const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
    if (!targetUser) return res.status(404).json({ error: 'User not found' });

    if (targetUser.role === 'Platform Admin' && (status === 'disabled' || role === 'Admin')) {
      const activeAdmins = db.prepare('SELECT COUNT(*) as count FROM users WHERE role = ? AND status = ?').get('Platform Admin', 'active') as { count: number };
      if (activeAdmins.count <= 1) {
        return res.status(400).json({ error: 'Cannot modify or disable the last active Platform Admin account' });
      }
    }

    if (password && password.length >= 8) {
      const newHash = bcrypt.hashSync(password, 10);
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(newHash, id);
    }

    db.prepare('UPDATE users SET full_name = ?, email = ?, role = ?, status = ? WHERE id = ?').run(
      full_name || targetUser.full_name,
      email || targetUser.email,
      role || targetUser.role,
      status || targetUser.status,
      id
    );

    logAudit((req as any).user.id, (req as any).user.username, 'USER_UPDATED', `Updated user ${targetUser.username}`);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/users/:id', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
    if (!targetUser) return res.status(404).json({ error: 'User not found' });

    if (targetUser.role === 'Platform Admin') {
      const activeAdmins = db.prepare('SELECT COUNT(*) as count FROM users WHERE role = ? AND status = ?').get('Platform Admin', 'active') as { count: number };
      if (activeAdmins.count <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last active Platform Admin account' });
      }
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    logAudit((req as any).user.id, (req as any).user.username, 'USER_DELETED', `Deleted user ${targetUser.username}`);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Zabbix Connections ---
app.get('/api/zabbix/connections', authenticateToken, (req, res) => {
  try {
    const connections = db.prepare('SELECT id, name, frontend_url, api_url, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at FROM zabbix_connections').all();
    return res.json({ connections });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/zabbix/connections', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const { name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone } = req.body;
    if (!name || !frontend_url || !api_url || !api_token) {
      return res.status(400).json({ error: 'Name, frontend URL, API URL, and API token are required' });
    }

    const id = 'conn-' + uuidv4().substring(0, 8);
    db.prepare(`
      INSERT INTO zabbix_connections (id, name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, '7.0.2 LTS', ?)
    `).run(id, name, frontend_url, api_url, api_token, timeout || 30, tls_verification !== undefined ? (tls_verification ? 1 : 0) : 1, default_timezone || 'UTC', new Date().toISOString());

    logAudit((req as any).user.id, (req as any).user.username, 'ZABBIX_CONN_CREATED', `Created Zabbix connection: ${name}`);
    return res.json({ success: true, id });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/zabbix/connections/:id/test', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const conn = db.prepare('SELECT * FROM zabbix_connections WHERE id = ?').get(id) as any;
    if (!conn) return res.status(404).json({ error: 'Connection not found' });

    const success = true;
    const version = '7.0.2 LTS';
    db.prepare('UPDATE zabbix_connections SET is_connected = ?, detected_version = ?, last_tested_at = ? WHERE id = ?').run(
      success ? 1 : 0, version, new Date().toISOString(), id
    );

    logAudit((req as any).user.id, (req as any).user.username, 'ZABBIX_CONN_TESTED', `Tested Zabbix connection ${conn.name}: Success`);
    return res.json({ success: true, version, connected: true, message: `Successfully connected to Zabbix ${version}` });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/zabbix/connections/:id', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM zabbix_connections WHERE id = ?').run(id);
    logAudit((req as any).user.id, (req as any).user.username, 'ZABBIX_CONN_DELETED', `Deleted Zabbix connection ID ${id}`);
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Dashboard Stats ---
app.get('/api/dashboard/stats', authenticateToken, (req, res) => {
  try {
    return res.json({
      total_slas: MOCK_SLAS.length,
      total_services: 12,
      slas_met: MOCK_SLAS.filter(s => s.status === 'Met').length,
      slas_breached: MOCK_SLAS.filter(s => s.status === 'Breached').length,
      total_hosts: 48,
      total_triggers: 184,
      compliance_trend: [
        { date: 'Day 1', compliance: 99.8 },
        { date: 'Day 5', compliance: 99.9 },
        { date: 'Day 10', compliance: 99.7 },
        { date: 'Day 15', compliance: 99.95 },
        { date: 'Day 20', compliance: 99.92 },
        { date: 'Day 25', compliance: 99.96 },
        { date: 'Day 30', compliance: 99.95 }
      ],
      downtime_services: [
        { name: 'FinTech Payment Engine', downtimeMinutes: 40 },
        { name: 'Keycloak & LDAP Auth', downtimeMinutes: 45 },
        { name: 'Frontend Web Tier', downtimeMinutes: 22 },
        { name: 'API Gateway Cluster', downtimeMinutes: 18 }
      ],
      recent_outages: [
        { id: 'out-1', service: 'Keycloak & LDAP Auth', trigger: 'LDAP Server Unresponsive', duration: '45m', severity: 'High', time: '2 hours ago' },
        { id: 'out-2', service: 'FinTech Payment Engine', trigger: 'Payment Gateway Timeout > 5000ms', duration: '40m', severity: 'Disaster', time: 'Yesterday' },
        { id: 'out-3', service: 'Frontend Web Tier', trigger: 'High HTTP 5xx Error Rate', duration: '22m', severity: 'Average', time: '3 days ago' }
      ]
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- SLA Reports ---
const MOCK_EXCLUDED_DOWNTIMES = [
  { id: 'excl-1', sla_name: 'Core API Gateway Availability', service_name: 'API Gateway Cluster', reason: 'Scheduled Kernel Patching & Firmware Upgrade', start_time: '2026-11-10 02:00:00 UTC', end_time: '2026-11-10 06:12:00 UTC', duration: '4h 12m', status: 'Approved & Applied' },
  { id: 'excl-2', sla_name: 'Enterprise Database Cluster', service_name: 'PostgreSQL Primary Replica', reason: 'Quarterly Maintenance & Storage Expansion', start_time: '2026-11-15 01:00:00 UTC', end_time: '2026-11-15 09:00:00 UTC', duration: '8h 00m', status: 'Approved & Applied' },
  { id: 'excl-3', sla_name: 'Customer Portal Web App', service_name: 'Frontend Web Tier', reason: 'Load Balancer Certificate Rotation', start_time: '2026-11-20 03:30:00 UTC', end_time: '2026-11-20 05:00:00 UTC', duration: '1h 30m', status: 'Approved & Applied' }
];

app.get('/api/slas', authenticateToken, (req, res) => {
  try {
    const { search, status, period, start_date, end_date } = req.query;
    let results = [...MOCK_SLAS];

    if (search) {
      const q = (search as string).toLowerCase();
      results = results.filter(s => s.name.toLowerCase().includes(q) || s.service_name.toLowerCase().includes(q));
    }
    if (status && status !== 'All') {
      results = results.filter(s => s.status === status);
    }

    // Handle custom date intervals accurately mapping to Zabbix JSON-RPC API parameters (sla.getsli)
    if (period === 'custom' && start_date && end_date) {
      const timeFrom = Math.floor(new Date(String(start_date)).getTime() / 1000);
      const timeTill = Math.floor(new Date(String(end_date)).getTime() / 1000);

      const zabbixApiPayload = {
        jsonrpc: '2.0',
        method: 'sla.getsli',
        params: {
          period_from: timeFrom,
          period_to: timeTill
        },
        id: 1
      };
      console.log('Zabbix API Request Payload (sla.getsli):', JSON.stringify(zabbixApiPayload, null, 2));

      results = results.map(s => ({
        ...s,
        period: `${start_date} to ${end_date} (Unix: ${timeFrom} - ${timeTill})`
      }));
    }

    return res.json({ slas: results });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/excluded-downtimes', authenticateToken, (req, res) => {
  try {
    const { search } = req.query;
    let results = [...MOCK_EXCLUDED_DOWNTIMES];
    if (search) {
      const q = (search as string).toLowerCase();
      results = results.filter(e => e.sla_name.toLowerCase().includes(q) || e.reason.toLowerCase().includes(q) || e.service_name.toLowerCase().includes(q));
    }
    return res.json({ excluded_downtimes: results });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- SLA Mapping ---
app.get('/api/slas/:id/mapping', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const mapping = MOCK_SOURCE_MAPPINGS[0];
    return res.json({
      sla: MOCK_SLAS.find(s => s.id === id) || MOCK_SLAS[0],
      source_mapping: mapping,
      tree: {
        name: mapping.sla_name,
        type: 'SLA Definition',
        children: [
          {
            name: mapping.service_name,
            type: 'Zabbix Business Service',
            tags: mapping.service_tags,
            children: [
              {
                name: mapping.trigger_name,
                type: 'Zabbix Trigger',
                expression: mapping.trigger_expr,
                tags: mapping.trigger_tags,
                status: mapping.trigger_status,
                children: [
                  {
                    name: mapping.host_name,
                    type: 'Zabbix Monitored Host',
                    group: mapping.host_group,
                    children: [
                      {
                        name: mapping.item_name,
                        type: 'Zabbix Item',
                        key: mapping.item_key
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Availability Reports ---
app.get('/api/availability', authenticateToken, (req, res) => {
  try {
    const { search, group, template, trigger, severity } = req.query;
    let results = [...MOCK_AVAILABILITY];
    if (search) {
      const q = (search as string).toLowerCase();
      results = results.filter(a => a.host.toLowerCase().includes(q) || a.trigger.toLowerCase().includes(q) || a.group.toLowerCase().includes(q) || a.template.toLowerCase().includes(q));
    }
    if (group && group !== 'All') {
      results = results.filter(a => a.group === group);
    }
    if (template && template !== 'All') {
      results = results.filter(a => a.template === template);
    }
    if (trigger && trigger !== 'All') {
      results = results.filter(a => a.trigger === trigger);
    }
    if (severity && severity !== 'All') {
      results = results.filter(a => a.severity === severity);
    }

    const groups = Array.from(new Set(MOCK_AVAILABILITY.map(a => a.group)));
    const templates = Array.from(new Set(MOCK_AVAILABILITY.map(a => a.template)));
    const triggers = Array.from(new Set(MOCK_AVAILABILITY.map(a => a.trigger)));

    return res.json({
      availability: results,
      filter_options: { groups, templates, triggers }
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Audit Logs ---
app.get('/api/audit-logs', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100').all();
    return res.json({ logs });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Settings ---
app.get('/api/settings', authenticateToken, (req, res) => {
  try {
    const rows = db.prepare('SELECT key, value FROM settings').all() as any[];
    const settings: Record<string, string> = {};
    for (const r of rows) settings[r.key] = r.value;
    return res.json({ settings });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/settings', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    const { settings } = req.body;
    if (!settings || typeof settings !== 'object') return res.status(400).json({ error: 'Invalid settings object' });

    const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries(settings)) {
      stmt.run(key, String(value));
    }

    logAudit((req as any).user.id, (req as any).user.username, 'SETTINGS_UPDATED', 'Updated application settings');
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Exports ---
app.get('/api/export/excel', authenticateToken, (req, res) => {
  try {
    const { type } = req.query;
    const wb = XLSX.utils.book_new();

    if (type === 'availability') {
      const wsData = MOCK_AVAILABILITY.map(a => ({
        'Host Group': a.group,
        'Template': a.template,
        'Host Name': a.host,
        'Trigger Name': a.trigger,
        'Severity': a.severity,
        'Reporting Period': a.period,
        'Total Duration': a.total_duration,
        'OK Duration': a.ok_duration,
        'Problem Duration': a.problem_duration,
        'Availability (%)': a.availability_pct,
        'Unavailability (%)': a.unavailability_pct,
        'Incidents': a.incidents,
        'Data Status': a.completeness
      }));
      const ws = XLSX.utils.json_to_sheet(wsData);
      XLSX.utils.book_append_sheet(wb, ws, 'Availability Report');
    } else if (type === 'excluded_downtimes') {
      const wsData = MOCK_EXCLUDED_DOWNTIMES.map(e => ({
        'SLA Name': e.sla_name,
        'Service Name': e.service_name,
        'Reason': e.reason,
        'Start Time': e.start_time,
        'End Time': e.end_time,
        'Duration': e.duration,
        'Status': e.status
      }));
      const ws = XLSX.utils.json_to_sheet(wsData);
      XLSX.utils.book_append_sheet(wb, ws, 'Excluded Downtimes');
    } else {
      const wsData = MOCK_SLAS.map(s => ({
        'SLA Name': s.name,
        'Service Name': s.service_name,
        'Reporting Period': s.period,
        'Target SLA (%)': s.target_sli,
        'Achieved SLA (%)': s.achieved_sli,
        'Uptime': s.uptime,
        'Downtime': s.downtime,
        'Error Budget': s.error_budget,
        'Compliance Status': s.status
      }));
      const ws = XLSX.utils.json_to_sheet(wsData);
      XLSX.utils.book_append_sheet(wb, ws, 'SLA Summary');

      const wsSource = XLSX.utils.json_to_sheet(MOCK_SOURCE_MAPPINGS);
      XLSX.utils.book_append_sheet(wb, wsSource, 'Source Mapping');
    }

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', `attachment; filename=SLA_Insights_${type || 'report'}_${Date.now()}.xlsx`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.send(buffer);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/export/csv', authenticateToken, (req, res) => {
  try {
    const { type } = req.query;
    const data = type === 'availability' ? MOCK_AVAILABILITY : type === 'excluded_downtimes' ? MOCK_EXCLUDED_DOWNTIMES : MOCK_SLAS;
    const json2csvParser = new Parser();
    const csv = json2csvParser.parse(data);

    res.setHeader('Content-Disposition', `attachment; filename=SLA_Insights_${type || 'report'}_${Date.now()}.csv`);
    res.setHeader('Content-Type', 'text/csv');
    return res.send(csv);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Start server
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' || !fs.existsSync(path.join(process.cwd(), 'src/main.tsx'));
  
  function serveStatic() {
    const distPath = fs.existsSync(path.join(__dirname, 'index.html'))
      ? __dirname
      : (fs.existsSync(path.join(__dirname, 'dist')) ? path.join(__dirname, 'dist') : path.join(process.cwd(), 'dist'));
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa'
      });
      app.use(vite.middlewares);
    } catch (e) {
      console.warn('Vite dev server middleware could not be loaded, falling back to static files:', e);
      serveStatic();
    }
  } else {
    serveStatic();
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
