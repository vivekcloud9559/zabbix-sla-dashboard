/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Pure JavaScript Persistent Database Engine
 * Zero native C++ binary dependencies -> 0% chance of Segmentation Fault (core dumped).
 */

import fs from 'fs';
import path from 'path';

export interface DBState {
  users: Array<{
    id: string;
    username: string;
    password_hash: string;
    full_name: string;
    email: string;
    role: string;
    status: string;
    must_change_password: number;
    last_login: string | null;
    created_at: string;
  }>;
  sessions: Array<{
    id: string;
    user_id: string;
    token: string;
    expires_at: string;
    created_at: string;
  }>;
  zabbix_connections: Array<{
    id: string;
    name: string;
    frontend_url: string;
    api_url: string;
    api_token: string;
    timeout: number;
    tls_verification: number;
    custom_ca?: string | null;
    default_timezone: string;
    is_enabled: number;
    is_connected: number;
    detected_version: string;
    last_tested_at?: string | null;
  }>;
  settings: Record<string, string>;
  audit_logs: Array<{
    id: string;
    user_id: string | null;
    username: string;
    action: string;
    details: string;
    ip_address: string;
    timestamp: string;
  }>;
  imported_dashboards: Array<{
    id: string;
    server_id: string;
    dashboardid: string;
    name: string;
    custom_name?: string | null;
    page_count: number;
    widget_count: number;
    imported_by: string;
    imported_at: string;
  }>;
}

export class JsonDatabase {
  private filePath: string;
  public data: DBState;

  constructor(storageDir: string) {
    if (!fs.existsSync(storageDir)) {
      try { fs.mkdirSync(storageDir, { recursive: true }); } catch (e) {}
    }
    this.filePath = path.join(storageDir, 'sla_database.json');
    this.data = this.load();
  }

  private load(): DBState {
    const defaultData: DBState = {
      users: [],
      sessions: [],
      zabbix_connections: [],
      settings: {},
      audit_logs: [],
      imported_dashboards: []
    };

    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          users: parsed.users || [],
          sessions: parsed.sessions || [],
          zabbix_connections: parsed.zabbix_connections || [],
          settings: parsed.settings || {},
          audit_logs: parsed.audit_logs || [],
          imported_dashboards: parsed.imported_dashboards || []
        };
      } catch (e) {
        console.error('Failed to parse existing database file, initializing fresh:', e);
      }
    }
    return defaultData;
  }

  public save(): void {
    try {
      const tempPath = this.filePath + '.tmp';
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tempPath, this.filePath);
    } catch (e) {
      console.error('Failed to save database file:', e);
    }
  }

  public exec(sql: string): void {
    // Schema creation is handled automatically by data structure
  }

  public prepare(sql: string) {
    const norm = sql.trim().replace(/\s+/g, ' ');
    const db = this;

    return {
      get(...params: any[]): any {
        // Users queries
        if (norm.startsWith('SELECT COUNT(*) as count FROM users WHERE role = ? AND status = ?')) {
          const [role, status] = params;
          const count = db.data.users.filter(u => u.role === role && u.status === status).length;
          return { count };
        }
        if (norm.startsWith('SELECT COUNT(*) as count FROM users WHERE role = ?')) {
          const [role] = params;
          const count = db.data.users.filter(u => u.role === role).length;
          return { count };
        }
        if (norm.startsWith('SELECT * FROM users WHERE username = ?')) {
          const [username] = params;
          return db.data.users.find(u => u.username === username) || null;
        }
        if (norm.startsWith('SELECT id FROM users WHERE username = ?')) {
          const [username] = params;
          const u = db.data.users.find(user => user.username === username);
          return u ? { id: u.id } : null;
        }
        if (norm.startsWith('SELECT id, username, full_name, email, role, status, must_change_password FROM users WHERE id = ?')) {
          const [id] = params;
          const u = db.data.users.find(user => user.id === id);
          if (!u) return null;
          return {
            id: u.id,
            username: u.username,
            full_name: u.full_name,
            email: u.email,
            role: u.role,
            status: u.status,
            must_change_password: u.must_change_password
          };
        }
        if (norm.startsWith('SELECT * FROM users WHERE id = ?')) {
          const [id] = params;
          return db.data.users.find(u => u.id === id) || null;
        }

        // Sessions
        if (norm.startsWith('SELECT * FROM sessions WHERE token = ? AND expires_at > ?')) {
          const [token, now] = params;
          return db.data.sessions.find(s => s.token === token && s.expires_at > now) || null;
        }

        // Zabbix Connections
        if (norm.startsWith('SELECT COUNT(*) as count FROM zabbix_connections')) {
          return { count: db.data.zabbix_connections.length };
        }
        if (norm.startsWith('SELECT * FROM zabbix_connections WHERE id = ?')) {
          const [id] = params;
          return db.data.zabbix_connections.find(c => c.id === id) || null;
        }

        // Settings
        if (norm.startsWith('SELECT key FROM settings WHERE key = ?')) {
          const [key] = params;
          return db.data.settings[key] !== undefined ? { key } : null;
        }

        console.warn('Unhandled SQL get:', norm, params);
        return null;
      },

      all(...params: any[]): any[] {
        if (norm.startsWith('SELECT id, username, full_name, email, role, status, must_change_password, last_login, created_at FROM users')) {
          return db.data.users.map(u => ({
            id: u.id,
            username: u.username,
            full_name: u.full_name,
            email: u.email,
            role: u.role,
            status: u.status,
            must_change_password: u.must_change_password,
            last_login: u.last_login,
            created_at: u.created_at
          }));
        }

        if (norm.includes('FROM zabbix_connections')) {
          let conns = [...db.data.zabbix_connections];
          if (norm.includes('WHERE is_enabled = 1') || norm.includes('is_enabled = 1')) {
            conns = conns.filter(c => c.is_enabled === 1);
          }
          if (norm.includes('ORDER BY is_connected DESC')) {
            conns.sort((a, b) => (b.is_connected || 0) - (a.is_connected || 0));
          }
          return conns;
        }

        if (norm.startsWith('SELECT key, value FROM settings')) {
          return Object.entries(db.data.settings).map(([key, value]) => ({ key, value }));
        }

        if (norm.startsWith('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100')) {
          return [...db.data.audit_logs].reverse().slice(0, 100);
        }

        console.warn('Unhandled SQL all:', norm, params);
        return [];
      },

      run(...params: any[]): { changes: number } {
        // Users INSERT
        if (norm.includes('INSERT INTO users')) {
          const [id, username, password_hash, full_name, email, role, status, must_change_password, created_at] = params;
          db.data.users.push({
            id,
            username,
            password_hash,
            full_name,
            email,
            role,
            status: status || 'active',
            must_change_password: must_change_password ? 1 : 0,
            last_login: null,
            created_at
          });
          db.save();
          return { changes: 1 };
        }

        // Users UPDATE last_login
        if (norm.startsWith('UPDATE users SET last_login = ? WHERE id = ?')) {
          const [last_login, id] = params;
          const u = db.data.users.find(user => user.id === id);
          if (u) {
            u.last_login = last_login;
            db.save();
            return { changes: 1 };
          }
          return { changes: 0 };
        }

        // Users UPDATE password
        if (norm.startsWith('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')) {
          const [hash, id] = params;
          const u = db.data.users.find(user => user.id === id);
          if (u) {
            u.password_hash = hash;
            u.must_change_password = 0;
            db.save();
            return { changes: 1 };
          }
          return { changes: 0 };
        }

        // Users UPDATE password with must_change_password = 1
        if (norm.startsWith('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')) {
          const [hash, id] = params;
          const u = db.data.users.find(user => user.id === id);
          if (u) {
            u.password_hash = hash;
            u.must_change_password = 1;
            db.save();
            return { changes: 1 };
          }
          return { changes: 0 };
        }

        // Users UPDATE details
        if (norm.startsWith('UPDATE users SET full_name = ?, email = ?, role = ?, status = ? WHERE id = ?')) {
          const [full_name, email, role, status, id] = params;
          const u = db.data.users.find(user => user.id === id);
          if (u) {
            u.full_name = full_name;
            u.email = email;
            u.role = role;
            u.status = status;
            db.save();
            return { changes: 1 };
          }
          return { changes: 0 };
        }

        // Users DELETE
        if (norm.startsWith('DELETE FROM users WHERE id = ?')) {
          const [id] = params;
          const initialLen = db.data.users.length;
          db.data.users = db.data.users.filter(u => u.id !== id);
          db.save();
          return { changes: initialLen - db.data.users.length };
        }

        // Sessions INSERT
        if (norm.includes('INSERT INTO sessions')) {
          const [id, user_id, token, expires_at, created_at] = params;
          db.data.sessions.push({ id, user_id, token, expires_at, created_at });
          db.save();
          return { changes: 1 };
        }

        // Sessions DELETE
        if (norm.startsWith('DELETE FROM sessions WHERE token = ?')) {
          const [token] = params;
          db.data.sessions = db.data.sessions.filter(s => s.token !== token);
          db.save();
          return { changes: 1 };
        }

        // Zabbix Connections INSERT
        if (norm.includes('INSERT INTO zabbix_connections')) {
          const [id, name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at] = params;
          db.data.zabbix_connections.push({
            id,
            name,
            frontend_url,
            api_url,
            api_token,
            timeout,
            tls_verification,
            default_timezone,
            is_enabled: is_enabled !== undefined ? is_enabled : 1,
            is_connected: is_connected !== undefined ? is_connected : 1,
            detected_version: detected_version || '7.0.2 LTS',
            last_tested_at: last_tested_at || new Date().toISOString()
          });
          db.save();
          return { changes: 1 };
        }

        // Zabbix Connections UPDATE
        if (norm.startsWith('UPDATE zabbix_connections')) {
          // 1. Startup cleanup query
          if (norm.includes('api_url LIKE') || norm.includes('mock_secret')) {
            for (const c of db.data.zabbix_connections) {
              if (c.api_url?.includes('zabbix.enterprise.local') || c.api_token?.includes('mock_secret')) {
                c.is_connected = 0;
                c.detected_version = 'Not Configured';
                c.name = 'Demo Zabbix (Unconfigured)';
              }
            }
            db.save();
            return { changes: 1 };
          }

          // 2. Query with WHERE id = ?
          if (norm.includes('WHERE id = ?')) {
            const id = params[params.length - 1];
            const c = db.data.zabbix_connections.find(conn => conn.id === id);
            if (c) {
              if (norm.includes('name = ?')) {
                // Full connection update
                const [name, frontend_url, api_url, api_token, timeout, tls_verification, default_timezone, is_enabled, is_connected, detected_version, last_tested_at] = params;
                c.name = name;
                c.frontend_url = frontend_url;
                c.api_url = api_url;
                if (api_token) c.api_token = api_token;
                c.timeout = timeout !== undefined ? timeout : c.timeout;
                c.tls_verification = tls_verification !== undefined ? tls_verification : c.tls_verification;
                c.default_timezone = default_timezone || c.default_timezone;
                c.is_enabled = is_enabled !== undefined ? is_enabled : c.is_enabled;
                c.is_connected = is_connected !== undefined ? is_connected : c.is_connected;
                c.detected_version = detected_version || c.detected_version;
                c.last_tested_at = last_tested_at || new Date().toISOString();
              } else if (norm.includes('is_connected = 0')) {
                // Connection failed test update
                const [last_tested_at] = params;
                c.is_connected = 0;
                c.last_tested_at = last_tested_at || new Date().toISOString();
              } else if (norm.includes('is_connected = 1')) {
                if (norm.includes('api_url = ?')) {
                  const [api_url, detected_version, last_tested_at] = params;
                  c.api_url = api_url;
                  c.is_connected = 1;
                  c.detected_version = detected_version;
                  c.last_tested_at = last_tested_at || new Date().toISOString();
                } else {
                  const [detected_version, last_tested_at] = params;
                  c.is_connected = 1;
                  c.detected_version = detected_version;
                  c.last_tested_at = last_tested_at || new Date().toISOString();
                }
              } else if (norm.includes('is_connected = ?')) {
                const [is_connected, detected_version, last_tested_at] = params;
                c.is_connected = is_connected;
                if (detected_version) c.detected_version = detected_version;
                c.last_tested_at = last_tested_at || new Date().toISOString();
              }
              db.save();
              return { changes: 1 };
            }
            return { changes: 0 };
          }
        }

        // Zabbix Connections DELETE
        if (norm.startsWith('DELETE FROM zabbix_connections')) {
          if (norm.includes('WHERE id = ?')) {
            const [id] = params;
            db.data.zabbix_connections = db.data.zabbix_connections.filter(c => c.id !== id);
          } else {
            db.data.zabbix_connections = [];
          }
          db.save();
          return { changes: 1 };
        }

        // Settings INSERT
        if (norm.startsWith('INSERT INTO settings (key, value) VALUES (?, ?)')) {
          const [key, value] = params;
          db.data.settings[key] = String(value);
          db.save();
          return { changes: 1 };
        }

        // Settings INSERT OR REPLACE
        if (norm.includes('settings') && norm.includes('VALUES (?, ?)')) {
          const [key, value] = params;
          db.data.settings[key] = String(value);
          db.save();
          return { changes: 1 };
        }

        // Audit Logs INSERT
        if (norm.includes('INSERT INTO audit_logs')) {
          const [id, user_id, username, action, details, ip_address, timestamp] = params;
          db.data.audit_logs.push({
            id,
            user_id,
            username,
            action,
            details,
            ip_address,
            timestamp
          });
          db.save();
          return { changes: 1 };
        }

        console.warn('Unhandled SQL run:', norm, params);
        return { changes: 0 };
      }
    };
  }
}
