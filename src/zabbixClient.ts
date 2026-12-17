/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Native Zabbix JSON-RPC API Client
 * Compatible with Zabbix 7.0 LTS, 7.x, 6.4, and 6.0 LTS
 */

import http from 'http';
import https from 'https';

export interface ZabbixConnConfig {
  id: string;
  name: string;
  frontend_url: string;
  api_url: string;
  api_token: string;
  timeout?: number;
  tls_verification?: number;
  default_timezone?: string;
}

export function formatDuration(seconds: number): string {
  if (isNaN(seconds) || seconds <= 0) return '0m';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatDurationDHMS(totalSeconds: number): string {
  if (isNaN(totalSeconds) || totalSeconds <= 0) return '0s';
  const s = Math.floor(totalSeconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0 || d > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0 || d > 0) parts.push(`${m}m`);
  parts.push(`${sec}s`);
  return parts.join(' ');
}

export function timeAgo(clock: number): string {
  if (!clock || clock <= 0) return 'Recent';
  const diff = Math.floor(Date.now() / 1000) - clock;
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export class ZabbixClient {
  public config: ZabbixConnConfig;

  constructor(config: ZabbixConnConfig) {
    let apiUrl = config.api_url ? config.api_url.trim() : '';
    if (apiUrl) {
      // Prepend http:// if user entered IP or domain without protocol scheme
      if (!apiUrl.startsWith('http://') && !apiUrl.startsWith('https://')) {
        apiUrl = 'http://' + apiUrl;
      }
      // Remove trailing index.php or zabbix.php if pasted from browser
      apiUrl = apiUrl.replace(/\/(index\.php|zabbix\.php)(\?.*)?$/, '');
      // Ensure it ends with /api_jsonrpc.php
      if (!apiUrl.endsWith('api_jsonrpc.php')) {
        apiUrl = apiUrl.replace(/\/+$/, '') + '/api_jsonrpc.php';
      }
    }

    let frontendUrl = config.frontend_url ? config.frontend_url.trim() : '';
    if (frontendUrl && !frontendUrl.startsWith('http://') && !frontendUrl.startsWith('https://')) {
      frontendUrl = 'http://' + frontendUrl;
    }

    this.config = {
      ...config,
      frontend_url: frontendUrl || apiUrl.replace(/\/api_jsonrpc\.php$/, ''),
      api_url: apiUrl,
      tls_verification: config.tls_verification !== undefined ? config.tls_verification : 0
    };
  }

  /**
   * Execute raw JSON-RPC call to Zabbix API
   */
  public async call(method: string, params: any = {}, id: number = 1): Promise<any> {
    if (this.config.tls_verification === 0 || this.config.tls_verification === undefined) {
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    }

    const payload: any = {
      jsonrpc: '2.0',
      method,
      params,
      id
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/plain, */*',
      'User-Agent': 'SLA-Insights-Zabbix-Client/1.0'
    };

    // If method is not apiinfo.version, attach auth token in payload and headers
    if (method !== 'apiinfo.version' && this.config.api_token) {
      payload.auth = this.config.api_token;
      headers['Authorization'] = `Bearer ${this.config.api_token}`;
    }

    const controller = new AbortController();
    const timeoutSec = this.config.timeout || 30;
    const timeoutId = setTimeout(() => controller.abort(), timeoutSec * 1000);

    try {
      const response = await fetch(this.config.api_url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Zabbix HTTP ${response.status} ${response.statusText}`);
      }

      const json = await response.json();

      if (json.error) {
        const errMsg = json.error.data ? `${json.error.message}: ${json.error.data}` : json.error.message;
        throw new Error(`Zabbix API Error [${json.error.code}]: ${errMsg}`);
      }

      return json.result;
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new Error(`Zabbix API request timed out after ${timeoutSec}s`);
      }
      const cause = err.cause;
      let causeMsg = '';
      if (cause) {
        causeMsg = cause.message || cause.code || String(cause);
      }
      const displayErr = causeMsg && causeMsg !== err.message ? `${err.message} (${causeMsg})` : err.message;
      throw new Error(`Zabbix API request to ${this.config.api_url} failed: ${displayErr}`);
    }
  }

  /**
   * Test connection and retrieve detected Zabbix version with intelligent URL fallback
   */
  public async testConnection(): Promise<{ version: string; success: boolean }> {
    let rawVersion: any;
    try {
      rawVersion = await this.call('apiinfo.version', {});
    } catch (firstErr: any) {
      // If root endpoint failed (e.g. 404 or connection error), attempt /zabbix/ subpath common on Linux packages
      if (!this.config.api_url.includes('/zabbix/')) {
        const altUrl = this.config.api_url.replace('/api_jsonrpc.php', '/zabbix/api_jsonrpc.php');
        const originalUrl = this.config.api_url;
        try {
          this.config.api_url = altUrl;
          rawVersion = await this.call('apiinfo.version', {});
          console.log(`Auto-detected Zabbix API at subpath: ${altUrl}`);
        } catch {
          this.config.api_url = originalUrl;
          throw firstErr;
        }
      } else {
        throw firstErr;
      }
    }

    const version = String(rawVersion);
    // Verify auth token with host.get or api user verification
    if (this.config.api_token) {
      try {
        await this.call('host.get', { limit: 1 });
      } catch (authErr: any) {
        throw new Error(`Connected to Zabbix API (v${version}), but token verification failed: ${authErr.message}`);
      }
    }
    return { version, success: true };
  }

  /**
   * Fetch all configured SLAs
   */
  public async getSlas(slaid?: string): Promise<any[]> {
    const params: any = {
      output: 'extend',
      selectServiceTags: 'extend',
      selectSchedule: 'extend',
      selectExcludedDowntimes: 'extend',
      preservekeys: false
    };
    if (slaid) {
      params.slaids = [slaid];
    }
    return await this.call('sla.get', params);
  }

  /**
   * Fetch official Service Level Indicator (SLI) calculations
   */
  public async getSli(slaid: string, periodFrom: number, periodTo: number): Promise<any> {
    return await this.call('sla.getsli', {
      slaid,
      period_from: periodFrom,
      period_to: periodTo
    });
  }

  /**
   * Fetch Business Services associated with SLAs or service hierarchy
   */
  public async getServices(serviceids?: string[]): Promise<any[]> {
    const params: any = {
      output: 'extend',
      selectParents: ['serviceid', 'name'],
      selectChildren: ['serviceid', 'name'],
      selectProblemTags: 'extend',
      selectTags: 'extend',
      selectStatusRules: 'extend'
    };
    if (serviceids && serviceids.length > 0) {
      params.serviceids = serviceids;
    }
    return await this.call('service.get', params);
  }

  /**
   * Fetch Triggers matching tags or service criteria
   */
  public async getTriggers(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['triggerid', 'description', 'expression', 'priority', 'status', 'value', 'lastchange', 'error', 'templateid', 'flags'],
      selectHosts: ['hostid', 'host', 'name'],
      selectItems: ['itemid', 'name', 'key_', 'templateid'],
      selectTags: 'extend',
      monitored: true,
      expandExpression: true,
      expandDescription: true,
      ...options
    };
    // Allow explicit removal of flags (e.g. monitored: undefined when fetching template triggers)
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) {
        delete params[key];
      }
    }
    return await this.call('trigger.get', params);
  }

  /**
   * Fetch Triggers belonging natively to specified Templates (without monitored: true!)
   */
  public async getTemplateTriggers(templateIds: string[], options: any = {}): Promise<any[]> {
    if (!templateIds || templateIds.length === 0) return [];
    const params: any = {
      output: ['triggerid', 'description', 'expression', 'priority', 'status', 'templateid', 'flags'],
      templateids: templateIds,
      selectHosts: ['hostid', 'host', 'name'],
      ...options
    };
    return await this.call('trigger.get', params);
  }

  /**
   * Fetch Trigger Prototypes (LLD) belonging to Templates or Hosts
   */
  public async getTriggerPrototypes(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['triggerid', 'description', 'priority', 'status', 'templateid'],
      selectHosts: ['hostid', 'host', 'name'],
      selectDiscoveryRule: ['itemid', 'name', 'templateid'],
      ...options
    };
    return await this.call('triggerprototype.get', params);
  }

  /**
   * Fetch Discovery Rules belonging to Templates or Hosts
   */
  public async getDiscoveryRules(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['itemid', 'hostid', 'name', 'templateid'],
      ...options
    };
    return await this.call('discoveryrule.get', params);
  }

  /**
   * Fetch Host Groups (compatible with Zabbix 6.0, 6.4, and 7.0)
   */
  public async getHostGroups(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['groupid', 'name'],
      with_hosts: true,
      ...options
    };
    try {
      return await this.call('hostgroup.get', params);
    } catch (err: any) {
      // Fallback for Zabbix 6.0 LTS where with_hosts may not exist and real_hosts is used
      if (err?.message && /with_hosts|unexpected parameter|Invalid parameter/i.test(err.message)) {
        const legacyParams: any = {
          output: ['groupid', 'name'],
          real_hosts: true,
          ...options
        };
        delete legacyParams.with_hosts;
        return await this.call('hostgroup.get', legacyParams);
      }
      throw err;
    }
  }

  /**
   * Fetch Hosts (compatible with Zabbix 6.0 selectGroups and Zabbix 6.2+/7.0 selectHostGroups)
   * Always normalizes host.groups so callers can reliably inspect all host groups a host belongs to.
   */
  public async getHosts(options: any = {}): Promise<any[]> {
    const isCount = !!options.countOutput;
    const params: any = isCount
      ? { monitored_hosts: true, ...options }
      : {
          output: ['hostid', 'host', 'name', 'status'],
          selectHostGroups: ['groupid', 'name'],
          selectParentTemplates: ['templateid', 'name'],
          monitored_hosts: true,
          ...options
        };

    // Allow callers to explicitly omit keys via undefined
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }

    let result: any;
    try {
      result = await this.call('host.get', params);
    } catch (err: any) {
      // Fallback for Zabbix 6.0 LTS where selectHostGroups is not supported (uses selectGroups)
      if (!isCount && err?.message && /selectHostGroups|unexpected parameter|Invalid parameter/i.test(err.message)) {
        const legacyParams: any = { ...params };
        if (legacyParams.selectHostGroups) {
          legacyParams.selectGroups = legacyParams.selectHostGroups;
          delete legacyParams.selectHostGroups;
        }
        result = await this.call('host.get', legacyParams);
      } else {
        throw err;
      }
    }

    if (Array.isArray(result)) {
      return result.map((h: any) => ({
        ...h,
        groups: Array.isArray(h.hostgroups) ? h.hostgroups : (Array.isArray(h.groups) ? h.groups : []),
        parentTemplates: Array.isArray(h.parentTemplates) ? h.parentTemplates : []
      }));
    }
    return result;
  }

  /**
   * Fetch Template Groups (templategroup.get on Zabbix 6.2+/7.0, falling back to hostgroup.get with templated_hosts: true on 6.0)
   */
  public async getTemplateGroups(options: any = {}): Promise<any[]> {
    try {
      return await this.call('templategroup.get', {
        output: ['groupid', 'name'],
        ...options
      });
    } catch {
      return await this.call('hostgroup.get', {
        output: ['groupid', 'name'],
        templated_hosts: true,
        ...options
      });
    }
  }

  /**
   * Fetch Templates
   */
  public async getTemplates(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['templateid', 'host', 'name'],
      ...options
    };
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }
    return await this.call('template.get', params);
  }

  /**
   * Fetch Recent Problems
   */
  public async getProblems(options: number | Record<string, any> = 20): Promise<any[]> {
    const opts = typeof options === 'number' ? { limit: options } : options;
    return await this.call('problem.get', {
      output: 'extend',
      selectTags: 'extend',
      recent: true,
      sortfield: ['eventid'],
      sortorder: 'DESC',
      limit: 20,
      ...opts
    });
  }

  /**
   * Fetch Historical Events for a period (used to reconstruct availability)
   */
  public async getEvents(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['eventid', 'objectid', 'clock', 'value'],
      source: 0,
      object: 0,
      sortfield: ['clock', 'eventid'],
      sortorder: 'ASC',
      ...options
    };
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }
    return await this.call('event.get', params);
  }

  /**
   * Fetch Zabbix Dashboards including pages and widget definitions
   */
  public async getDashboards(options: any = {}): Promise<any[]> {
    const params: any = {
      output: 'extend',
      selectPages: 'extend',
      ...options
    };
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }
    return await this.call('dashboard.get', params);
  }

  /**
   * Fetch Zabbix Items (used to hydrate dashboard item, gauge, graph, top hosts, and honeycomb widgets)
   */
  public async getItems(options: any = {}): Promise<any[]> {
    const isCount = !!options.countOutput;
    const params: any = isCount
      ? { monitored: true, ...options }
      : {
          output: ['itemid', 'hostid', 'name', 'key_', 'units', 'value_type', 'lastvalue', 'lastclock', 'prevvalue', 'status'],
          selectHosts: ['hostid', 'host', 'name'],
          monitored: true,
          ...options
        };
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }
    return await this.call('item.get', params);
  }

  /**
   * Fetch classic Zabbix Graphs with their associated items and hosts
   */
  public async getGraphs(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['graphid', 'name', 'graphtype', 'width', 'height', 'yaxismin', 'yaxismax'],
      selectItems: ['itemid', 'hostid', 'name', 'key_', 'units', 'value_type', 'lastvalue', 'lastclock'],
      selectGraphItems: ['gitemid', 'itemid', 'color', 'drawtype', 'sortorder'],
      selectHosts: ['hostid', 'host', 'name'],
      ...options
    };
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }
    return await this.call('graph.get', params);
  }

  /**
   * Fetch Item History values for time-series charts
   */
  public async getHistory(options: any = {}): Promise<any[]> {
    const params: any = {
      output: 'extend',
      history: 0,
      sortfield: 'clock',
      sortorder: 'ASC',
      limit: 500,
      ...options
    };
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }
    return await this.call('history.get', params);
  }

  /**
   * Fetch Item Trend values (hourly rollups for multi-day time ranges)
   */
  public async getTrends(options: any = {}): Promise<any[]> {
    const params: any = {
      output: ['itemid', 'clock', 'num', 'value_min', 'value_avg', 'value_max'],
      limit: 500,
      ...options
    };
    for (const key of Object.keys(params)) {
      if (params[key] === undefined) delete params[key];
    }
    return await this.call('trend.get', params);
  }
}

