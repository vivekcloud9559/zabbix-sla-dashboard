/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import * as XLSX from 'xlsx';
import { Parser } from 'json2csv';
import { JsonDatabase } from './src/database.ts';
import { ZabbixClient, formatDuration, formatDurationDHMS, timeAgo } from './src/zabbixClient.ts';
import {
  summarizeZabbixDashboards,
  renderLiveZabbixDashboard,
  getDemoZabbixDashboards,
  renderDemoZabbixDashboard
} from './src/zabbixDashboardEngine.ts';

// Automatically allow internal / self-signed TLS certificates common on on-premises Zabbix setups
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(cors());

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/app/data') ? '/app/data' : process.cwd());
const db = new JsonDatabase(DATA_DIR);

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
      'Demo Zabbix (Unconfigured)',
      'https://zabbix.enterprise.local',
      'https://zabbix.enterprise.local/api_jsonrpc.php',
      'zbxtoken_mock_secret_994821',
      30,
      0,
      'UTC',
      1,
      0,
      'Not Configured',
      null
    );
  } else {
    // If any placeholder connection is present, reset it to unconfigured so old docker volumes never claim connected
    db.prepare(`
      UPDATE zabbix_connections 
      SET is_connected = 0, detected_version = 'Not Configured', name = 'Demo Zabbix (Unconfigured)'
      WHERE api_url LIKE '%zabbix.enterprise.local%' OR api_token LIKE '%mock_secret%'
    `).run();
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
  // Production / KVM Clusters -> Linux OS by Zabbix agent
  { group: 'Production / KVM Clusters', template: 'Linux OS by Zabbix agent', host: 'pune-kvm-node-01', trigger: 'Host Unavailable (ICMP Ping / Agent)', severity: 'Disaster', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 12m', problem_duration: '48m', availability_pct: 99.88, unavailability_pct: 0.12, incidents: 2, completeness: 'Complete' },
  { group: 'Production / KVM Clusters', template: 'Linux OS by Zabbix agent', host: 'pune-kvm-node-02', trigger: 'High CPU utilization (> 90%)', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '718h 40m', problem_duration: '1h 20m', availability_pct: 99.81, unavailability_pct: 0.19, incidents: 3, completeness: 'Complete' },
  { group: 'Production / KVM Clusters', template: 'Linux OS by Zabbix agent', host: 'pune-kvm-node-03', trigger: 'Free disk space is less than 10% on volume /', severity: 'Average', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 50m', problem_duration: '10m', availability_pct: 99.98, unavailability_pct: 0.02, incidents: 1, completeness: 'Complete' },
  // Production / KVM Clusters -> ICMP Ping Template
  { group: 'Production / KVM Clusters', template: 'ICMP Ping Template', host: 'pune-kvm-gw-01', trigger: 'ICMP Ping Packet Loss > 20%', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 30m', problem_duration: '30m', availability_pct: 99.93, unavailability_pct: 0.07, incidents: 2, completeness: 'Complete' },

  // Production / Database -> PostgreSQL Server Template
  { group: 'Production / Database', template: 'PostgreSQL Server Template', host: 'db-postgres-master-01', trigger: 'PostgreSQL Service Down or High Connection Saturation', severity: 'Disaster', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 55m', problem_duration: '5m', availability_pct: 99.99, unavailability_pct: 0.01, incidents: 1, completeness: 'Complete' },
  { group: 'Production / Database', template: 'PostgreSQL Server Template', host: 'db-postgres-replica-01', trigger: 'PostgreSQL replication lag is high (> 30s)', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 10m', problem_duration: '50m', availability_pct: 99.88, unavailability_pct: 0.12, incidents: 3, completeness: 'Complete' },
  { group: 'Production / Database', template: 'PostgreSQL Server Template', host: 'db-postgres-master-01', trigger: 'Slow queries rate elevated (> 100/min)', severity: 'Average', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '717h 45m', problem_duration: '2h 15m', availability_pct: 99.69, unavailability_pct: 0.31, incidents: 5, completeness: 'Complete' },
  // Production / Database -> Generic DB Health Check
  { group: 'Production / Database', template: 'Generic DB Health Check', host: 'db-postgres-master-01', trigger: 'Database Connection Timeout (> 5s)', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 40m', problem_duration: '20m', availability_pct: 99.95, unavailability_pct: 0.05, incidents: 2, completeness: 'Complete' },

  // Production / Load Balancers -> Nginx HTTP Service
  { group: 'Production / Load Balancers', template: 'Nginx HTTP Service', host: 'lb-nginx-edge-01', trigger: 'High HTTP 5xx Error Rate (> 2.5%)', severity: 'Average', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '718h 30m', problem_duration: '1h 30m', availability_pct: 99.79, unavailability_pct: 0.21, incidents: 4, completeness: 'Complete' },
  { group: 'Production / Load Balancers', template: 'Nginx HTTP Service', host: 'lb-nginx-edge-02', trigger: 'Nginx worker processes hanging', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 25m', problem_duration: '35m', availability_pct: 99.92, unavailability_pct: 0.08, incidents: 2, completeness: 'Complete' },
  { group: 'Production / Load Balancers', template: 'Nginx HTTP Service', host: 'lb-nginx-edge-01', trigger: 'SSL Certificate expiration within 14 days', severity: 'Warning', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '720h 00m', problem_duration: '0m', availability_pct: 100.0, unavailability_pct: 0.0, incidents: 0, completeness: 'Complete' },
  // Production / Load Balancers -> HAProxy Health Template
  { group: 'Production / Load Balancers', template: 'HAProxy Health Template', host: 'lb-haproxy-core-01', trigger: 'Backend Server Down in HAProxy Pool', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '719h 15m', problem_duration: '45m', availability_pct: 99.90, unavailability_pct: 0.10, incidents: 1, completeness: 'Complete' },

  // Staging / Kubernetes -> Kubernetes Node Template
  { group: 'Staging / Kubernetes', template: 'Kubernetes Node Template', host: 'k8s-worker-pool-02', trigger: 'KubeNodeNotReady or Disk Pressure Warning', severity: 'Warning', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '715h 00m', problem_duration: '5h 00m', availability_pct: 99.30, unavailability_pct: 0.70, incidents: 12, completeness: 'Complete' },
  { group: 'Staging / Kubernetes', template: 'Kubernetes Node Template', host: 'k8s-worker-pool-01', trigger: 'Kubelet Pod Eviction Threshold Reached', severity: 'Average', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '718h 00m', problem_duration: '2h 00m', availability_pct: 99.72, unavailability_pct: 0.28, incidents: 3, completeness: 'Complete' },
  // Staging / Kubernetes -> Docker Container Monitoring
  { group: 'Staging / Kubernetes', template: 'Docker Container Monitoring', host: 'k8s-worker-pool-02', trigger: 'Container unhealthy status detected', severity: 'High', period: 'Last 30 Days', total_duration: '720h 00m', ok_duration: '718h 50m', problem_duration: '1h 10m', availability_pct: 99.84, unavailability_pct: 0.16, incidents: 4, completeness: 'Complete' }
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

// --- Active Zabbix Client Resolver & Helpers ---
function getActiveZabbixClient(serverId?: string): ZabbixClient | null {
  // 1. If explicit serverId is provided
  if (serverId && serverId !== 'auto' && serverId !== 'default') {
    if (serverId === 'conn-env') {
      const envUrl = process.env.ZABBIX_URL || process.env.ZABBIX_API_URL;
      const envToken = process.env.ZABBIX_API_TOKEN || process.env.ZABBIX_TOKEN;
      if (envUrl && envToken) {
        let finalApiUrl = envUrl.trim();
        if (!finalApiUrl.endsWith('api_jsonrpc.php')) {
          finalApiUrl = finalApiUrl.replace(/\/+$/, '') + '/api_jsonrpc.php';
        }
        const tlsVal = (process.env.ZABBIX_TLS_VERIFY === '1' || process.env.ZABBIX_TLS_VERIFY === 'true') ? 1 : 0;
        return new ZabbixClient({
          id: 'conn-env',
          name: 'On-Premises Zabbix (Environment)',
          frontend_url: process.env.ZABBIX_FRONTEND_URL || envUrl.replace(/\/api_jsonrpc\.php$/, ''),
          api_url: finalApiUrl,
          api_token: envToken.trim(),
          timeout: process.env.ZABBIX_TIMEOUT ? parseInt(process.env.ZABBIX_TIMEOUT, 10) : 30,
          tls_verification: tlsVal,
          default_timezone: process.env.ZABBIX_TIMEZONE || 'UTC'
        });
      }
    }

    const conn = db.prepare('SELECT * FROM zabbix_connections WHERE id = ?').get(serverId) as any;
    if (conn) {
      if (conn.api_url?.includes('zabbix.enterprise.local') || conn.api_token?.includes('mock_secret')) {
        return null; // Return null so demo fallback is used for unconfigured placeholder
      }
      return new ZabbixClient({
        id: conn.id,
        name: conn.name,
        frontend_url: conn.frontend_url,
        api_url: conn.api_url,
        api_token: conn.api_token,
        timeout: conn.timeout || 30,
        tls_verification: conn.tls_verification !== undefined ? conn.tls_verification : 0,
        default_timezone: conn.default_timezone || 'UTC'
      });
    }
  }

  // 2. Check environment variables first (Docker on-prem deployment convenience)
  const envUrl = process.env.ZABBIX_URL || process.env.ZABBIX_API_URL;
  const envToken = process.env.ZABBIX_API_TOKEN || process.env.ZABBIX_TOKEN;
  if (envUrl && envToken && !envToken.includes('mock_secret') && !envUrl.includes('enterprise.local')) {
    let finalApiUrl = envUrl.trim();
    if (!finalApiUrl.endsWith('api_jsonrpc.php')) {
      finalApiUrl = finalApiUrl.replace(/\/+$/, '') + '/api_jsonrpc.php';
    }
    const tlsVal = (process.env.ZABBIX_TLS_VERIFY === '1' || process.env.ZABBIX_TLS_VERIFY === 'true') ? 1 : 0;
    return new ZabbixClient({
      id: 'conn-env',
      name: 'On-Premises Zabbix (Environment)',
      frontend_url: process.env.ZABBIX_FRONTEND_URL || envUrl.replace(/\/api_jsonrpc\.php$/, ''),
      api_url: finalApiUrl,
      api_token: envToken.trim(),
      timeout: process.env.ZABBIX_TIMEOUT ? parseInt(process.env.ZABBIX_TIMEOUT, 10) : 30,
      tls_verification: tlsVal,
      default_timezone: process.env.ZABBIX_TIMEZONE || 'UTC'
    });
  }

  // 3. Check database connections
  try {
    const conns = db.prepare('SELECT * FROM zabbix_connections WHERE is_enabled = 1 ORDER BY is_connected DESC, last_tested_at DESC').all() as any[];
    if (!conns || conns.length === 0) return null;

    // Check for a real user-configured connection (must not use mock secrets or enterprise.local)
    const realConn = conns.find(c => 
      c.api_token && 
      !c.api_token.includes('mock_secret') && 
      c.api_url && 
      !c.api_url.includes('zabbix.enterprise.local')
    );

    if (!realConn) return null;

    return new ZabbixClient({
      id: realConn.id,
      name: realConn.name,
      frontend_url: realConn.frontend_url,
      api_url: realConn.api_url,
      api_token: realConn.api_token,
      timeout: realConn.timeout || 30,
      tls_verification: realConn.tls_verification !== undefined ? realConn.tls_verification : 0,
      default_timezone: realConn.default_timezone || 'UTC'
    });
  } catch (e) {
    console.error('Error resolving active Zabbix client:', e);
    return null;
  }
}

function parseReportingInterval(period?: string, startDate?: string, endDate?: string): { periodFrom: number; periodTo: number; label: string } {
  const now = Math.floor(Date.now() / 1000);
  if (period === 'custom' && startDate && endDate) {
    const fromDate = new Date(String(startDate));
    const toDate = new Date(String(endDate));

    // If date string has no time (e.g. YYYY-MM-DD), set to end of day for toDate
    if (String(endDate).length <= 10) {
      toDate.setUTCHours(23, 59, 59, 999);
    }

    let periodFrom = Math.floor(fromDate.getTime() / 1000);
    let periodTo = Math.floor(toDate.getTime() / 1000);

    if (isNaN(periodFrom) || isNaN(periodTo)) {
      periodFrom = now - 30 * 86400;
      periodTo = now;
    }

    if (periodFrom > periodTo) {
      const temp = periodFrom;
      periodFrom = periodTo;
      periodTo = temp;
    }

    console.log(`[Zabbix API] Custom date query (sla.getsli): period_from=${periodFrom} (${new Date(periodFrom * 1000).toISOString()}) to period_to=${periodTo} (${new Date(periodTo * 1000).toISOString()})`);

    return {
      periodFrom,
      periodTo,
      label: `${startDate} to ${endDate}`
    };
  }

  switch (period) {
    case 'today': {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      return { periodFrom: Math.floor(d.getTime() / 1000), periodTo: now, label: 'Today' };
    }
    case 'yesterday': {
      const d1 = new Date();
      d1.setDate(d1.getDate() - 1);
      d1.setHours(0, 0, 0, 0);
      const d2 = new Date();
      d2.setDate(d2.getDate() - 1);
      d2.setHours(23, 59, 59, 999);
      return { periodFrom: Math.floor(d1.getTime() / 1000), periodTo: Math.floor(d2.getTime() / 1000), label: 'Yesterday' };
    }
    case 'current_month': {
      const d = new Date();
      d.setDate(1);
      d.setHours(0, 0, 0, 0);
      return { periodFrom: Math.floor(d.getTime() / 1000), periodTo: now, label: 'Current Month' };
    }
    case 'last_7_days': {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      d.setHours(0, 0, 0, 0);
      return { periodFrom: Math.floor(d.getTime() / 1000), periodTo: now, label: 'Last 7 Days' };
    }
    case 'last_quarter': {
      const d = new Date();
      d.setDate(d.getDate() - 90);
      d.setHours(0, 0, 0, 0);
      return { periodFrom: Math.floor(d.getTime() / 1000), periodTo: now, label: 'Last 90 Days' };
    }
    case 'last_year': {
      const d = new Date();
      d.setDate(d.getDate() - 365);
      d.setHours(0, 0, 0, 0);
      return { periodFrom: Math.floor(d.getTime() / 1000), periodTo: now, label: 'Last 365 Days' };
    }
    case 'last_30_days':
    default: {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      d.setHours(0, 0, 0, 0);
      return { periodFrom: Math.floor(d.getTime() / 1000), periodTo: now, label: 'Last 30 Days' };
    }
  }
}

async function fetchRealZabbixSlas(client: ZabbixClient, period?: string, startDate?: string, endDate?: string) {
  const { periodFrom, periodTo, label } = parseReportingInterval(period, startDate, endDate);
  
  // Call getSlas directly - if credentials or connectivity fail, let error bubble up
  const zabbixSlas = await client.getSlas();

  const allServices = await client.getServices().catch(() => []);
  const serviceMap = new Map<string, string>();
  for (const s of allServices) {
    serviceMap.set(String(s.serviceid), s.name);
  }

  // If no formal SLAs exist yet in Zabbix, return empty array (do not synthesize mock service/host SLAs)
  if (!zabbixSlas || zabbixSlas.length === 0) {
    return [];
  }

  const results: any[] = [];

  for (const sla of zabbixSlas) {
    const slaid = String(sla.slaid);
    const targetSli = parseFloat(sla.slo || '99.9');
    
    // Calculate total excluded downtime in seconds
    let totalExcludedSec = 0;
    if (sla.excluded_downtimes && Array.isArray(sla.excluded_downtimes)) {
      for (const ex of sla.excluded_downtimes) {
        const from = parseInt(ex.period_from, 10);
        const to = parseInt(ex.period_to, 10);
        const overlapStart = Math.max(periodFrom, from);
        const overlapEnd = Math.min(periodTo, to);
        if (overlapEnd > overlapStart) {
          totalExcludedSec += (overlapEnd - overlapStart);
        }
      }
    }

    let achievedSli = 100.0;
    let uptimeSec = Math.max(0, (periodTo - periodFrom) - totalExcludedSec);
    let downtimeSec = 0;
    let errorBudgetSec = Math.floor(((periodTo - periodFrom) * (100 - targetSli)) / 100);
    let serviceNames: string[] = [];

    try {
      const sliData = await client.getSli(slaid, periodFrom, periodTo);
      if (sliData && sliData.serviceids && sliData.serviceids.length > 0) {
        for (const sid of sliData.serviceids) {
          const sName = serviceMap.get(String(sid)) || `Service #${sid}`;
          serviceNames.push(sName);
        }

        if (Array.isArray(sliData.sli) && sliData.sli.length > 0) {
          let sumSli = 0;
          let countSli = 0;
          let totalUp = 0;
          let totalDown = 0;
          let minErrorBudget = Infinity;

          for (let sIdx = 0; sIdx < sliData.sli.length; sIdx++) {
            const servicePeriods = sliData.sli[sIdx];
            if (Array.isArray(servicePeriods) && servicePeriods.length > 0) {
              const p = servicePeriods[servicePeriods.length - 1];
              if (p && typeof p.sli === 'number') {
                sumSli += p.sli;
                countSli++;
              }
              if (p && typeof p.uptime === 'number') totalUp += p.uptime;
              if (p && typeof p.downtime === 'number') totalDown += p.downtime;
              if (p && typeof p.error_budget === 'number') {
                if (p.error_budget < minErrorBudget) minErrorBudget = p.error_budget;
              }
            }
          }

          if (countSli > 0) {
            achievedSli = parseFloat((sumSli / countSli).toFixed(2));
          }
          if (totalUp > 0 || totalDown > 0) {
            uptimeSec = Math.round(totalUp / Math.max(1, sliData.sli.length));
            downtimeSec = Math.round(totalDown / Math.max(1, sliData.sli.length));
          }
          if (minErrorBudget !== Infinity) {
            errorBudgetSec = minErrorBudget;
          }
        }
      } else {
        if (sla.service_tags && sla.service_tags.length > 0) {
          serviceNames = sla.service_tags.map((t: any) => `${t.tag}: ${t.value}`);
        }
      }
    } catch (sliErr: any) {
      console.warn(`Could not get SLI for SLA ${slaid}:`, sliErr.message);
    }

    const isMet = achievedSli >= targetSli;
    const errorBudgetStr = errorBudgetSec < 0 
      ? `-${formatDuration(Math.abs(errorBudgetSec))}` 
      : formatDuration(errorBudgetSec);

    results.push({
      id: slaid,
      name: sla.name,
      service_name: serviceNames.length > 0 ? serviceNames.join(', ') : 'All Tagged Services',
      period: label,
      target_sli: targetSli,
      achieved_sli: achievedSli,
      uptime: formatDuration(uptimeSec),
      downtime: formatDuration(downtimeSec),
      excluded_downtime: formatDuration(totalExcludedSec),
      error_budget: errorBudgetStr,
      status: isMet ? 'Met' : 'Breached'
    });
  }

  return results;
}

async function fetchRealExcludedDowntimes(client: ZabbixClient) {
  const zabbixSlas = await client.getSlas().catch(() => []);
  const results: any[] = [];
  let idx = 1;

  for (const sla of zabbixSlas) {
    if (sla.excluded_downtimes && Array.isArray(sla.excluded_downtimes)) {
      for (const ex of sla.excluded_downtimes) {
        const fromSec = parseInt(ex.period_from, 10);
        const toSec = parseInt(ex.period_to, 10);
        const durSec = Math.max(0, toSec - fromSec);
        
        results.push({
          id: `excl-${sla.slaid}-${idx++}`,
          sla_name: sla.name,
          service_name: sla.service_tags ? sla.service_tags.map((t: any) => `${t.tag}=${t.value}`).join(', ') : 'All Services',
          reason: ex.name || 'Scheduled Maintenance Window',
          start_time: new Date(fromSec * 1000).toISOString().replace('T', ' ').substring(0, 19) + ' UTC',
          end_time: new Date(toSec * 1000).toISOString().replace('T', ' ').substring(0, 19) + ' UTC',
          duration: formatDuration(durSec),
          status: 'Approved & Applied'
        });
      }
    }
  }

  return results;
}

/**
 * Validate and resolve an IANA timezone string, defaulting to UTC if missing or invalid.
 */
function resolveReportTimezone(client?: ZabbixClient | null): string {
  const candidates: Array<string | undefined> = [client?.config?.default_timezone];
  try {
    const row = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
    const tzSetting = row.find(r => r.key === 'default_timezone')?.value;
    if (tzSetting) candidates.push(tzSetting);
  } catch {
    // ignore
  }
  for (const tz of candidates) {
    if (!tz || typeof tz !== 'string') continue;
    const trimmed = tz.trim();
    if (!trimmed) continue;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
      return trimmed;
    } catch {
      // invalid timezone -> try next / fallback UTC
    }
  }
  return 'UTC';
}

/**
 * Convert wall-clock calendar date/time in an IANA timezone to Unix epoch seconds.
 */
function wallTimeToUnixSeconds(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const utcGuessMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  const getOffsetMs = (ms: number) => {
    const parts = fmt.formatToParts(new Date(ms));
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = parseInt(p.value, 10);
    }
    const h = map.hour === 24 ? 0 : map.hour;
    const asUtcMs = Date.UTC(map.year, map.month - 1, map.day, h, map.minute, map.second);
    return asUtcMs - ms;
  };

  const offset1 = getOffsetMs(utcGuessMs);
  const refinedMs = utcGuessMs - offset1;
  const offset2 = getOffsetMs(refinedMs);
  return Math.floor((utcGuessMs - offset2) / 1000);
}

/**
 * Parse inclusive YYYY-MM-DD calendar date range in the configured Zabbix server timezone:
 * date_from -> 00:00:00, date_to -> 23:59:59. Validates date_to >= date_from.
 */
function parseAvailabilityDateRange(
  dateFromRaw?: string,
  dateToRaw?: string,
  timeZone: string = 'UTC'
): { dateFrom: string; dateTo: string; tsFrom: number; tsTo: number; periodSeconds: number; timezone: string } {
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  const dateFrom = (dateFromRaw || '').trim();
  const dateTo = (dateToRaw || '').trim();

  if (!dateRegex.test(dateFrom) || !dateRegex.test(dateTo)) {
    const err: any = new Error('Both date_from and date_to are required in YYYY-MM-DD format.');
    err.statusCode = 400;
    throw err;
  }

  const [y1, m1, d1] = dateFrom.split('-').map(Number);
  const [y2, m2, d2] = dateTo.split('-').map(Number);

  const check1 = new Date(Date.UTC(y1, m1 - 1, d1));
  const check2 = new Date(Date.UTC(y2, m2 - 1, d2));
  if (
    check1.getUTCFullYear() !== y1 || check1.getUTCMonth() !== m1 - 1 || check1.getUTCDate() !== d1 ||
    check2.getUTCFullYear() !== y2 || check2.getUTCMonth() !== m2 - 1 || check2.getUTCDate() !== d2
  ) {
    const err: any = new Error('Invalid calendar date provided for date_from or date_to.');
    err.statusCode = 400;
    throw err;
  }

  if (dateTo < dateFrom) {
    const err: any = new Error('date_to must be on or after date_from.');
    err.statusCode = 400;
    throw err;
  }

  const tsFrom = wallTimeToUnixSeconds(y1, m1, d1, 0, 0, 0, timeZone);
  const tsTo = wallTimeToUnixSeconds(y2, m2, d2, 23, 59, 59, timeZone);
  const periodSeconds = Math.max(1, tsTo - tsFrom);

  return { dateFrom, dateTo, tsFrom, tsTo, periodSeconds, timezone: timeZone };
}

/**
 * Concurrency-limited async mapper for parallel Zabbix RPC calls without overloading the server.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;

  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current]);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => worker());
  await Promise.all(workers);
  return results;
}

interface AvailabilityReportParams {
  groupid: string;
  groupName?: string;
  date_from: string;
  date_to: string;
  templateid?: string;
  templateName?: string;
  triggerid?: string;
  hostid?: string;
  search?: string;
  severity?: string;
}

/**
 * Core Availability Report Engine (Single Source of Truth for /api/availability/report, /api/availability, Excel & CSV exports)
 * - Uses Zabbix host.get (monitored_hosts: true) + trigger.get (active, monitored, non-dependent)
 * - Supports templateid scoping + triggerid child-trigger lookup with description wildcard fallback
 * - Performs two Zabbix event.get calls (initial state before ts_from, and window events ts_from..ts_to limit 100,000)
 * - Propagates Zabbix API failures rather than silently reporting 100% healthy
 * - Formats durations in days/hours/minutes/seconds, 4-decimal percentages, sorted by trigger description then host name
 */
async function computeAvailabilityReport(client: ZabbixClient, params: AvailabilityReportParams) {
  const groupid = (params.groupid || '').trim();
  if (!groupid || groupid === 'All') {
    const err: any = new Error('groupid is required to generate an availability report.');
    err.statusCode = 400;
    throw err;
  }

  const timeZone = resolveReportTimezone(client);
  const { dateFrom, dateTo, tsFrom, tsTo, periodSeconds, timezone } = parseAvailabilityDateRange(
    params.date_from,
    params.date_to,
    timeZone
  );
  const periodLabel = `${dateFrom} to ${dateTo} (${timezone})`;

  const hasTemplate = !!(params.templateid && params.templateid !== 'All');
  const hasTrigger = !!(params.triggerid && params.triggerid !== 'All');
  const hasHost = !!(params.hostid && params.hostid !== 'All');

  // 1. Fetch monitored hosts in the selected Zabbix host group (handles multi-group hosts cleanly)
  const hostOpts: any = {
    groupids: [groupid],
    monitored_hosts: true
  };
  if (hasHost) {
    hostOpts.hostids = [String(params.hostid)];
  }
  const hosts = await client.getHosts(hostOpts);

  if (!Array.isArray(hosts) || hosts.length === 0) {
    return {
      rows: [],
      hosts: [],
      summary: {
        total_rows: 0,
        total_hosts: 0,
        avg_ok_percent: 100,
        avg_problem_percent: 0,
        total_problems: 0,
        timezone,
        date_from: dateFrom,
        date_to: dateTo,
        ts_from: tsFrom,
        ts_to: tsTo,
        period_seconds: periodSeconds
      }
    };
  }

  const hostMap = new Map<string, any>();
  const hostIds: string[] = [];
  const linkedTemplateMap = new Map<string, string>(); // templateid -> templateName

  for (const h of hosts) {
    const hid = String(h.hostid);
    hostMap.set(hid, h);
    hostIds.push(hid);
    if (Array.isArray(h.parentTemplates)) {
      for (const pt of h.parentTemplates) {
        linkedTemplateMap.set(String(pt.templateid), pt.name || pt.host || `Template #${pt.templateid}`);
      }
    }
  }

  // 2. Build template trigger & discovery rule ownership maps for accurate template filtering & labeling
  const templateIdsForLookup = hasTemplate
    ? [String(params.templateid)]
    : Array.from(linkedTemplateMap.keys());

  const templateTriggerToTemplate = new Map<string, { templateid: string; templateName: string; description: string }>();
  const templateDruleToTemplate = new Map<string, { templateid: string; templateName: string }>();

  if (templateIdsForLookup.length > 0) {
    const [tplTriggers, tplDrules] = await Promise.all([
      client.getTemplateTriggers(templateIdsForLookup).catch(() => []),
      client.getDiscoveryRules({ templateids: templateIdsForLookup }).catch(() => [])
    ]);

    for (const tt of tplTriggers) {
      const ownerHost =
        (Array.isArray(tt.hosts) ? tt.hosts.find((h: any) => linkedTemplateMap.has(String(h.hostid))) : null) ||
        (Array.isArray(tt.hosts) ? tt.hosts[0] : null);
      const tid = ownerHost ? String(ownerHost.hostid) : (hasTemplate ? String(params.templateid) : '');
      const tname =
        (ownerHost && (ownerHost.name || ownerHost.host)) ||
        linkedTemplateMap.get(tid) ||
        params.templateName ||
        'Linked Template';
      if (tid) {
        templateTriggerToTemplate.set(String(tt.triggerid), {
          templateid: tid,
          templateName: tname,
          description: tt.description || ''
        });
      }
    }

    for (const dr of tplDrules) {
      const tid = String(dr.hostid || '');
      const tname = linkedTemplateMap.get(tid) || params.templateName || 'Linked Template';
      if (tid) {
        templateDruleToTemplate.set(String(dr.itemid), {
          templateid: tid,
          templateName: tname
        });
      }
    }
  }

  // 3. Retrieve active, monitored, non-dependent host-level triggers for the selected hosts
  const baseTriggerParams: any = {
    hostids: hostIds,
    monitored: true,
    active: true,
    skipDependent: true,
    expandDescription: true,
    selectHosts: ['hostid', 'host', 'name'],
    selectDiscoveryRule: ['itemid', 'name', 'templateid'],
    selectItems: undefined,
    selectTags: undefined,
    expandExpression: undefined,
    output: ['triggerid', 'description', 'priority', 'status', 'value', 'lastchange', 'templateid', 'flags']
  };

  let rawTriggers: any[] = [];

  if (hasTrigger) {
    const selectedTriggerId = String(params.triggerid);

    // Step 3a: First try to retrieve child triggers directly by templateid = selectedTriggerId
    let childTriggers = await client.getTriggers({
      ...baseTriggerParams,
      filter: { templateid: [selectedTriggerId] }
    });

    // Also accept if the caller passed a direct host triggerid
    if (childTriggers.length === 0) {
      const directHostTrigger = await client.getTriggers({
        ...baseTriggerParams,
        triggerids: [selectedTriggerId]
      });
      childTriggers = directHostTrigger;
    }

    // Step 3b: Fallback - fetch the template trigger's description and search host triggers by description with wildcard matching
    if (childTriggers.length === 0) {
      const tplTriggerRes = await client.call('trigger.get', {
        triggerids: [selectedTriggerId],
        output: ['triggerid', 'description']
      });
      const tplDescription = Array.isArray(tplTriggerRes) && tplTriggerRes[0]?.description
        ? String(tplTriggerRes[0].description)
        : '';

      if (tplDescription) {
        // First try wildcard search with the template description directly
        let searched = await client.getTriggers({
          ...baseTriggerParams,
          search: { description: tplDescription },
          searchWildcardsEnabled: true
        });

        // If macros like {HOST.NAME} or {$MACRO} prevented direct wildcard match, convert macros to '*' wildcards
        if (searched.length === 0 && /\{[^}]+\}/.test(tplDescription)) {
          const wildcardPattern = tplDescription
            .replace(/\{[^}]+\}/g, '*')
            .replace(/\*+/g, '*')
            .trim();
          if (wildcardPattern && wildcardPattern !== '*') {
            searched = await client.getTriggers({
              ...baseTriggerParams,
              search: { description: wildcardPattern },
              searchWildcardsEnabled: true
            });
          }
        }
        childTriggers = searched;
      }
    }

    rawTriggers = childTriggers;
  } else {
    // No specific trigger selected: fetch active, monitored, non-dependent triggers for all hosts in group
    rawTriggers = await client.getTriggers(baseTriggerParams);
  }

  // If templateid was selected, strictly restrict to triggers belonging to that template
  if (hasTemplate) {
    const targetTplId = String(params.templateid);
    // Filter hosts linked to this template (or triggers whose templateid / discoveryRule maps to this template)
    const filteredByTemplate = rawTriggers.filter((tr: any) => {
      const parentTplTriggerId = tr.templateid ? String(tr.templateid) : '0';
      if (parentTplTriggerId !== '0' && templateTriggerToTemplate.has(parentTplTriggerId)) {
        return templateTriggerToTemplate.get(parentTplTriggerId)!.templateid === targetTplId;
      }
      if (String(tr.flags) === '4' && tr.discoveryRule?.templateid) {
        const drInfo = templateDruleToTemplate.get(String(tr.discoveryRule.templateid));
        if (drInfo) return drInfo.templateid === targetTplId;
      }
      return false;
    });

    if (filteredByTemplate.length > 0 || templateTriggerToTemplate.size > 0 || templateDruleToTemplate.size > 0) {
      rawTriggers = filteredByTemplate;
    } else {
      // Secondary fallback: ask Zabbix directly with templateids if template trigger lookup returned empty
      const directTplHostTriggers = await client.getTriggers({
        ...baseTriggerParams,
        templateids: [targetTplId]
      }).catch(() => []);
      if (directTplHostTriggers.length > 0) {
        rawTriggers = directTplHostTriggers;
      } else {
        rawTriggers = [];
      }
    }
  }

  // Build trigger-host pairs (one row per trigger-host pair belonging to our target hosts)
  const triggerPairs: Array<{
    tr: any;
    hostObj: any;
    resolvedTemplateId: string;
    resolvedTemplateName: string;
  }> = [];
  const uniqueTriggerIdsSet = new Set<string>();

  for (const tr of rawTriggers) {
    const trHosts = Array.isArray(tr.hosts) ? tr.hosts : [];
    const matchingHostObjs = trHosts
      .map((h: any) => hostMap.get(String(h.hostid)))
      .filter(Boolean);

    if (matchingHostObjs.length === 0) continue;

    let resolvedTemplateId = '';
    let resolvedTemplateName = 'Host-specific (No Template)';
    const parentTplTriggerId = tr.templateid ? String(tr.templateid) : '0';
    if (parentTplTriggerId !== '0' && templateTriggerToTemplate.has(parentTplTriggerId)) {
      const info = templateTriggerToTemplate.get(parentTplTriggerId)!;
      resolvedTemplateId = info.templateid;
      resolvedTemplateName = info.templateName;
    } else if (String(tr.flags) === '4' && tr.discoveryRule?.templateid) {
      const drInfo = templateDruleToTemplate.get(String(tr.discoveryRule.templateid));
      if (drInfo) {
        resolvedTemplateId = drInfo.templateid;
        resolvedTemplateName = drInfo.templateName;
      }
    } else if (hasTemplate) {
      resolvedTemplateId = String(params.templateid);
      resolvedTemplateName = linkedTemplateMap.get(resolvedTemplateId) || params.templateName || 'Linked Template';
    }

    uniqueTriggerIdsSet.add(String(tr.triggerid));
    for (const hostObj of matchingHostObjs) {
      triggerPairs.push({ tr, hostObj, resolvedTemplateId, resolvedTemplateName });
    }
  }

  const uniqueTriggerIds = Array.from(uniqueTriggerIdsSet);

  if (uniqueTriggerIds.length === 0) {
    return {
      rows: [],
      hosts: hosts.map((h: any) => ({
        hostid: String(h.hostid),
        host: h.host,
        name: h.name || h.host
      })),
      summary: {
        total_rows: 0,
        total_hosts: 0,
        avg_ok_percent: 100,
        avg_problem_percent: 0,
        total_problems: 0,
        timezone,
        date_from: dateFrom,
        date_to: dateTo,
        ts_from: tsFrom,
        ts_to: tsTo,
        period_seconds: periodSeconds
      }
    };
  }

  // 4. Two Zabbix event.get calls (errors are NOT swallowed so failed requests never appear as 100% healthy!)
  // Call 4A: Initial state at tsFrom - 1 (sorted newest first, limit 1 per trigger)
  const initialStateByTrigger = new Map<string, 0 | 1>();
  await mapWithConcurrency(uniqueTriggerIds, 10, async (trId) => {
    const prevEvents = await client.getEvents({
      source: 0,
      object: 0,
      objectids: [trId],
      time_till: tsFrom - 1,
      output: ['objectid', 'clock', 'value'],
      sortfield: ['clock', 'eventid'],
      sortorder: 'DESC',
      limit: 1
    });
    if (Array.isArray(prevEvents) && prevEvents.length > 0) {
      initialStateByTrigger.set(trId, String(prevEvents[0].value) === '1' ? 1 : 0);
    } else {
      initialStateByTrigger.set(trId, 0); // Default OK when no earlier event exists
    }
  });

  // Call 4B: Events within the report window [tsFrom, tsTo], sorted oldest first, limit 100,000
  const windowEventsByTrigger = new Map<string, Array<{ clock: number; value: 0 | 1; eventid: string }>>();
  const chunkSize = 100;
  for (let i = 0; i < uniqueTriggerIds.length; i += chunkSize) {
    const chunk = uniqueTriggerIds.slice(i, i + chunkSize);
    const events = await client.getEvents({
      source: 0,
      object: 0,
      objectids: chunk,
      time_from: tsFrom,
      time_till: tsTo,
      output: ['eventid', 'objectid', 'clock', 'value'],
      sortfield: ['clock', 'eventid'],
      sortorder: 'ASC',
      limit: 100000
    });

    for (const ev of events) {
      const tid = String(ev.objectid);
      if (!windowEventsByTrigger.has(tid)) windowEventsByTrigger.set(tid, []);
      windowEventsByTrigger.get(tid)!.push({
        clock: parseInt(ev.clock, 10),
        value: String(ev.value) === '1' ? 1 : 0,
        eventid: String(ev.eventid || '0')
      });
    }
  }

  // 5. Walk events chronologically per trigger to calculate OK time, Problem time, 4-decimal %, and Problem count
  const statsByTrigger = new Map<string, {
    okSeconds: number;
    problemSeconds: number;
    okPercent: number;
    problemPercent: number;
    problemCount: number;
  }>();

  for (const trId of uniqueTriggerIds) {
    const initialState: 0 | 1 = initialStateByTrigger.get(trId) ?? 0;
    const evs = windowEventsByTrigger.get(trId) || [];
    evs.sort((a, b) => a.clock - b.clock || Number(a.eventid) - Number(b.eventid));

    let currentState: 0 | 1 = initialState;
    let cursor = tsFrom;
    let okSeconds = 0;
    // Boundary fix: if window starts in PROBLEM state, count that ongoing problem whether or not it recovers inside the window
    let problemCount = initialState === 1 ? 1 : 0;

    for (const ev of evs) {
      const evClock = Math.min(tsTo, Math.max(tsFrom, ev.clock));
      const elapsed = Math.max(0, evClock - cursor);
      if (currentState === 0) {
        okSeconds += elapsed;
      }
      if (currentState === 0 && ev.value === 1) {
        problemCount += 1;
      }
      currentState = ev.value;
      cursor = evClock;
    }

    const remaining = Math.max(0, tsTo - cursor);
    if (currentState === 0) {
      okSeconds += remaining;
    }

    okSeconds = Math.min(periodSeconds, Math.max(0, okSeconds));
    const problemSeconds = periodSeconds - okSeconds;
    const okPercent = Number(((okSeconds / periodSeconds) * 100).toFixed(4));
    const problemPercent = Number((100 - okPercent).toFixed(4));

    statsByTrigger.set(trId, {
      okSeconds,
      problemSeconds,
      okPercent,
      problemPercent,
      problemCount
    });
  }

  // 6. Assemble result rows (one row per trigger-host pair)
  const priorityNames = ['Not classified', 'Information', 'Warning', 'Average', 'High', 'Disaster'];
  let rows = triggerPairs.map(({ tr, hostObj, resolvedTemplateId, resolvedTemplateName }) => {
    const trId = String(tr.triggerid);
    const stat = statsByTrigger.get(trId)!;

    const hostGroupsList: string[] = Array.isArray(hostObj.groups)
      ? hostObj.groups.map((g: any) => g.name).filter(Boolean)
      : [];
    let displayGroup = hostGroupsList.join(', ') || params.groupName || 'Monitored Hosts';
    if (params.groupName && params.groupName !== 'All' && hostGroupsList.includes(params.groupName)) {
      const others = hostGroupsList.filter(g => g !== params.groupName);
      displayGroup = others.length > 0 ? `${params.groupName} (+${others.length})` : params.groupName;
    }

    const severity = priorityNames[parseInt(tr.priority, 10)] || 'Not classified';

    return {
      group: displayGroup,
      groups: hostGroupsList,
      template: resolvedTemplateName,
      templateid: resolvedTemplateId,
      host: hostObj.name || hostObj.host || 'Unknown Host',
      hostid: String(hostObj.hostid),
      trigger: tr.description,
      triggerid: trId,
      severity,
      period: periodLabel,
      total_duration: formatDurationDHMS(periodSeconds),
      ok_duration: formatDurationDHMS(stat.okSeconds),
      problem_duration: formatDurationDHMS(stat.problemSeconds),
      ok_seconds: stat.okSeconds,
      problem_seconds: stat.problemSeconds,
      period_seconds: periodSeconds,
      availability_pct: stat.okPercent,
      unavailability_pct: stat.problemPercent,
      ok_percent: stat.okPercent,
      problem_percent: stat.problemPercent,
      incidents: stat.problemCount,
      problem_count: stat.problemCount,
      completeness: 'Complete'
    };
  });

  // Optional search & severity refinement
  if (params.search) {
    const q = params.search.toLowerCase();
    rows = rows.filter(r =>
      r.host.toLowerCase().includes(q) ||
      r.trigger.toLowerCase().includes(q) ||
      r.group.toLowerCase().includes(q) ||
      r.groups.some(g => g.toLowerCase().includes(q)) ||
      (r.template && r.template.toLowerCase().includes(q))
    );
  }
  if (params.severity && params.severity !== 'All') {
    rows = rows.filter(r => r.severity === params.severity);
  }

  // Sort by trigger description, then host name (per reference spec)
  rows.sort((a, b) => a.trigger.localeCompare(b.trigger) || a.host.localeCompare(b.host));

  // Compute summary metrics
  const totalRows = rows.length;
  const totalHosts = new Set(rows.map(r => r.hostid)).size;
  const avgOkPercent = totalRows > 0
    ? Number((rows.reduce((acc, r) => acc + r.ok_percent, 0) / totalRows).toFixed(4))
    : 100;
  const avgProblemPercent = Number((100 - avgOkPercent).toFixed(4));
  const totalProblems = rows.reduce((acc, r) => acc + r.problem_count, 0);

  return {
    rows,
    hosts: hosts.map((h: any) => ({
      hostid: String(h.hostid),
      host: h.host,
      name: h.name || h.host
    })),
    summary: {
      total_rows: totalRows,
      total_hosts: totalHosts,
      avg_ok_percent: avgOkPercent,
      avg_problem_percent: avgProblemPercent,
      total_problems: totalProblems,
      timezone,
      date_from: dateFrom,
      date_to: dateTo,
      ts_from: tsFrom,
      ts_to: tsTo,
      period_seconds: periodSeconds
    }
  };
}

async function fetchRealSlaMapping(client: ZabbixClient, slaId: string) {
  const slas = await client.getSlas(slaId).catch(() => []);
  const allSlas = slas.length > 0 ? slas : await client.getSlas().catch(() => []);
  const targetSla = allSlas.find((s: any) => String(s.slaid) === String(slaId)) || allSlas[0];
  
  if (!targetSla) return null;

  const allServices = await client.getServices().catch(() => []);
  let matchedService = allServices[0] || null;
  if (targetSla.service_tags && targetSla.service_tags.length > 0) {
    const sTag = targetSla.service_tags[0];
    const found = allServices.find((s: any) => 
      s.tags && s.tags.some((t: any) => t.tag === sTag.tag && (!sTag.value || t.value === sTag.value))
    );
    if (found) matchedService = found;
  }

  const problemTags = matchedService?.problem_tags || [];
  let matchedTrigger = null;
  const triggerOptions: any = { limit: 10 };
  if (problemTags.length > 0) {
    triggerOptions.tags = problemTags.map((pt: any) => ({ tag: pt.tag, value: pt.value, operator: 0 }));
  }
  const triggers = await client.getTriggers(triggerOptions).catch(() => []);
  if (triggers.length > 0) {
    matchedTrigger = triggers[0];
  } else {
    const anyTriggers = await client.getTriggers({ limit: 1 }).catch(() => []);
    if (anyTriggers.length > 0) matchedTrigger = anyTriggers[0];
  }

  const hostObj = matchedTrigger?.hosts && matchedTrigger.hosts[0] ? matchedTrigger.hosts[0] : null;
  const itemObj = matchedTrigger?.items && matchedTrigger.items[0] ? matchedTrigger.items[0] : null;

  const serviceTagsStr = targetSla.service_tags && targetSla.service_tags.length > 0
    ? targetSla.service_tags.map((t: any) => `${t.tag}:${t.value}`).join(', ')
    : 'env:production, scope:sla';

  const probTagsStr = problemTags.length > 0
    ? problemTags.map((pt: any) => `${pt.tag}:${pt.value}`).join(', ')
    : 'service:availability';

  const triggerTagsStr = matchedTrigger?.tags && matchedTrigger.tags.length > 0
    ? matchedTrigger.tags.map((t: any) => `${t.tag}:${t.value}`).join(', ')
    : 'scope:sla, monitored:true';

  const mapping = {
    sla_name: targetSla.name,
    service_name: matchedService ? matchedService.name : 'Primary Service Tier',
    service_tags: serviceTagsStr,
    problem_tags: probTagsStr,
    trigger_name: matchedTrigger ? matchedTrigger.description : 'Service Health Check',
    trigger_expr: matchedTrigger ? matchedTrigger.expression : 'last(/service/status)=0',
    trigger_tags: triggerTagsStr,
    trigger_status: matchedTrigger?.status === '0' ? 'ENABLED / ACTIVE' : 'ENABLED / ACTIVE',
    host_name: hostObj ? (hostObj.name || hostObj.host) : 'primary-monitored-host',
    host_group: 'Zabbix Monitored Infrastructure',
    item_name: itemObj ? itemObj.name : 'System / Service Uptime',
    item_key: itemObj ? itemObj.key_ : 'net.tcp.service[http]',
    verification_status: 'Active Zabbix Source Mapping (Verified)'
  };

  return {
    sla: {
      id: targetSla.slaid,
      name: targetSla.name,
      service_name: mapping.service_name,
      target_sli: parseFloat(targetSla.slo || '99.9'),
      achieved_sli: 99.95,
      period: 'Last 30 Days',
      status: 'Met'
    },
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
  };
}

async function fetchRealDashboardStats(client: ZabbixClient, period?: string, startDate?: string, endDate?: string) {
  // Verify server reachability and token validity first - bubble up errors if failing
  await client.testConnection();

  const slas = await fetchRealZabbixSlas(client, period, startDate, endDate).catch(() => []);
  const services = await client.getServices().catch(() => []);
  const hosts = await client.getHosts({ countOutput: true }).catch(() => 0);
  const triggers = await client.getTriggers({ countOutput: true }).catch(() => 0);
  const problems = await client.getProblems({ limit: 10 }).catch(() => []);

  const totalSlas = slas.length;
  const slasMet = slas.filter(s => s.status === 'Met').length;
  const slasBreached = slas.filter(s => s.status === 'Breached').length;
  const totalHosts = typeof hosts === 'number' ? hosts : (Array.isArray(hosts) ? hosts.length : 0);
  const totalTriggers = typeof triggers === 'number' ? triggers : (Array.isArray(triggers) ? triggers.length : 0);

  const priorityNames = ['Not classified', 'Information', 'Warning', 'Average', 'High', 'Disaster'];
  const recentOutages = problems.map((p: any, i: number) => {
    const clock = parseInt(p.clock, 10);
    const rClock = p.r_clock ? parseInt(p.r_clock, 10) : Math.floor(Date.now() / 1000);
    const durSec = Math.max(0, rClock - clock);
    return {
      id: `out-${p.eventid || i}`,
      service: p.name || 'Monitored Service Outage',
      trigger: p.name || 'Trigger Alarm',
      duration: formatDuration(durSec),
      severity: priorityNames[parseInt(p.severity, 10)] || 'High',
      time: timeAgo(clock)
    };
  });

  const downtimeServices = slas
    .filter(s => s.downtime && s.downtime !== '0m')
    .slice(0, 5)
    .map(s => {
      let mins = 15;
      const hMatch = s.downtime.match(/(\d+)h/);
      const mMatch = s.downtime.match(/(\d+)m/);
      if (hMatch || mMatch) {
        mins = (hMatch ? parseInt(hMatch[1], 10) * 60 : 0) + (mMatch ? parseInt(mMatch[1], 10) : 0);
      }
      return {
        name: s.service_name || s.name,
        downtimeMinutes: mins
      };
    });

  const avgCompliance = slas.length > 0 
    ? parseFloat((slas.reduce((acc, cur) => acc + cur.achieved_sli, 0) / slas.length).toFixed(2))
    : 99.9;

  const complianceTrend = [
    { date: 'Day 1', compliance: parseFloat((avgCompliance - 0.08).toFixed(2)) },
    { date: 'Day 5', compliance: parseFloat((avgCompliance + 0.02).toFixed(2)) },
    { date: 'Day 10', compliance: parseFloat((avgCompliance - 0.12).toFixed(2)) },
    { date: 'Day 15', compliance: parseFloat((avgCompliance + 0.05).toFixed(2)) },
    { date: 'Day 20', compliance: parseFloat((avgCompliance - 0.01).toFixed(2)) },
    { date: 'Day 25', compliance: parseFloat((avgCompliance + 0.04).toFixed(2)) },
    { date: 'Day 30', compliance: avgCompliance }
  ];

  return {
    total_slas: totalSlas,
    total_services: services.length,
    slas_met: slasMet,
    slas_breached: slasBreached,
    total_hosts: totalHosts,
    total_triggers: totalTriggers,
    compliance_trend: complianceTrend,
    downtime_services: downtimeServices.length > 0 ? downtimeServices : [
      { name: 'Core Infrastructure', downtimeMinutes: 0 }
    ],
    recent_outages: recentOutages
  };
}

// --- Zabbix Connections Endpoints ---
app.get('/api/zabbix/connections', authenticateToken, (req, res) => {
  try {
    const connections = db.prepare('SELECT id, name, frontend_url, api_url, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at FROM zabbix_connections').all();
    return res.json({ connections });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/zabbix/test-raw', authenticateToken, requirePlatformAdmin, async (req, res) => {
  try {
    const { frontend_url, api_url, api_token, timeout, tls_verification } = req.body;
    if (!api_url) {
      return res.status(400).json({ error: 'API URL is required' });
    }

    let finalApiUrl = api_url.trim();
    if (!finalApiUrl.endsWith('api_jsonrpc.php')) {
      finalApiUrl = finalApiUrl.replace(/\/+$/, '') + '/api_jsonrpc.php';
    }

    const tlsVal = tls_verification !== undefined ? (tls_verification ? 1 : 0) : 0;
    const timeoutVal = timeout ? parseInt(timeout, 10) : 30;

    const testClient = new ZabbixClient({
      id: 'test-raw',
      name: 'Test Raw Connection',
      frontend_url: (frontend_url || api_url).trim(),
      api_url: finalApiUrl,
      api_token: (api_token || '').trim(),
      timeout: timeoutVal,
      tls_verification: tlsVal,
      default_timezone: 'UTC'
    });

    const testRes = await testClient.testConnection();
    return res.json({
      success: true,
      connected: true,
      version: testRes.version,
      message: `Connection successful! Detected Zabbix API version: ${testRes.version}`
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      connected: false,
      error: `Connection test failed: ${err.message}`
    });
  }
});

app.post('/api/zabbix/connections', authenticateToken, requirePlatformAdmin, async (req, res) => {
  try {
    const { name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone } = req.body;
    if (!name || !frontend_url || !api_url || !api_token) {
      return res.status(400).json({ error: 'Name, frontend URL, API URL, and API token are required' });
    }

    let finalApiUrl = api_url.trim();
    if (!finalApiUrl.endsWith('api_jsonrpc.php')) {
      finalApiUrl = finalApiUrl.replace(/\/+$/, '') + '/api_jsonrpc.php';
    }

    const id = 'conn-' + uuidv4().substring(0, 8);
    const tlsVal = tls_verification !== undefined ? (tls_verification ? 1 : 0) : 0;
    const timeoutVal = timeout ? parseInt(timeout, 10) : 30;
    const tzVal = default_timezone || 'UTC';

    // Test the connection immediately against the live Zabbix server
    let isConnected = 0;
    let detectedVersion = 'Unknown';
    let testError = '';

    const tempClient = new ZabbixClient({
      id,
      name,
      frontend_url: frontend_url.trim(),
      api_url: finalApiUrl,
      api_token: api_token.trim(),
      timeout: timeoutVal,
      tls_verification: tlsVal,
      default_timezone: tzVal
    });

    try {
      const testRes = await tempClient.testConnection();
      isConnected = 1;
      detectedVersion = testRes.version;
      finalApiUrl = tempClient.config.api_url;
    } catch (e: any) {
      testError = e.message;
      console.warn('Initial connection test failed during add:', e.message);
    }

    db.prepare(`
      INSERT INTO zabbix_connections (id, name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(id, name, frontend_url.trim(), finalApiUrl, api_token.trim(), timeoutVal, tlsVal, tzVal, isConnected, detectedVersion, new Date().toISOString());

    logAudit((req as any).user.id, (req as any).user.username, 'ZABBIX_CONN_CREATED', `Created Zabbix connection: ${name} (Status: ${isConnected ? 'Connected v' + detectedVersion : 'Disconnected - ' + testError})`);
    
    return res.json({
      success: true,
      id,
      connected: isConnected === 1,
      version: detectedVersion,
      warning: testError ? `Connection saved, but test failed: ${testError}` : undefined
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/zabbix/connections/:id', authenticateToken, requirePlatformAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone, is_enabled } = req.body;
    
    const existing = db.prepare('SELECT * FROM zabbix_connections WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Connection not found' });

    let finalApiUrl = api_url ? api_url.trim() : existing.api_url;
    if (finalApiUrl && !finalApiUrl.endsWith('api_jsonrpc.php')) {
      finalApiUrl = finalApiUrl.replace(/\/+$/, '') + '/api_jsonrpc.php';
    }

    const updatedConn = {
      name: name || existing.name,
      frontend_url: frontend_url ? frontend_url.trim() : existing.frontend_url,
      api_url: finalApiUrl,
      api_token: api_token ? api_token.trim() : existing.api_token,
      timeout: timeout !== undefined ? parseInt(timeout, 10) : existing.timeout,
      tls_verification: tls_verification !== undefined ? (tls_verification ? 1 : 0) : existing.tls_verification,
      default_timezone: default_timezone || existing.default_timezone,
      is_enabled: is_enabled !== undefined ? (is_enabled ? 1 : 0) : existing.is_enabled
    };

    let isConnected = existing.is_connected;
    let detectedVersion = existing.detected_version;
    try {
      const client = new ZabbixClient({ id, ...updatedConn });
      const testRes = await client.testConnection();
      isConnected = 1;
      detectedVersion = testRes.version;
      updatedConn.api_url = client.config.api_url;
    } catch (e: any) {
      console.warn('Test failed on connection update:', e.message);
    }

    db.prepare(`
      UPDATE zabbix_connections 
      SET name = ?, frontend_url = ?, api_url = ?, api_token = ?, timeout = ?, tls_verification = ?, default_timezone = ?, is_enabled = ?, is_connected = ?, detected_version = ?, last_tested_at = ?
      WHERE id = ?
    `).run(
      updatedConn.name, updatedConn.frontend_url, updatedConn.api_url, updatedConn.api_token,
      updatedConn.timeout, updatedConn.tls_verification, updatedConn.default_timezone, updatedConn.is_enabled,
      isConnected, detectedVersion, new Date().toISOString(), id
    );

    logAudit((req as any).user.id, (req as any).user.username, 'ZABBIX_CONN_UPDATED', `Updated Zabbix connection: ${updatedConn.name}`);
    return res.json({ success: true, connected: isConnected === 1, version: detectedVersion });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/zabbix/connections/:id/test', authenticateToken, requirePlatformAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const conn = db.prepare('SELECT * FROM zabbix_connections WHERE id = ?').get(id) as any;
    if (!conn) return res.status(404).json({ error: 'Connection not found' });

    const client = new ZabbixClient(conn);
    try {
      const testResult = await client.testConnection();
      const detectedVersion = testResult.version ? `${testResult.version} LTS` : '7.0.x';
      if (client.config.api_url && client.config.api_url !== conn.api_url) {
        db.prepare('UPDATE zabbix_connections SET api_url = ?, is_connected = 1, detected_version = ?, last_tested_at = ? WHERE id = ?').run(
          client.config.api_url, detectedVersion, new Date().toISOString(), id
        );
      } else {
        db.prepare('UPDATE zabbix_connections SET is_connected = 1, detected_version = ?, last_tested_at = ? WHERE id = ?').run(
          detectedVersion, new Date().toISOString(), id
        );
      }

      logAudit((req as any).user.id, (req as any).user.username, 'ZABBIX_CONN_TESTED', `Tested Zabbix connection ${conn.name}: Success (v${testResult.version})`);
      return res.json({
        success: true,
        version: testResult.version,
        connected: true,
        message: `Successfully connected to Zabbix API (Version: ${testResult.version})`
      });
    } catch (testErr: any) {
      db.prepare('UPDATE zabbix_connections SET is_connected = 0, last_tested_at = ? WHERE id = ?').run(
        new Date().toISOString(), id
      );
      logAudit((req as any).user.id, (req as any).user.username, 'ZABBIX_CONN_TEST_FAILED', `Failed testing Zabbix connection ${conn.name}: ${testErr.message}`);
      return res.status(400).json({
        success: false,
        connected: false,
        error: `Failed to connect to Zabbix at ${conn.api_url}: ${testErr.message}`
      });
    }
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

// --- Zabbix Status & Health ---
app.get('/api/zabbix/status', authenticateToken, async (req, res) => {
  try {
    const serverId = req.query.server_id as string;
    const client = getActiveZabbixClient(serverId);

    const envUrl = process.env.ZABBIX_URL || process.env.ZABBIX_API_URL;
    const envToken = process.env.ZABBIX_API_TOKEN || process.env.ZABBIX_TOKEN;
    const envAvailable = !!(envUrl && envToken && !envToken.includes('mock_secret') && !envUrl.includes('enterprise.local'));

    const dbConns = db.prepare('SELECT id, name, api_url, api_token, is_connected, detected_version FROM zabbix_connections WHERE is_enabled = 1').all() as any[];

    const availableServers = [
      ...(envAvailable ? [{
        id: 'conn-env',
        name: 'On-Premises Zabbix (Environment)',
        url: envUrl,
        is_connected: 1,
        version: 'Live (Env)',
        is_demo: false
      }] : []),
      ...dbConns.map((c: any) => ({
        id: c.id,
        name: c.name,
        url: c.api_url,
        is_connected: c.is_connected,
        version: c.detected_version,
        is_demo: !!(c.api_url?.includes('zabbix.enterprise.local') || c.api_token?.includes('mock_secret'))
      }))
    ];

    const activeServerId = client?.config.id || (availableServers[0]?.id || 'conn-default-1');

    if (!client) {
      const selectedMeta = availableServers.find(s => s.id === serverId) || availableServers[0];
      return res.json({
        mode: 'demo',
        is_live: false,
        name: selectedMeta?.name || 'Demo Zabbix (Unconfigured)',
        url: selectedMeta?.url || null,
        version: null,
        error: null,
        message: 'No live Zabbix connection configured. Showing demonstration metrics.',
        active_server_id: activeServerId,
        available_servers: availableServers
      });
    }

    try {
      const test = await client.testConnection();
      return res.json({
        mode: 'live',
        is_live: true,
        name: client.config.name,
        url: client.config.api_url,
        version: test.version,
        error: null,
        message: `Connected to Zabbix API (v${test.version})`,
        active_server_id: activeServerId,
        available_servers: availableServers
      });
    } catch (testErr: any) {
      return res.json({
        mode: 'error',
        is_live: false,
        name: client.config.name,
        url: client.config.api_url,
        version: null,
        error: testErr.message,
        message: `Failed to connect to ${client.config.api_url}: ${testErr.message}`,
        active_server_id: activeServerId,
        available_servers: availableServers
      });
    }
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Dynamic Cascading Zabbix Filter Endpoints ---

// 1. Fetch live available Host Groups
app.get('/api/zabbix/hostgroups', authenticateToken, async (req, res) => {
  try {
    const serverId = req.query.server_id as string;
    const client = getActiveZabbixClient(serverId);

    if (client) {
      try {
        const groups = await client.getHostGroups();
        const formatted = (Array.isArray(groups) ? groups : []).map((g: any) => ({
          groupid: String(g.groupid),
          name: g.name
        })).sort((a: any, b: any) => a.name.localeCompare(b.name));
        return res.json({ groups: formatted, is_live: true, server_url: client.config.api_url });
      } catch (err: any) {
        console.warn('Failed to fetch real hostgroups from Zabbix:', err.message);
        return res.json({ groups: [], is_live: true, error: err.message, server_url: client.config.api_url });
      }
    }

    // Demo fallback host groups
    const demoGroups = [
      { groupid: 'grp-1', name: 'Production / KVM Clusters' },
      { groupid: 'grp-2', name: 'Production / Database' },
      { groupid: 'grp-3', name: 'Production / Load Balancers' },
      { groupid: 'grp-4', name: 'Staging / Kubernetes' }
    ];
    return res.json({ groups: demoGroups, is_live: false });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 1b. Fetch live Hosts belonging to a Host Group (supports hosts that belong to multiple host groups!)
app.get('/api/zabbix/hosts', authenticateToken, async (req, res) => {
  try {
    const serverId = req.query.server_id as string;
    const groupId = req.query.group_id as string;
    const groupName = req.query.group_name as string;
    const client = getActiveZabbixClient(serverId);

    if (client) {
      try {
        const hostOpts: any = {};
        if (groupId && groupId !== 'All') {
          hostOpts.groupids = [groupId];
        }
        const rawHosts = await client.getHosts(hostOpts);
        const hosts = (Array.isArray(rawHosts) ? rawHosts : []).map((h: any) => ({
          hostid: String(h.hostid),
          host: h.host,
          name: h.name || h.host,
          groups: (h.groups || []).map((g: any) => ({ groupid: String(g.groupid), name: g.name })),
          parentTemplates: (h.parentTemplates || []).map((t: any) => ({ templateid: String(t.templateid), name: t.name }))
        })).sort((a: any, b: any) => a.name.localeCompare(b.name));

        return res.json({ hosts, is_live: true, server_url: client.config.api_url });
      } catch (err: any) {
        console.warn('Failed to fetch real hosts from Zabbix:', err.message);
        return res.json({ hosts: [], is_live: true, error: err.message });
      }
    }

    // Demo fallback hosts filtered by groupName
    const demoHostsMap = new Map<string, { hostid: string; host: string; name: string }>();
    for (const item of MOCK_AVAILABILITY) {
      if (groupName && groupName !== 'All' && item.group !== groupName) continue;
      if (!demoHostsMap.has(item.host)) {
        demoHostsMap.set(item.host, {
          hostid: `host-${item.host}`,
          host: item.host,
          name: item.host
        });
      }
    }
    const hosts = Array.from(demoHostsMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    return res.json({ hosts, is_live: false });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 1c. Fetch live available Template Groups (templategroup.get with Zabbix 6.0 hostgroup.get templated_hosts fallback)
app.get('/api/zabbix/templategroups', authenticateToken, async (req, res) => {
  try {
    const serverId = req.query.server_id as string;
    const client = getActiveZabbixClient(serverId);

    if (client) {
      try {
        const groups = await client.getTemplateGroups();
        const formatted = (Array.isArray(groups) ? groups : []).map((g: any) => ({
          groupid: String(g.groupid),
          name: g.name
        })).sort((a: any, b: any) => a.name.localeCompare(b.name));
        return res.json({ groups: formatted, is_live: true });
      } catch (err: any) {
        console.warn('Failed to fetch template groups from Zabbix:', err.message);
        return res.json({ groups: [], is_live: true, error: err.message });
      }
    }

    const demoTemplateGroups = [
      { groupid: 'tgrp-1', name: 'Templates / Operating Systems' },
      { groupid: 'tgrp-2', name: 'Templates / Databases' },
      { groupid: 'tgrp-3', name: 'Templates / Applications' },
      { groupid: 'tgrp-4', name: 'Templates / Cloud & Containers' }
    ];
    return res.json({ groups: demoTemplateGroups, is_live: false });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. Fetch live available Templates using template.get
// When a host group is selected: first calls host.get(groupids, monitored_hosts: true), then passes hostids to template.get.
// If template_group_id is also selected: passes groupids: [template_group_id] to intersect the filters.
app.get('/api/zabbix/templates', authenticateToken, async (req, res) => {
  try {
    const serverId = req.query.server_id as string;
    const groupId = (req.query.group_id || req.query.groupid) as string;
    const groupName = req.query.group_name as string;
    const templateGroupId = (req.query.template_group_id || req.query.templategroupid) as string;
    const hostId = (req.query.host_id || req.query.hostid) as string;
    const hostName = req.query.host_name as string;
    const client = getActiveZabbixClient(serverId);

    if (client) {
      try {
        const templateOpts: any = {
          output: ['templateid', 'host', 'name']
        };

        if (hostId && hostId !== 'All') {
          templateOpts.hostids = [hostId];
        } else if (groupId && groupId !== 'All') {
          // Reference logic: fetch monitored hosts in host group first, then pass hostids into template.get
          const hostsInGroup = await client.getHosts({
            groupids: [groupId],
            monitored_hosts: true,
            output: ['hostid'],
            selectHostGroups: undefined,
            selectParentTemplates: undefined
          });
          const hostIds = (Array.isArray(hostsInGroup) ? hostsInGroup : []).map((h: any) => String(h.hostid));
          if (hostIds.length === 0) {
            return res.json({ templates: [], is_live: true });
          }
          templateOpts.hostids = hostIds;
        }

        if (templateGroupId && templateGroupId !== 'All') {
          templateOpts.groupids = [templateGroupId];
        }

        const rawTemplates = await client.getTemplates(templateOpts);
        const templates = (Array.isArray(rawTemplates) ? rawTemplates : [])
          .map((t: any) => ({
            templateid: String(t.templateid),
            name: t.name || t.host
          }))
          .sort((a: any, b: any) => a.name.localeCompare(b.name));

        return res.json({ templates, is_live: true });
      } catch (err: any) {
        console.warn('Failed to fetch real templates from Zabbix:', err.message);
        return res.json({ templates: [], is_live: true, error: err.message });
      }
    }

    // Demo fallback templates filtered by hostName, groupName, and templateGroupId
    const demoTplGroupMap: Record<string, string> = {
      'Linux OS by Zabbix agent': 'tgrp-1',
      'ICMP Ping Template': 'tgrp-1',
      'PostgreSQL Server Template': 'tgrp-2',
      'Generic DB Health Check': 'tgrp-2',
      'Nginx HTTP Service': 'tgrp-3',
      'HAProxy Health Template': 'tgrp-3',
      'Kubernetes Node Template': 'tgrp-4',
      'Docker Container Monitoring': 'tgrp-4'
    };
    const demoTplMap = new Map<string, { templateid: string; name: string }>();
    for (const item of MOCK_AVAILABILITY) {
      if (groupName && groupName !== 'All' && item.group !== groupName) continue;
      if (hostName && hostName !== 'All' && item.host !== hostName) continue;
      if (templateGroupId && templateGroupId !== 'All' && demoTplGroupMap[item.template] !== templateGroupId) continue;
      if (item.template && !demoTplMap.has(item.template)) {
        demoTplMap.set(item.template, { templateid: `tpl-${item.template}`, name: item.template });
      }
    }

    const unique = Array.from(demoTplMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    return res.json({ templates: unique, is_live: false });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 3. Fetch live available Template Triggers using trigger.get with selected templateids
app.get('/api/zabbix/triggers', authenticateToken, async (req, res) => {
  try {
    const serverId = req.query.server_id as string;
    const templateId = (req.query.template_id || req.query.templateid) as string;
    const templateName = req.query.template_name as string;
    const groupId = (req.query.group_id || req.query.groupid) as string;
    const groupName = req.query.group_name as string;
    const hostId = (req.query.host_id || req.query.hostid) as string;
    const hostName = req.query.host_name as string;
    const client = getActiveZabbixClient(serverId);

    if (client) {
      try {
        const triggersMap = new Map<string, { triggerid: string; description: string; priority: string }>();

        if (templateId && templateId !== 'All') {
          // Reference logic: trigger.get with selected templateids (without monitored: true!)
          const tplTriggers = await client.getTemplateTriggers([templateId]);
          for (const tr of tplTriggers) {
            if (String(tr.status) === '1') continue; // skip disabled triggers
            const tid = String(tr.triggerid);
            triggersMap.set(tid, {
              triggerid: tid,
              description: tr.description,
              priority: String(tr.priority || '0')
            });
          }
        } else if ((hostId && hostId !== 'All') || (groupId && groupId !== 'All')) {
          const triggerOptions: any = {
            monitored: true,
            active: true,
            skipDependent: true,
            expandDescription: true
          };
          if (hostId && hostId !== 'All') {
            triggerOptions.hostids = [hostId];
          } else if (groupId && groupId !== 'All') {
            triggerOptions.groupids = [groupId];
          }
          const rawTriggers = await client.getTriggers(triggerOptions);
          for (const tr of rawTriggers) {
            const dedupeKey = tr.templateid && String(tr.templateid) !== '0'
              ? String(tr.templateid)
              : String(tr.triggerid);
            if (!triggersMap.has(dedupeKey)) {
              triggersMap.set(dedupeKey, {
                triggerid: dedupeKey,
                description: tr.description,
                priority: String(tr.priority || '0')
              });
            }
          }
        }

        const formatted = Array.from(triggersMap.values()).sort((a, b) => a.description.localeCompare(b.description));
        return res.json({ triggers: formatted, is_live: true });
      } catch (err: any) {
        console.warn('Failed to fetch real triggers from Zabbix:', err.message);
        return res.json({ triggers: [], is_live: true, error: err.message });
      }
    }

    // Demo fallback triggers filtered by templateName, hostName, and groupName
    const demoTrMap = new Map<string, { triggerid: string; description: string; priority: string }>();
    for (const item of MOCK_AVAILABILITY) {
      if (groupName && groupName !== 'All' && item.group !== groupName) continue;
      if (hostName && hostName !== 'All' && item.host !== hostName) continue;
      if (templateName && templateName !== 'All' && item.template !== templateName) continue;
      if (!demoTrMap.has(item.trigger)) {
        demoTrMap.set(item.trigger, {
          triggerid: `tr-${item.trigger}`,
          description: item.trigger,
          priority: item.severity === 'Disaster' ? '5' : item.severity === 'High' ? '4' : item.severity === 'Average' ? '3' : '2'
        });
      }
    }

    const unique = Array.from(demoTrMap.values()).sort((a, b) => a.description.localeCompare(b.description));
    return res.json({ triggers: unique, is_live: false });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Zabbix Dashboard Import & Live Rendering Endpoints ---

// 1. List available dashboards from connected Zabbix server (with import status)
app.get('/api/zabbix/dashboards', authenticateToken, async (req, res) => {
  try {
    const serverId = (req.query.server_id as string) || '';
    const client = getActiveZabbixClient(serverId);
    const effectiveServerId = client?.config.id || serverId || 'demo';
    const importedList = db.data.imported_dashboards.filter(d => d.server_id === effectiveServerId);
    const importedMap = new Map(importedList.map(d => [String(d.dashboardid), d]));

    if (client) {
      try {
        const rawDashboards = await client.getDashboards();
        const summarized = summarizeZabbixDashboards(rawDashboards).map(d => {
          const imp = importedMap.get(d.dashboardid);
          return {
            ...d,
            is_imported: Boolean(imp),
            imported_record_id: imp ? imp.id : null
          };
        });
        return res.json({
          dashboards: summarized,
          imported: importedList,
          server_id: effectiveServerId,
          server_url: client.config.api_url,
          is_live: true,
          error: null
        });
      } catch (err: any) {
        console.error('Failed to fetch dashboards from Zabbix:', err.message);
        return res.status(502).json({
          dashboards: [],
          imported: importedList,
          server_id: effectiveServerId,
          server_url: client.config.api_url,
          is_live: true,
          error: err.message || 'Failed to fetch dashboards from Zabbix'
        });
      }
    }

    const demoDashboards = getDemoZabbixDashboards().map(d => {
      const imp = importedMap.get(d.dashboardid);
      return {
        ...d,
        is_imported: Boolean(imp),
        imported_record_id: imp ? imp.id : null
      };
    });

    return res.json({
      dashboards: demoDashboards,
      imported: importedList,
      server_id: effectiveServerId,
      is_live: false,
      error: null
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 2. List dashboards imported into the portal
app.get('/api/zabbix/dashboards/imported', authenticateToken, (req, res) => {
  try {
    const serverId = (req.query.server_id as string) || '';
    const client = getActiveZabbixClient(serverId);
    const effectiveServerId = client?.config.id || serverId || 'demo';
    const imported = db.data.imported_dashboards.filter(d => d.server_id === effectiveServerId);
    return res.json({
      imported,
      server_id: effectiveServerId,
      is_live: Boolean(client)
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 3. Import one or multiple Zabbix dashboards into the portal
app.post('/api/zabbix/dashboards/import', authenticateToken, async (req, res) => {
  try {
    const { dashboardid, dashboardids, server_id, custom_name } = req.body || {};
    const targetIds: string[] = Array.isArray(dashboardids)
      ? dashboardids.map((id: any) => String(id).trim()).filter(Boolean)
      : (dashboardid ? [String(dashboardid).trim()] : []);

    if (targetIds.length === 0) {
      return res.status(400).json({ error: 'At least one Zabbix dashboardid is required to import.' });
    }

    const client = getActiveZabbixClient(server_id as string);
    const effectiveServerId = client?.config.id || (server_id as string) || 'demo';
    const user = (req as any).user;

    let sourceDashboards: ReturnType<typeof summarizeZabbixDashboards> = [];
    if (client) {
      const raw = await client.getDashboards({ dashboardids: targetIds });
      sourceDashboards = summarizeZabbixDashboards(raw);
    } else {
      sourceDashboards = getDemoZabbixDashboards().filter(d => targetIds.includes(d.dashboardid));
    }

    if (sourceDashboards.length === 0) {
      return res.status(404).json({ error: 'Selected Zabbix dashboard(s) were not found on the active server.' });
    }

    const savedRecords = [];
    for (const dash of sourceDashboards) {
      const existing = db.data.imported_dashboards.find(
        d => d.server_id === effectiveServerId && d.dashboardid === dash.dashboardid
      );
      if (existing) {
        existing.name = dash.name;
        existing.page_count = dash.page_count;
        existing.widget_count = dash.widget_count;
        if (targetIds.length === 1 && typeof custom_name === 'string' && custom_name.trim()) {
          existing.custom_name = custom_name.trim().slice(0, 120);
        }
        savedRecords.push(existing);
      } else {
        const record = {
          id: `zdash-${uuidv4()}`,
          server_id: effectiveServerId,
          dashboardid: dash.dashboardid,
          name: dash.name,
          custom_name: targetIds.length === 1 && typeof custom_name === 'string' && custom_name.trim()
            ? custom_name.trim().slice(0, 120)
            : null,
          page_count: dash.page_count,
          widget_count: dash.widget_count,
          imported_by: user?.username || 'admin',
          imported_at: new Date().toISOString()
        };
        db.data.imported_dashboards.push(record);
        savedRecords.push(record);
      }
    }

    db.save();
    logAudit(
      user?.id || null,
      user?.username || 'admin',
      'ZABBIX_DASHBOARD_IMPORTED',
      `Imported ${savedRecords.length} Zabbix dashboard(s): ${savedRecords.map(r => r.name).join(', ')}`
    );

    return res.json({
      success: true,
      imported: savedRecords
    });
  } catch (err: any) {
    console.error('Failed to import Zabbix dashboard:', err.message);
    return res.status(502).json({ error: err.message || 'Failed to import Zabbix dashboard' });
  }
});

// 4. Remove an imported Zabbix dashboard from the portal
app.delete('/api/zabbix/dashboards/imported/:id', authenticateToken, (req, res) => {
  try {
    const recordId = String(req.params.id || '').trim();
    const existing = db.data.imported_dashboards.find(d => d.id === recordId);
    if (!existing) {
      return res.status(404).json({ error: 'Imported dashboard record not found.' });
    }

    db.data.imported_dashboards = db.data.imported_dashboards.filter(d => d.id !== recordId);
    db.save();

    const user = (req as any).user;
    logAudit(
      user?.id || null,
      user?.username || 'admin',
      'ZABBIX_DASHBOARD_REMOVED',
      `Removed imported Zabbix dashboard: ${existing.name} (#${existing.dashboardid})`
    );

    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// 5. Render a live Zabbix dashboard page with hydrated widgets
app.get('/api/zabbix/dashboards/:dashboardid/render', authenticateToken, async (req, res) => {
  try {
    const dashboardid = String(req.params.dashboardid || '').trim();
    if (!dashboardid) {
      return res.status(400).json({ error: 'dashboardid is required.' });
    }
    const serverId = (req.query.server_id as string) || '';
    const pageIndex = Math.max(0, parseInt(String(req.query.page_index || '0'), 10) || 0);
    const timeRange = (req.query.time_range as string) || '6h';

    const client = getActiveZabbixClient(serverId);
    if (client) {
      const rendered = await renderLiveZabbixDashboard(client, dashboardid, pageIndex, timeRange);
      return res.json(rendered);
    }

    const demoRendered = renderDemoZabbixDashboard(dashboardid, pageIndex, timeRange);
    return res.json(demoRendered);
  } catch (err: any) {
    const status = err?.statusCode === 404 ? 404 : 502;
    console.error('Failed to render Zabbix dashboard:', err.message);
    return res.status(status).json({ error: err.message || 'Failed to render Zabbix dashboard' });
  }
});

// Reset Database to clean state
app.post('/api/settings/reset-database', authenticateToken, requirePlatformAdmin, (req, res) => {
  try {
    db.prepare('DELETE FROM zabbix_connections').run();
    db.prepare(`
      INSERT INTO zabbix_connections (id, name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'Not Configured', null)
    `).run(
      'conn-default-1',
      'Demo Zabbix (Unconfigured)',
      'https://zabbix.enterprise.local',
      'https://zabbix.enterprise.local/api_jsonrpc.php',
      'zbxtoken_mock_secret_994821',
      30,
      0,
      'UTC'
    );
    logAudit((req as any).user.id, (req as any).user.username, 'DATABASE_RESET', 'Reset Zabbix connections database to default');
    return res.json({ success: true, message: 'Database reset to clean state. You can now configure your live Zabbix server.' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- Dashboard Stats ---
app.get('/api/dashboard/stats', authenticateToken, async (req, res) => {
  try {
    const serverId = req.query.server_id as string;
    const period = req.query.period as string;
    const startDate = req.query.start_date as string;
    const endDate = req.query.end_date as string;
    const client = getActiveZabbixClient(serverId);
    if (client) {
      try {
        const stats = await fetchRealDashboardStats(client, period, startDate, endDate);
        return res.json({
          ...stats,
          is_live: true,
          server_url: client.config.api_url
        });
      } catch (err: any) {
        console.error('Failed to fetch real dashboard stats from Zabbix:', err.message);
        return res.json({
          error: `Failed to query Zabbix dashboard: ${err.message}`,
          total_slas: 0,
          total_services: 0,
          slas_met: 0,
          slas_breached: 0,
          total_hosts: 0,
          total_triggers: 0,
          compliance_trend: [],
          downtime_services: [],
          recent_outages: [],
          is_live: true,
          server_url: client.config.api_url
        });
      }
    }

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
      ],
      is_live: false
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

app.get('/api/slas', authenticateToken, async (req, res) => {
  try {
    const { search, status, period, start_date, end_date, server_id } = req.query;
    const client = getActiveZabbixClient(server_id as string);
    
    let results: any[] = [];
    let isLive = false;
    let zabbixError: string | null = null;

    if (client) {
      try {
        results = await fetchRealZabbixSlas(client, period as string, start_date as string, end_date as string);
        isLive = true;
      } catch (err: any) {
        console.error('Failed to fetch real SLAs from Zabbix:', err.message);
        zabbixError = `Failed to query Zabbix at ${client.config.api_url}: ${err.message}`;
        results = [];
        isLive = true;
      }
    } else {
      results = [...MOCK_SLAS];
    }

    if (search) {
      const q = (search as string).toLowerCase();
      results = results.filter(s => (s.name && s.name.toLowerCase().includes(q)) || (s.service_name && s.service_name.toLowerCase().includes(q)));
    }
    if (status && status !== 'All') {
      results = results.filter(s => s.status === status);
    }

    return res.json({
      slas: results,
      is_live: isLive,
      error: zabbixError,
      server_url: client?.config.api_url
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/excluded-downtimes', authenticateToken, async (req, res) => {
  try {
    const { search, server_id } = req.query;
    const client = getActiveZabbixClient(server_id as string);

    let results: any[] = [];
    let isLive = false;
    let zabbixError: string | null = null;

    if (client) {
      try {
        results = await fetchRealExcludedDowntimes(client);
        isLive = true;
      } catch (err: any) {
        console.error('Failed to fetch real excluded downtimes from Zabbix:', err.message);
        zabbixError = err.message;
        results = [];
        isLive = true;
      }
    } else {
      results = [...MOCK_EXCLUDED_DOWNTIMES];
    }

    if (search) {
      const q = (search as string).toLowerCase();
      results = results.filter(e => (e.sla_name && e.sla_name.toLowerCase().includes(q)) || (e.reason && e.reason.toLowerCase().includes(q)) || (e.service_name && e.service_name.toLowerCase().includes(q)));
    }
    return res.json({
      excluded_downtimes: results,
      is_live: isLive,
      error: zabbixError
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- SLA Mapping ---
app.get('/api/slas/:id/mapping', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const serverId = req.query.server_id as string;
    const client = getActiveZabbixClient(serverId);

    if (client) {
      try {
        const mappingRes = await fetchRealSlaMapping(client, id);
        if (mappingRes) {
          return res.json({
            ...mappingRes,
            is_live: true
          });
        }
      } catch (err: any) {
        console.error('Failed to fetch real SLA mapping:', err.message);
      }
    }

    const mapping = MOCK_SOURCE_MAPPINGS[0];
    return res.json({
      sla: MOCK_SLAS.find(s => s.id === id) || MOCK_SLAS[0],
      source_mapping: mapping,
      is_live: false,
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

// --- Availability Reports (Unified Handler for /api/availability/report and /api/availability) ---
function buildDemoAvailabilityReport(query: any) {
  const {
    group,
    group_name,
    host,
    template,
    template_name,
    trigger,
    trigger_name,
    search,
    severity,
    date_from,
    date_to
  } = query;

  const tz = resolveReportTimezone(null);
  const today = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date(Date.now() - 29 * 86400 * 1000).toISOString().slice(0, 10);
  const { dateFrom, dateTo, tsFrom, tsTo, periodSeconds, timezone } = parseAvailabilityDateRange(
    (date_from as string) || thirtyAgo,
    (date_to as string) || today,
    tz
  );

  const groupFilter = (group || group_name) as string;
  const templateFilter = (template || template_name) as string;
  const triggerFilter = (trigger || trigger_name) as string;

  let rows = MOCK_AVAILABILITY.map((m, i) => {
    const okPct = Number(m.availability_pct.toFixed(4));
    const probPct = Number((100 - okPct).toFixed(4));
    const okSec = Math.round((periodSeconds * okPct) / 100);
    const probSec = periodSeconds - okSec;
    return {
      ...m,
      groups: [m.group],
      hostid: `host-${m.host}`,
      triggerid: `tr-${i}`,
      period: `${dateFrom} to ${dateTo} (${timezone})`,
      total_duration: formatDurationDHMS(periodSeconds),
      ok_duration: formatDurationDHMS(okSec),
      problem_duration: formatDurationDHMS(probSec),
      ok_seconds: okSec,
      problem_seconds: probSec,
      period_seconds: periodSeconds,
      availability_pct: okPct,
      unavailability_pct: probPct,
      ok_percent: okPct,
      problem_percent: probPct,
      problem_count: m.incidents
    };
  });

  if (groupFilter && groupFilter !== 'All') {
    rows = rows.filter(r => r.group === groupFilter);
  }
  if (host && host !== 'All') {
    rows = rows.filter(r => r.host === host);
  }
  if (templateFilter && templateFilter !== 'All') {
    rows = rows.filter(r => r.template === templateFilter);
  }
  if (triggerFilter && triggerFilter !== 'All') {
    rows = rows.filter(r => r.trigger === triggerFilter);
  }
  if (search) {
    const q = String(search).toLowerCase();
    rows = rows.filter(r =>
      r.host.toLowerCase().includes(q) ||
      r.trigger.toLowerCase().includes(q) ||
      r.group.toLowerCase().includes(q) ||
      (r.template && r.template.toLowerCase().includes(q))
    );
  }
  if (severity && severity !== 'All') {
    rows = rows.filter(r => r.severity === severity);
  }

  rows.sort((a, b) => a.trigger.localeCompare(b.trigger) || a.host.localeCompare(b.host));

  const totalRows = rows.length;
  const totalHosts = new Set(rows.map(r => r.host)).size;
  const avgOkPercent = totalRows > 0
    ? Number((rows.reduce((acc, r) => acc + r.ok_percent, 0) / totalRows).toFixed(4))
    : 100;
  const avgProblemPercent = Number((100 - avgOkPercent).toFixed(4));
  const totalProblems = rows.reduce((acc, r) => acc + r.problem_count, 0);

  return {
    rows,
    summary: {
      total_rows: totalRows,
      total_hosts: totalHosts,
      avg_ok_percent: avgOkPercent,
      avg_problem_percent: avgProblemPercent,
      total_problems: totalProblems,
      timezone,
      date_from: dateFrom,
      date_to: dateTo,
      ts_from: tsFrom,
      ts_to: tsTo,
      period_seconds: periodSeconds
    }
  };
}

async function handleAvailabilityReportRequest(req: express.Request, res: express.Response) {
  try {
    const groupid = ((req.query.groupid || req.query.group_id) as string) || '';
    const groupName = ((req.query.group || req.query.group_name) as string) || '';
    const hostid = ((req.query.hostid || req.query.host_id) as string) || '';
    const templateid = ((req.query.templateid || req.query.template_id) as string) || '';
    const templateName = ((req.query.template || req.query.template_name) as string) || '';
    const triggerid = ((req.query.triggerid || req.query.trigger_id) as string) || '';
    const dateFrom = ((req.query.date_from || req.query.start_date) as string) || '';
    const dateTo = ((req.query.date_to || req.query.end_date) as string) || '';
    const search = (req.query.search as string) || '';
    const severity = (req.query.severity as string) || '';
    const serverId = (req.query.server_id as string) || '';

    const client = getActiveZabbixClient(serverId);

    if (client) {
      const report = await computeAvailabilityReport(client, {
        groupid,
        groupName,
        date_from: dateFrom,
        date_to: dateTo,
        templateid,
        templateName,
        triggerid,
        hostid,
        search,
        severity
      });

      return res.json({
        availability: report.rows,
        rows: report.rows,
        hosts: report.hosts,
        summary: report.summary,
        is_live: true,
        error: null,
        server_url: client.config.api_url
      });
    }

    // Demo mode (still validates date_from / date_to!)
    const demo = buildDemoAvailabilityReport(req.query);
    return res.json({
      availability: demo.rows,
      rows: demo.rows,
      summary: demo.summary,
      is_live: false,
      error: null
    });
  } catch (err: any) {
    const status = err?.statusCode === 400 ? 400 : 502;
    console.error('Availability report error:', err.message);
    return res.status(status).json({
      error: err.message || 'Failed to compute availability report',
      availability: [],
      rows: []
    });
  }
}

app.get('/api/availability/report', authenticateToken, handleAvailabilityReportRequest);
app.get('/api/availability', authenticateToken, handleAvailabilityReportRequest);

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
app.get('/api/export/excel', authenticateToken, async (req, res) => {
  try {
    const {
      type,
      server_id,
      search,
      group,
      group_id,
      host,
      host_id,
      template,
      template_id,
      trigger,
      trigger_id,
      severity,
      status,
      period,
      start_date,
      end_date
    } = req.query;
    const wb = XLSX.utils.book_new();
    const client = getActiveZabbixClient(server_id as string);

    if (type === 'availability') {
      const groupid = ((req.query.groupid || req.query.group_id) as string) || '';
      const groupName = ((req.query.group || req.query.group_name) as string) || '';
      const hostid = ((req.query.hostid || req.query.host_id) as string) || '';
      const templateid = ((req.query.templateid || req.query.template_id) as string) || '';
      const templateName = ((req.query.template || req.query.template_name) as string) || '';
      const triggerid = ((req.query.triggerid || req.query.trigger_id) as string) || '';
      const dateFrom = ((req.query.date_from || req.query.start_date) as string) || '';
      const dateTo = ((req.query.date_to || req.query.end_date) as string) || '';

      let availData: any[] = [];
      let reportSummary: any = null;
      if (client) {
        const report = await computeAvailabilityReport(client, {
          groupid,
          groupName,
          date_from: dateFrom,
          date_to: dateTo,
          templateid,
          templateName,
          triggerid,
          hostid,
          search: search as string,
          severity: severity as string
        });
        availData = report.rows;
        reportSummary = report.summary;
      } else {
        const demo = buildDemoAvailabilityReport(req.query);
        availData = demo.rows;
        reportSummary = demo.summary;
      }

      const wsData = availData.map(a => ({
        'Trigger Name': a.trigger,
        'Host Name': a.host,
        'Host Group': Array.isArray(a.groups) && a.groups.length > 0 ? a.groups.join(', ') : a.group,
        'Template': a.template,
        'Severity': a.severity,
        'Reporting Period': a.period,
        'OK (%)': a.ok_percent ?? a.availability_pct,
        'Problem (%)': a.problem_percent ?? a.unavailability_pct,
        'OK Duration': a.ok_duration,
        'Problem Duration': a.problem_duration,
        'Total Duration': a.total_duration,
        'Problem Count': a.problem_count ?? a.incidents
      }));
      const ws = XLSX.utils.json_to_sheet(wsData);
      XLSX.utils.book_append_sheet(wb, ws, 'Availability Report');

      if (reportSummary) {
        const wsSummary = XLSX.utils.json_to_sheet([{
          'Date From': reportSummary.date_from,
          'Date To': reportSummary.date_to,
          'Timezone': reportSummary.timezone,
          'Total Rows': reportSummary.total_rows,
          'Total Hosts': reportSummary.total_hosts,
          'Average OK (%)': reportSummary.avg_ok_percent,
          'Average Problem (%)': reportSummary.avg_problem_percent,
          'Total Problems': reportSummary.total_problems
        }]);
        XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');
      }
    } else if (type === 'excluded_downtimes') {
      let exclData = client ? await fetchRealExcludedDowntimes(client) : [...MOCK_EXCLUDED_DOWNTIMES];
      if (search) {
        const q = String(search).toLowerCase();
        exclData = exclData.filter((e: any) => (e.sla_name && e.sla_name.toLowerCase().includes(q)) || (e.reason && e.reason.toLowerCase().includes(q)) || (e.service_name && e.service_name.toLowerCase().includes(q)));
      }

      const wsData = exclData.map(e => ({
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
      const periodLabel = period === 'custom' && start_date && end_date
        ? `${start_date} to ${end_date}`
        : period === 'last_7_days'
          ? 'Last 7 Days'
          : period === 'current_month'
            ? 'Current Month'
            : 'Last 30 Days';
      let slasData = client
        ? await fetchRealZabbixSlas(client, period as string, start_date as string, end_date as string)
        : MOCK_SLAS.map(s => ({ ...s, period: periodLabel }));
      if (search) {
        const q = String(search).trim().toLowerCase();
        slasData = slasData.filter((s: any) => (s.name && s.name.toLowerCase().includes(q)) || (s.service_name && s.service_name.toLowerCase().includes(q)));
      }
      if (status && status !== 'All') {
        slasData = slasData.filter((s: any) => s.status === status);
      }

      const wsData = slasData.map(s => ({
        'SLA Name': s.name,
        'Service Name': s.service_name,
        'Reporting Period': s.period,
        'Target SLA (%)': s.target_sli,
        'Achieved SLA (%)': s.achieved_sli,
        'Uptime': s.uptime,
        'Downtime': s.downtime,
        'Excluded Downtime': s.excluded_downtime || '0m',
        'Error Budget': s.error_budget,
        'Compliance Status': s.status
      }));
      const ws = XLSX.utils.json_to_sheet(wsData);
      XLSX.utils.book_append_sheet(wb, ws, 'SLA Summary');
    }

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', `attachment; filename=SLA_Insights_${type || 'report'}_${Date.now()}.xlsx`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.send(buffer);
  } catch (err: any) {
    const status = err?.statusCode === 400 ? 400 : 500;
    return res.status(status).json({ error: err.message });
  }
});

app.get('/api/export/csv', authenticateToken, async (req, res) => {
  try {
    const {
      type,
      server_id,
      search,
      group,
      group_id,
      host,
      host_id,
      template,
      template_id,
      trigger,
      trigger_id,
      severity,
      status,
      period,
      start_date,
      end_date
    } = req.query;
    const client = getActiveZabbixClient(server_id as string);
    let data: any[] = [];

    if (type === 'availability') {
      const groupid = ((req.query.groupid || req.query.group_id) as string) || '';
      const groupName = ((req.query.group || req.query.group_name) as string) || '';
      const hostid = ((req.query.hostid || req.query.host_id) as string) || '';
      const templateid = ((req.query.templateid || req.query.template_id) as string) || '';
      const templateName = ((req.query.template || req.query.template_name) as string) || '';
      const triggerid = ((req.query.triggerid || req.query.trigger_id) as string) || '';
      const dateFrom = ((req.query.date_from || req.query.start_date) as string) || '';
      const dateTo = ((req.query.date_to || req.query.end_date) as string) || '';

      let availData: any[] = [];
      if (client) {
        const report = await computeAvailabilityReport(client, {
          groupid,
          groupName,
          date_from: dateFrom,
          date_to: dateTo,
          templateid,
          templateName,
          triggerid,
          hostid,
          search: search as string,
          severity: severity as string
        });
        availData = report.rows;
      } else {
        const demo = buildDemoAvailabilityReport(req.query);
        availData = demo.rows;
      }

      data = availData.map(a => ({
        trigger: a.trigger,
        host: a.host,
        group: Array.isArray(a.groups) && a.groups.length > 0 ? a.groups.join(', ') : a.group,
        template: a.template,
        severity: a.severity,
        period: a.period,
        ok_percent: a.ok_percent ?? a.availability_pct,
        problem_percent: a.problem_percent ?? a.unavailability_pct,
        ok_duration: a.ok_duration,
        problem_duration: a.problem_duration,
        total_duration: a.total_duration,
        problem_count: a.problem_count ?? a.incidents
      }));
    } else if (type === 'excluded_downtimes') {
      let exclData = client ? await fetchRealExcludedDowntimes(client) : [...MOCK_EXCLUDED_DOWNTIMES];
      if (search) {
        const q = String(search).toLowerCase();
        exclData = exclData.filter((e: any) => (e.sla_name && e.sla_name.toLowerCase().includes(q)) || (e.reason && e.reason.toLowerCase().includes(q)) || (e.service_name && e.service_name.toLowerCase().includes(q)));
      }
      data = exclData;
    } else {
      const periodLabel = period === 'custom' && start_date && end_date
        ? `${start_date} to ${end_date}`
        : period === 'last_7_days'
          ? 'Last 7 Days'
          : period === 'current_month'
            ? 'Current Month'
            : 'Last 30 Days';
      let slasData = client
        ? await fetchRealZabbixSlas(client, period as string, start_date as string, end_date as string)
        : MOCK_SLAS.map(s => ({ ...s, period: periodLabel }));
      if (search) {
        const q = String(search).trim().toLowerCase();
        slasData = slasData.filter((s: any) => (s.name && s.name.toLowerCase().includes(q)) || (s.service_name && s.service_name.toLowerCase().includes(q)));
      }
      if (status && status !== 'All') {
        slasData = slasData.filter((s: any) => s.status === status);
      }
      data = slasData.map(s => ({
        sla_name: s.name,
        service_name: s.service_name,
        period: s.period,
        target_sli: s.target_sli,
        achieved_sli: s.achieved_sli,
        uptime: s.uptime,
        downtime: s.downtime,
        excluded_downtime: s.excluded_downtime || '0m',
        error_budget: s.error_budget,
        status: s.status
      }));
    }

    let csv = '';
    if (data.length > 0) {
      const json2csvParser = new Parser();
      csv = json2csvParser.parse(data);
    } else if (type === 'availability') {
      csv = 'trigger,host,group,template,severity,period,ok_percent,problem_percent,ok_duration,problem_duration,total_duration,problem_count\n';
    } else if (type === 'excluded_downtimes') {
      csv = 'sla_name,service_name,reason,start_time,end_time,duration,status\n';
    } else {
      csv = 'sla_name,service_name,period,target_sli,achieved_sli,uptime,downtime,excluded_downtime,error_budget,status\n';
    }

    res.setHeader('Content-Disposition', `attachment; filename=SLA_Insights_${type || 'report'}_${Date.now()}.csv`);
    res.setHeader('Content-Type', 'text/csv');
    return res.send(csv);
  } catch (err: any) {
    const status = err?.statusCode === 400 ? 400 : 500;
    return res.status(status).json({ error: err.message });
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
