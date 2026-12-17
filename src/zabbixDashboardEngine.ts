/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Zabbix Dashboard Importer & Live Widget Hydration Engine
 * Compatible with Zabbix 6.0 LTS, 6.4, and 7.0 LTS (24-col & 72-col grids)
 */

import { ZabbixClient, formatDuration, timeAgo } from './zabbixClient.ts';

const PRIORITY_NAMES = ['Not classified', 'Information', 'Warning', 'Average', 'High', 'Disaster'];
const DEFAULT_SERIES_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#a855f7', '#ef4444', '#84cc16'];

const TIME_RANGE_SECONDS: Record<string, number> = {
  '1h': 3600,
  '6h': 6 * 3600,
  '24h': 24 * 3600,
  '7d': 7 * 86400,
  '30d': 30 * 86400
};

export function resolveTimeRangeSeconds(timeRange?: string): { key: string; seconds: number; timeFrom: number; timeTill: number } {
  const key = timeRange && TIME_RANGE_SECONDS[timeRange] ? timeRange : '6h';
  const seconds = TIME_RANGE_SECONDS[key];
  const timeTill = Math.floor(Date.now() / 1000);
  const timeFrom = timeTill - seconds;
  return { key, seconds, timeFrom, timeTill };
}

/**
 * Safely validate an external URL to allow only http: or https: protocols
 */
function sanitizeHttpUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Normalize Zabbix widget fields array into convenient lookup helpers
 */
function parseWidgetFields(fields: any[] = []) {
  const byName = new Map<string, string[]>();
  const rawList = Array.isArray(fields) ? fields : [];

  for (const f of rawList) {
    if (!f || !f.name) continue;
    const key = String(f.name);
    const val = f.value !== undefined && f.value !== null ? String(f.value) : '';
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key)!.push(val);
  }

  const getOne = (name: string): string | undefined => {
    const arr = byName.get(name);
    return arr && arr.length > 0 ? arr[0] : undefined;
  };

  const getAll = (name: string): string[] => {
    const direct = byName.get(name) || [];
    // Also support indexed names like groupids.0, groupids.1 (Zabbix 7.0 style)
    const indexed: Array<{ idx: number; val: string }> = [];
    const prefix = `${name}.`;
    for (const [k, vals] of byName.entries()) {
      if (k.startsWith(prefix)) {
        const suffix = k.slice(prefix.length);
        if (/^\d+$/.test(suffix)) {
          for (const v of vals) {
            indexed.push({ idx: parseInt(suffix, 10), val: v });
          }
        }
      }
    }
    indexed.sort((a, b) => a.idx - b.idx);
    const merged = [...direct, ...indexed.map(i => i.val)].filter(v => v !== '');
    return Array.from(new Set(merged));
  };

  return { byName, getOne, getAll, rawList };
}

/**
 * Format numeric values with Zabbix units (B, bps, %, ms, s, etc.)
 */
export function formatZabbixValue(rawVal: string | number | undefined, units?: string): string {
  if (rawVal === undefined || rawVal === null || rawVal === '') return 'N/A';
  const num = Number(rawVal);
  if (Number.isNaN(num)) return String(rawVal);

  const u = (units || '').trim();
  if (u === 'B' || u === 'Bps' || u === 'bps') {
    const abs = Math.abs(num);
    const base = u === 'bps' ? 1000 : 1024;
    const suffixes = ['', 'K', 'M', 'G', 'T', 'P'];
    let idx = 0;
    let scaled = abs;
    while (scaled >= base && idx < suffixes.length - 1) {
      scaled /= base;
      idx++;
    }
    const signed = num < 0 ? -scaled : scaled;
    return `${signed.toFixed(idx === 0 ? 0 : 2)} ${suffixes[idx]}${u}`;
  }
  if (u === 's' || u === 'uptime') {
    if (num >= 60) return formatDuration(num);
    return `${num.toFixed(2)} s`;
  }
  if (u === '%') {
    return `${num.toFixed(2)}%`;
  }
  const formatted = Number.isInteger(num) ? num.toLocaleString() : num.toFixed(2);
  return u ? `${formatted} ${u}` : formatted;
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function normalizeHexColor(c?: string, fallbackIndex = 0): string {
  if (!c) return DEFAULT_SERIES_COLORS[fallbackIndex % DEFAULT_SERIES_COLORS.length];
  const cleaned = c.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `#${cleaned}`;
  return DEFAULT_SERIES_COLORS[fallbackIndex % DEFAULT_SERIES_COLORS.length];
}

/**
 * Fetch time-series points for a single Zabbix numeric item using history.get (or trend.get for longer ranges)
 */
async function fetchItemTimeSeries(
  client: ZabbixClient,
  item: any,
  timeFrom: number,
  timeTill: number,
  rangeSeconds: number
): Promise<Array<{ clock: number; value: number }>> {
  const valueType = parseInt(String(item.value_type ?? '0'), 10);
  // Only numeric float (0) or numeric unsigned (3) can be charted
  if (valueType !== 0 && valueType !== 3) return [];

  let points: Array<{ clock: number; value: number }> = [];

  // Use trends first for multi-day ranges (>= 7d) to keep payloads fast & representative
  if (rangeSeconds >= 7 * 86400) {
    try {
      const trends = await client.getTrends({
        itemids: [String(item.itemid)],
        time_from: timeFrom,
        time_till: timeTill,
        limit: 300
      });
      if (Array.isArray(trends) && trends.length > 0) {
        points = trends.map((t: any) => ({
          clock: parseInt(String(t.clock), 10),
          value: Number(t.value_avg ?? t.value_max ?? 0)
        }));
      }
    } catch {
      // Fallback to history.get below
    }
  }

  if (points.length === 0) {
    try {
      const history = await client.getHistory({
        history: valueType,
        itemids: [String(item.itemid)],
        time_from: timeFrom,
        time_till: timeTill,
        sortfield: 'clock',
        sortorder: 'ASC',
        limit: 240
      });
      if (Array.isArray(history) && history.length > 0) {
        points = history.map((h: any) => ({
          clock: parseInt(String(h.clock), 10),
          value: Number(h.value)
        }));
      }
    } catch {
      // Fall back to lastvalue if history table unavailable
    }
  }

  // Downsample to max 60 points for smooth browser rendering
  if (points.length > 60) {
    const step = points.length / 60;
    const sampled: Array<{ clock: number; value: number }> = [];
    for (let i = 0; i < 60; i++) {
      sampled.push(points[Math.min(points.length - 1, Math.floor(i * step))]);
    }
    return sampled;
  }

  return points.filter(p => !Number.isNaN(p.clock) && !Number.isNaN(p.value));
}

function buildUnifiedChartData(
  seriesList: Array<{
    key: string;
    label: string;
    color: string;
    units: string;
    hostName: string;
    lastValue: number | null;
    points: Array<{ clock: number; value: number }>;
  }>,
  rangeSeconds: number
) {
  // Bucket timestamps so multi-series align cleanly on X axis
  const bucketSeconds = rangeSeconds <= 3600 ? 60 : rangeSeconds <= 6 * 3600 ? 300 : rangeSeconds <= 24 * 3600 ? 900 : 3600;
  const bucketMap = new Map<number, Record<string, any>>();

  for (const s of seriesList) {
    for (const pt of s.points) {
      const bucket = Math.floor(pt.clock / bucketSeconds) * bucketSeconds;
      if (!bucketMap.has(bucket)) {
        const d = new Date(bucket * 1000);
        const label = rangeSeconds <= 24 * 3600
          ? d.toISOString().slice(11, 16)
          : `${d.toISOString().slice(5, 10)} ${d.toISOString().slice(11, 16)}`;
        bucketMap.set(bucket, { clock: bucket, time: label });
      }
      bucketMap.get(bucket)![s.key] = Number(pt.value.toFixed(4));
    }
  }

  const chartPoints = Array.from(bucketMap.values()).sort((a, b) => a.clock - b.clock);
  return {
    points: chartPoints,
    series: seriesList.map(s => ({
      key: s.key,
      label: s.label,
      color: s.color,
      units: s.units,
      hostName: s.hostName,
      lastValue: s.lastValue,
      lastFormatted: s.lastValue !== null ? formatZabbixValue(s.lastValue, s.units) : 'N/A'
    }))
  };
}

/**
 * Default friendly title for Zabbix widget types when widget.name is blank
 */
function defaultWidgetTitle(type: string): string {
  const map: Record<string, string> = {
    problems: 'Problems',
    problemsbysv: 'Problems by Severity',
    problemhosts: 'Problem Hosts',
    hostavail: 'Host Availability',
    systeminfo: 'System Information',
    svggraph: 'Graph',
    graph: 'Graph (Classic)',
    graphprototype: 'Graph Prototype',
    piechart: 'Pie Chart',
    item: 'Item Value',
    itemvalue: 'Item Value',
    gauge: 'Gauge',
    tophosts: 'Top Hosts',
    toptriggers: 'Top Triggers',
    itemhistory: 'Item History',
    plaintext: 'Plain Text',
    honeycomb: 'Honeycomb',
    slareport: 'SLA Report',
    clock: 'Clock',
    url: 'URL',
    map: 'Map',
    geomap: 'Geomap',
    actionlog: 'Action Log'
  };
  return map[type] || type.toUpperCase();
}

/**
 * Hydrate a single Zabbix dashboard widget with live data from Zabbix JSON-RPC API
 */
async function hydrateSingleWidget(
  client: ZabbixClient,
  rawWidget: any,
  timeCtx: { key: string; seconds: number; timeFrom: number; timeTill: number }
) {
  const type = String(rawWidget.type || 'unknown').toLowerCase();
  const base = {
    widgetid: String(rawWidget.widgetid || ''),
    type,
    name: rawWidget.name && String(rawWidget.name).trim() ? String(rawWidget.name).trim() : defaultWidgetTitle(type),
    x: parseInt(String(rawWidget.x ?? 0), 10) || 0,
    y: parseInt(String(rawWidget.y ?? 0), 10) || 0,
    width: Math.max(1, parseInt(String(rawWidget.width ?? 12), 10) || 12),
    height: Math.max(1, parseInt(String(rawWidget.height ?? 4), 10) || 4),
    view_mode: parseInt(String(rawWidget.view_mode ?? 0), 10) || 0
  };

  const fields = parseWidgetFields(rawWidget.fields);

  try {
    // 1. CLOCK
    if (type === 'clock') {
      return {
        ...base,
        status: 'ok' as const,
        data: {
          time_type: fields.getOne('time_type') || '0',
          tzone: fields.getOne('tzone') || client.config.default_timezone || 'UTC',
          clock_type: fields.getOne('clock_type') || '1'
        }
      };
    }

    // 2. SYSTEM INFORMATION
    if (type === 'systeminfo') {
      const [versionRes, hostCount, triggerCount, itemCount, problems] = await Promise.all([
        client.call('apiinfo.version', {}).catch(() => '7.0'),
        client.getHosts({ countOutput: true }).catch(() => 0),
        client.getTriggers({ countOutput: true }).catch(() => 0),
        client.getItems({ countOutput: true }).catch(() => 0),
        client.getProblems({ limit: 500 }).catch(() => [])
      ]);

      return {
        ...base,
        status: 'ok' as const,
        data: {
          zabbix_version: String(versionRes),
          monitored_hosts: Number(hostCount) || 0,
          enabled_triggers: Number(triggerCount) || 0,
          monitored_items: Number(itemCount) || 0,
          active_problems: Array.isArray(problems) ? problems.length : 0,
          server_name: client.config.name
        }
      };
    }

    // 3. PROBLEMS BY SEVERITY
    if (type === 'problemsbysv') {
      const groupids = fields.getAll('groupids');
      const hostids = fields.getAll('hostids');
      const problemOpts: any = { limit: 1000 };
      if (groupids.length > 0) problemOpts.groupids = groupids;
      if (hostids.length > 0) problemOpts.hostids = hostids;

      const problems = await client.getProblems(problemOpts);
      const counts = [0, 0, 0, 0, 0, 0];
      for (const p of Array.isArray(problems) ? problems : []) {
        const sev = parseInt(String(p.severity ?? '0'), 10);
        if (sev >= 0 && sev <= 5) counts[sev] += 1;
      }

      return {
        ...base,
        status: 'ok' as const,
        data: {
          total: counts.reduce((a, b) => a + b, 0),
          severities: [5, 4, 3, 2, 1, 0].map(sev => ({
            level: sev,
            label: PRIORITY_NAMES[sev],
            count: counts[sev]
          }))
        }
      };
    }

    // 4. PROBLEMS TABLE
    if (type === 'problems') {
      const groupids = fields.getAll('groupids');
      const hostids = fields.getAll('hostids');
      const severities = fields.getAll('severities');
      const showLines = Math.min(50, Math.max(5, parseInt(fields.getOne('show_lines') || '20', 10) || 20));
      const problemFilter = fields.getOne('problem') || '';

      const problemOpts: any = { limit: showLines };
      if (groupids.length > 0) problemOpts.groupids = groupids;
      if (hostids.length > 0) problemOpts.hostids = hostids;
      if (severities.length > 0) problemOpts.severities = severities.map(s => parseInt(s, 10)).filter(n => !Number.isNaN(n));

      let problems = await client.getProblems(problemOpts);
      if (!Array.isArray(problems)) problems = [];

      if (problemFilter) {
        const q = problemFilter.toLowerCase();
        problems = problems.filter((p: any) => String(p.name || '').toLowerCase().includes(q));
      }

      // Resolve host names via trigger.get for objectids
      const triggerIds = Array.from(new Set(problems.map((p: any) => String(p.objectid)).filter(Boolean)));
      const hostByTrigger = new Map<string, string>();
      if (triggerIds.length > 0) {
        const trs = await client.getTriggers({
          triggerids: triggerIds,
          output: ['triggerid'],
          selectHosts: ['hostid', 'name', 'host'],
          selectItems: undefined,
          selectTags: undefined,
          expandExpression: undefined,
          expandDescription: undefined
        }).catch(() => []);
        for (const tr of Array.isArray(trs) ? trs : []) {
          const h = tr.hosts?.[0];
          if (h) hostByTrigger.set(String(tr.triggerid), h.name || h.host);
        }
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const rows = problems.slice(0, showLines).map((p: any) => {
        const clock = parseInt(String(p.clock || '0'), 10);
        const sev = parseInt(String(p.severity || '0'), 10);
        return {
          eventid: String(p.eventid),
          host: hostByTrigger.get(String(p.objectid)) || 'Monitored Host',
          name: p.name || 'Active Problem',
          severity: PRIORITY_NAMES[sev] || 'Not classified',
          severity_level: sev,
          age: clock > 0 ? formatDuration(Math.max(0, nowSec - clock)) : 'N/A',
          time_ago: timeAgo(clock),
          acknowledged: String(p.acknowledged) === '1'
        };
      });

      return {
        ...base,
        status: 'ok' as const,
        data: { rows, total: rows.length }
      };
    }

    // 5. HOST AVAILABILITY
    if (type === 'hostavail') {
      const groupids = fields.getAll('groupids');
      const hostOpts: any = {
        output: ['hostid', 'name', 'status', 'active_available'],
        selectInterfaces: ['type', 'available'],
        selectHostGroups: undefined,
        selectParentTemplates: undefined
      };
      if (groupids.length > 0) hostOpts.groupids = groupids;

      const hosts = await client.getHosts(hostOpts);
      const ifaceNames: Record<string, string> = { '1': 'Zabbix agent', '2': 'SNMP', '3': 'IPMI', '4': 'JMX' };
      const stats: Record<string, { label: string; available: number; unavailable: number; unknown: number; total: number }> = {
        '1': { label: 'Zabbix agent', available: 0, unavailable: 0, unknown: 0, total: 0 },
        '2': { label: 'SNMP', available: 0, unavailable: 0, unknown: 0, total: 0 },
        '3': { label: 'IPMI', available: 0, unavailable: 0, unknown: 0, total: 0 },
        '4': { label: 'JMX', available: 0, unavailable: 0, unknown: 0, total: 0 }
      };

      for (const h of Array.isArray(hosts) ? hosts : []) {
        const interfaces = Array.isArray(h.interfaces) ? h.interfaces : [];
        const seenTypes = new Map<string, number>();
        for (const iface of interfaces) {
          const t = String(iface.type || '1');
          if (!ifaceNames[t]) continue;
          const avail = parseInt(String(iface.available ?? '0'), 10);
          // 1 = available, 2 = unavailable, 0 = unknown; prefer showing 2 if any interface down, else 1
          const prev = seenTypes.get(t);
          if (prev === undefined || avail === 2 || (avail === 1 && prev === 0)) {
            seenTypes.set(t, avail);
          }
        }
        for (const [t, avail] of seenTypes.entries()) {
          stats[t].total += 1;
          if (avail === 1) stats[t].available += 1;
          else if (avail === 2) stats[t].unavailable += 1;
          else stats[t].unknown += 1;
        }
      }

      const activeTypes = Object.values(stats).filter(s => s.total > 0);
      const rows = activeTypes.length > 0 ? activeTypes : [stats['1']];

      return {
        ...base,
        status: 'ok' as const,
        data: {
          rows,
          total_hosts: Array.isArray(hosts) ? hosts.length : 0
        }
      };
    }

    // 6. PROBLEM HOSTS
    if (type === 'problemhosts') {
      const groupids = fields.getAll('groupids');
      const [groups, hosts, problems] = await Promise.all([
        client.getHostGroups(groupids.length > 0 ? { groupids } : {}),
        client.getHosts(groupids.length > 0 ? { groupids } : {}),
        client.getProblems({ ...(groupids.length > 0 ? { groupids } : {}), limit: 500 })
      ]);

      const triggerIds = Array.from(new Set((Array.isArray(problems) ? problems : []).map((p: any) => String(p.objectid)).filter(Boolean)));
      const problemHostIds = new Set<string>();
      if (triggerIds.length > 0) {
        const trs = await client.getTriggers({
          triggerids: triggerIds,
          output: ['triggerid'],
          selectHosts: ['hostid'],
          selectItems: undefined,
          selectTags: undefined,
          expandExpression: undefined,
          expandDescription: undefined
        }).catch(() => []);
        for (const tr of Array.isArray(trs) ? trs : []) {
          for (const h of tr.hosts || []) problemHostIds.add(String(h.hostid));
        }
      }

      const groupRows = (Array.isArray(groups) ? groups : []).slice(0, 15).map((g: any) => {
        const gid = String(g.groupid);
        const hostsInGroup = (Array.isArray(hosts) ? hosts : []).filter((h: any) =>
          (h.groups || []).some((hg: any) => String(hg.groupid) === gid)
        );
        const withProblems = hostsInGroup.filter((h: any) => problemHostIds.has(String(h.hostid))).length;
        return {
          groupid: gid,
          group: g.name,
          total_hosts: hostsInGroup.length,
          problem_hosts: withProblems,
          ok_hosts: Math.max(0, hostsInGroup.length - withProblems)
        };
      });

      return {
        ...base,
        status: 'ok' as const,
        data: { rows: groupRows }
      };
    }

    // 7. SINGLE ITEM VALUE & GAUGE
    if (type === 'item' || type === 'itemvalue' || type === 'gauge') {
      const itemid = fields.getOne('itemid') || fields.getAll('itemid')[0];
      if (!itemid) {
        return { ...base, status: 'empty' as const, data: { message: 'No item configured on this widget.' } };
      }

      const items = await client.getItems({ itemids: [itemid] });
      const item = Array.isArray(items) && items.length > 0 ? items[0] : null;
      if (!item) {
        return { ...base, status: 'empty' as const, data: { message: `Item #${itemid} not found or not accessible.` } };
      }

      const hostName = item.hosts?.[0]?.name || item.hosts?.[0]?.host || 'Monitored Host';
      const sparkline = await fetchItemTimeSeries(client, item, timeCtx.timeFrom, timeCtx.timeTill, timeCtx.seconds);
      const minVal = parseFloat(fields.getOne('min') || '0');
      const maxVal = parseFloat(fields.getOne('max') || '100');

      return {
        ...base,
        status: 'ok' as const,
        data: {
          itemid: String(item.itemid),
          item_name: item.name,
          host_name: hostName,
          raw_value: item.lastvalue,
          numeric_value: Number.isNaN(Number(item.lastvalue)) ? null : Number(item.lastvalue),
          formatted_value: formatZabbixValue(item.lastvalue, item.units),
          units: item.units || '',
          last_check: timeAgo(parseInt(String(item.lastclock || '0'), 10)),
          min: Number.isNaN(minVal) ? 0 : minVal,
          max: Number.isNaN(maxVal) ? 100 : maxVal,
          sparkline: sparkline.slice(-24).map(p => ({
            time: new Date(p.clock * 1000).toISOString().slice(11, 16),
            value: p.value
          }))
        }
      };
    }

    // 8. CLASSIC ZABBIX GRAPH
    if (type === 'graph' || type === 'graphprototype') {
      const graphid = fields.getOne('graphid');
      if (!graphid) {
        return { ...base, status: 'empty' as const, data: { message: 'No graph configured on this widget.' } };
      }

      const graphs = await client.getGraphs({ graphids: [graphid] });
      const graph = Array.isArray(graphs) && graphs.length > 0 ? graphs[0] : null;
      if (!graph) {
        return { ...base, status: 'empty' as const, data: { message: `Graph #${graphid} not found.` } };
      }

      const colorByItem = new Map<string, string>();
      for (const gi of graph.gitems || []) {
        colorByItem.set(String(gi.itemid), normalizeHexColor(gi.color));
      }

      const graphItems = (Array.isArray(graph.items) ? graph.items : []).slice(0, 8);
      const hostName = graph.hosts?.[0]?.name || graph.hosts?.[0]?.host || '';

      const seriesList = await Promise.all(
        graphItems.map(async (it: any, idx: number) => {
          const pts = await fetchItemTimeSeries(client, it, timeCtx.timeFrom, timeCtx.timeTill, timeCtx.seconds);
          const lastNum = it.lastvalue !== undefined && !Number.isNaN(Number(it.lastvalue)) ? Number(it.lastvalue) : null;
          return {
            key: `s${idx}`,
            label: hostName ? `${hostName}: ${it.name}` : it.name,
            color: colorByItem.get(String(it.itemid)) || DEFAULT_SERIES_COLORS[idx % DEFAULT_SERIES_COLORS.length],
            units: it.units || '',
            hostName,
            lastValue: lastNum,
            points: pts
          };
        })
      );

      const chart = buildUnifiedChartData(seriesList, timeCtx.seconds);
      const isPie = String(graph.graphtype) === '2' || String(graph.graphtype) === '3';

      return {
        ...base,
        name: rawWidget.name?.trim() || graph.name || base.name,
        status: 'ok' as const,
        data: {
          chart_mode: isPie ? 'pie' : 'area',
          graph_name: graph.name,
          ...chart
        }
      };
    }

    // 9. MODERN ZABBIX SVG GRAPH & PIE CHART
    if (type === 'svggraph' || type === 'piechart') {
      // Extract datasets ds.0.*, ds.1.*, ...
      const dsIndices = new Set<number>();
      for (const key of fields.byName.keys()) {
        const m = key.match(/^ds\.(\d+)\./);
        if (m) dsIndices.add(parseInt(m[1], 10));
      }
      const sortedDs = Array.from(dsIndices).sort((a, b) => a - b);

      const resolvedItems: Array<{ item: any; color: string; drawType: string }> = [];
      const seenItemIds = new Set<string>();

      for (const dsIdx of sortedDs) {
        if (resolvedItems.length >= 10) break;
        const dsColor = fields.getOne(`ds.${dsIdx}.color`);
        const drawType = fields.getOne(`ds.${dsIdx}.type`) || '0';
        const explicitItemIds = fields.getAll(`ds.${dsIdx}.itemids`);
        const hostPatterns = fields.getAll(`ds.${dsIdx}.hosts`);
        const itemPatterns = fields.getAll(`ds.${dsIdx}.items`);

        if (explicitItemIds.length > 0) {
          const fetched = await client.getItems({ itemids: explicitItemIds.slice(0, 10) }).catch(() => []);
          for (const it of Array.isArray(fetched) ? fetched : []) {
            if (seenItemIds.has(String(it.itemid))) continue;
            seenItemIds.add(String(it.itemid));
            resolvedItems.push({
              item: it,
              color: normalizeHexColor(dsColor, resolvedItems.length),
              drawType
            });
          }
        } else if (hostPatterns.length > 0 || itemPatterns.length > 0) {
          // Resolve hosts matching patterns, then items matching patterns
          const allHosts = await client.getHosts({ output: ['hostid', 'host', 'name'], selectHostGroups: undefined, selectParentTemplates: undefined }).catch(() => []);
          const matchedHostIds: string[] = [];
          if (hostPatterns.length > 0) {
            const regexes = hostPatterns.map(wildcardToRegex);
            for (const h of Array.isArray(allHosts) ? allHosts : []) {
              const nm = h.name || h.host || '';
              if (regexes.some(rx => rx.test(nm) || rx.test(h.host || ''))) {
                matchedHostIds.push(String(h.hostid));
              }
            }
          }
          const itemOpts: any = { limit: 150 };
          if (matchedHostIds.length > 0) itemOpts.hostids = matchedHostIds.slice(0, 25);
          if (itemPatterns.length === 1 && !itemPatterns[0].includes('*')) {
            itemOpts.search = { name: itemPatterns[0] };
          }
          const candidateItems = await client.getItems(itemOpts).catch(() => []);
          const itemRegexes = itemPatterns.length > 0 ? itemPatterns.map(wildcardToRegex) : null;

          for (const it of Array.isArray(candidateItems) ? candidateItems : []) {
            if (resolvedItems.length >= 10) break;
            if (seenItemIds.has(String(it.itemid))) continue;
            if (itemRegexes && !itemRegexes.some(rx => rx.test(it.name || '') || rx.test(it.key_ || ''))) continue;
            seenItemIds.add(String(it.itemid));
            resolvedItems.push({
              item: it,
              color: normalizeHexColor(dsColor, resolvedItems.length),
              drawType
            });
          }
        }
      }

      if (resolvedItems.length === 0) {
        return { ...base, status: 'empty' as const, data: { message: 'No matching numeric items found for this graph dataset.' } };
      }

      const seriesList = await Promise.all(
        resolvedItems.slice(0, 8).map(async (entry, idx) => {
          const it = entry.item;
          const hostName = it.hosts?.[0]?.name || it.hosts?.[0]?.host || '';
          const pts = type === 'piechart'
            ? []
            : await fetchItemTimeSeries(client, it, timeCtx.timeFrom, timeCtx.timeTill, timeCtx.seconds);
          const lastNum = it.lastvalue !== undefined && !Number.isNaN(Number(it.lastvalue)) ? Number(it.lastvalue) : null;
          return {
            key: `s${idx}`,
            label: hostName ? `${hostName}: ${it.name}` : it.name,
            color: entry.color || DEFAULT_SERIES_COLORS[idx % DEFAULT_SERIES_COLORS.length],
            units: it.units || '',
            hostName,
            lastValue: lastNum,
            points: pts
          };
        })
      );

      const chart = buildUnifiedChartData(seriesList, timeCtx.seconds);
      return {
        ...base,
        status: 'ok' as const,
        data: {
          chart_mode: type === 'piechart' ? 'pie' : 'area',
          ...chart
        }
      };
    }

    // 10. SLA REPORT WIDGET
    if (type === 'slareport') {
      const slaid = fields.getOne('slaid');
      const slas = await client.getSlas(slaid).catch(() => []);
      const targetSla = slas?.[0];
      if (!targetSla) {
        return { ...base, status: 'empty' as const, data: { message: 'No SLA found for this SLA Report widget.' } };
      }

      const sliData = await client.getSli(String(targetSla.slaid), timeCtx.timeFrom, timeCtx.timeTill).catch(() => null);
      let achieved = 100;
      let uptime = 0;
      let downtime = 0;
      if (sliData && Array.isArray(sliData.sli) && sliData.sli.length > 0) {
        const periodSlis = sliData.sli[0];
        if (Array.isArray(periodSlis) && periodSlis.length > 0) {
          let sumSli = 0;
          let count = 0;
          for (const entry of periodSlis) {
            if (entry.sli !== undefined && entry.sli !== null && Number(entry.sli) >= 0) {
              sumSli += Number(entry.sli);
              count += 1;
            }
            uptime += Number(entry.uptime || 0);
            downtime += Number(entry.downtime || 0);
          }
          if (count > 0) achieved = Number((sumSli / count).toFixed(4));
        }
      }
      const slo = parseFloat(String(targetSla.slo || '99.9'));

      return {
        ...base,
        status: 'ok' as const,
        data: {
          slaid: String(targetSla.slaid),
          sla_name: targetSla.name,
          target_slo: slo,
          achieved_sli: achieved,
          status: achieved >= slo ? 'Met' : 'Breached',
          uptime: formatDuration(uptime),
          downtime: formatDuration(downtime)
        }
      };
    }

    // 11. TOP HOSTS & HONEYCOMB
    if (type === 'tophosts' || type === 'honeycomb') {
      const groupids = fields.getAll('groupids');
      const hostids = fields.getAll('hostids');
      const itemPattern = fields.getOne('columns.1.item') || fields.getOne('columns.0.item') || fields.getOne('items.0') || fields.getOne('items') || '';
      const hostOpts: any = { limit: 25 };
      if (groupids.length > 0) hostOpts.groupids = groupids;
      if (hostids.length > 0) hostOpts.hostids = hostids;

      const hosts = await client.getHosts(hostOpts);
      const targetHostIds = (Array.isArray(hosts) ? hosts : []).map((h: any) => String(h.hostid));

      if (targetHostIds.length === 0) {
        return { ...base, status: 'empty' as const, data: { message: 'No monitored hosts matched this widget scope.' } };
      }

      const itemOpts: any = { hostids: targetHostIds, limit: 150 };
      if (itemPattern && !itemPattern.includes('*')) {
        itemOpts.search = { name: itemPattern };
      }
      const items = await client.getItems(itemOpts).catch(() => []);
      const rx = itemPattern ? wildcardToRegex(itemPattern) : null;

      const hostRows: Array<{ hostid: string; host: string; item_name: string; raw_value: number | null; formatted_value: string; units: string }> = [];
      const seenHosts = new Set<string>();
      for (const it of Array.isArray(items) ? items : []) {
        const hid = String(it.hostid);
        if (seenHosts.has(hid)) continue;
        if (rx && !rx.test(it.name || '') && !rx.test(it.key_ || '')) continue;
        seenHosts.add(hid);
        const hostName = it.hosts?.[0]?.name || it.hosts?.[0]?.host || hid;
        const num = Number.isNaN(Number(it.lastvalue)) ? null : Number(it.lastvalue);
        hostRows.push({
          hostid: hid,
          host: hostName,
          item_name: it.name,
          raw_value: num,
          formatted_value: formatZabbixValue(it.lastvalue, it.units),
          units: it.units || ''
        });
      }

      hostRows.sort((a, b) => (b.raw_value ?? -Infinity) - (a.raw_value ?? -Infinity));
      return {
        ...base,
        status: 'ok' as const,
        data: {
          rows: hostRows.slice(0, 15),
          metric_label: itemPattern || (hostRows[0]?.item_name || 'Metric')
        }
      };
    }

    // 12. ITEM HISTORY / PLAIN TEXT
    if (type === 'itemhistory' || type === 'plaintext') {
      const itemids = [
        ...fields.getAll('itemids'),
        ...fields.getAll('itemid'),
        ...[0, 1, 2, 3, 4].map(i => fields.getOne(`columns.${i}.itemid`)).filter((v): v is string => Boolean(v))
      ];
      const uniqueIds = Array.from(new Set(itemids)).slice(0, 10);
      if (uniqueIds.length === 0) {
        return { ...base, status: 'empty' as const, data: { message: 'No items configured on this widget.' } };
      }

      const items = await client.getItems({ itemids: uniqueIds });
      const rows = (Array.isArray(items) ? items : []).map((it: any) => ({
        itemid: String(it.itemid),
        host: it.hosts?.[0]?.name || it.hosts?.[0]?.host || 'Host',
        item_name: it.name,
        formatted_value: formatZabbixValue(it.lastvalue, it.units),
        last_check: timeAgo(parseInt(String(it.lastclock || '0'), 10))
      }));

      return {
        ...base,
        status: 'ok' as const,
        data: { rows }
      };
    }

    // 13. TOP TRIGGERS
    if (type === 'toptriggers') {
      const groupids = fields.getAll('groupids');
      const hostids = fields.getAll('hostids');
      const trOpts: any = { limit: 15, sortfield: 'lastchange', sortorder: 'DESC' };
      if (groupids.length > 0) trOpts.groupids = groupids;
      if (hostids.length > 0) trOpts.hostids = hostids;

      const triggers = await client.getTriggers(trOpts);
      const rows = (Array.isArray(triggers) ? triggers : []).map((tr: any) => ({
        triggerid: String(tr.triggerid),
        host: tr.hosts?.[0]?.name || tr.hosts?.[0]?.host || 'Host',
        description: tr.description,
        severity: PRIORITY_NAMES[parseInt(String(tr.priority || '0'), 10)] || 'Not classified',
        severity_level: parseInt(String(tr.priority || '0'), 10) || 0,
        state: String(tr.value) === '1' ? 'PROBLEM' : 'OK',
        last_change: timeAgo(parseInt(String(tr.lastchange || '0'), 10))
      }));

      return {
        ...base,
        status: 'ok' as const,
        data: { rows }
      };
    }

    // 14. URL WIDGET (Safe URL validation only — never fetches server-side or injects unsafe HTML)
    if (type === 'url') {
      const safeUrl = sanitizeHttpUrl(fields.getOne('url'));
      return {
        ...base,
        status: safeUrl ? ('ok' as const) : ('empty' as const),
        data: {
          url: safeUrl,
          message: safeUrl ? 'External link configured on Zabbix widget.' : 'No valid HTTP/HTTPS URL configured.'
        }
      };
    }

    // Fallback for Zabbix-native canvas widgets (map, geomap, actionlog, favgraphs, etc.)
    return {
      ...base,
      status: 'unsupported' as const,
      data: {
        widget_type: type,
        field_count: fields.rawList.length,
        message: `Zabbix "${type}" widget is preserved in the dashboard layout. Open directly in Zabbix for full interactive rendering.`
      }
    };
  } catch (err: any) {
    return {
      ...base,
      status: 'error' as const,
      error: err?.message || 'Failed to load widget data from Zabbix',
      data: null
    };
  }
}

/**
 * Summarize raw Zabbix dashboards for the discovery & import catalog
 */
export function summarizeZabbixDashboards(rawDashboards: any[]) {
  return (Array.isArray(rawDashboards) ? rawDashboards : []).map((d: any) => {
    const pages = Array.isArray(d.pages) ? d.pages : [];
    const widgetTypes = new Set<string>();
    let totalWidgets = 0;

    const pageSummaries = pages.map((p: any, idx: number) => {
      const ws = Array.isArray(p.widgets) ? p.widgets : [];
      totalWidgets += ws.length;
      for (const w of ws) {
        if (w.type) widgetTypes.add(String(w.type).toLowerCase());
      }
      return {
        dashboard_pageid: String(p.dashboard_pageid || idx),
        name: p.name && String(p.name).trim() ? String(p.name).trim() : `Page ${idx + 1}`,
        widget_count: ws.length
      };
    });

    return {
      dashboardid: String(d.dashboardid),
      name: String(d.name || `Dashboard #${d.dashboardid}`),
      display_period: String(d.display_period || '30'),
      auto_start: String(d.auto_start || '1'),
      page_count: Math.max(1, pageSummaries.length),
      widget_count: totalWidgets,
      widget_types: Array.from(widgetTypes),
      pages: pageSummaries
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Render a full live Zabbix dashboard page with all widgets hydrated concurrently
 */
export async function renderLiveZabbixDashboard(
  client: ZabbixClient,
  dashboardid: string,
  pageIndex: number,
  timeRange?: string
) {
  const dashboards = await client.getDashboards({ dashboardids: [dashboardid] });
  const dash = Array.isArray(dashboards) && dashboards.length > 0 ? dashboards[0] : null;
  if (!dash) {
    const err: any = new Error(`Zabbix dashboard #${dashboardid} was not found or is not accessible.`);
    err.statusCode = 404;
    throw err;
  }

  const pages = Array.isArray(dash.pages) && dash.pages.length > 0
    ? dash.pages
    : [{ dashboard_pageid: '0', name: 'Page 1', widgets: [] }];

  const safePageIdx = Math.min(Math.max(0, pageIndex || 0), pages.length - 1);
  const activePage = pages[safePageIdx];
  const rawWidgets = Array.isArray(activePage.widgets) ? activePage.widgets : [];

  // Detect Zabbix 6.0/6.4 (24-col) vs Zabbix 7.0 (72-col) grid
  let maxRight = 24;
  for (const w of rawWidgets) {
    const right = (parseInt(String(w.x ?? 0), 10) || 0) + (parseInt(String(w.width ?? 12), 10) || 12);
    if (right > maxRight) maxRight = right;
  }
  const gridColumns = maxRight > 24 ? 72 : 24;

  const timeCtx = resolveTimeRangeSeconds(timeRange);

  // Hydrate widgets in parallel (bounded to 6 at a time to protect Zabbix API)
  const hydrated: any[] = new Array(rawWidgets.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < rawWidgets.length) {
      const idx = cursor++;
      hydrated[idx] = await hydrateSingleWidget(client, rawWidgets[idx], timeCtx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, Math.max(1, rawWidgets.length)) }, () => worker()));

  // Sort widgets visually top-to-bottom, left-to-right for mobile fallback ordering
  hydrated.sort((a, b) => a.y - b.y || a.x - b.x);

  const frontendBase = (client.config.frontend_url || '').replace(/\/+$/, '');
  const frontendUrl = sanitizeHttpUrl(
    frontendBase ? `${frontendBase}/zabbix.php?action=dashboard.view&dashboardid=${encodeURIComponent(String(dash.dashboardid))}` : null
  );

  return {
    dashboardid: String(dash.dashboardid),
    name: String(dash.name || `Dashboard #${dash.dashboardid}`),
    display_period: parseInt(String(dash.display_period || '30'), 10) || 30,
    grid_columns: gridColumns,
    page_index: safePageIdx,
    pages: pages.map((p: any, idx: number) => ({
      dashboard_pageid: String(p.dashboard_pageid || idx),
      name: p.name && String(p.name).trim() ? String(p.name).trim() : `Page ${idx + 1}`,
      widget_count: Array.isArray(p.widgets) ? p.widgets.length : 0
    })),
    widgets: hydrated,
    frontend_dashboard_url: frontendUrl,
    time_range: timeCtx.key,
    refreshed_at: new Date().toISOString(),
    is_live: true
  };
}

/**
 * Demonstration Zabbix Dashboards (used only when no live Zabbix server is configured)
 */
export function getDemoZabbixDashboards() {
  return [
    {
      dashboardid: 'demo-dash-1',
      name: 'Global Infrastructure View',
      display_period: '30',
      auto_start: '1',
      page_count: 2,
      widget_count: 7,
      widget_types: ['systeminfo', 'hostavail', 'problemsbysv', 'svggraph', 'problems', 'tophosts'],
      pages: [
        { dashboard_pageid: 'dp-1', name: 'Executive Overview', widget_count: 5 },
        { dashboard_pageid: 'dp-2', name: 'Compute & Network', widget_count: 2 }
      ]
    },
    {
      dashboardid: 'demo-dash-2',
      name: 'Production Database & SLA Health',
      display_period: '60',
      auto_start: '1',
      page_count: 1,
      widget_count: 4,
      widget_types: ['slareport', 'gauge', 'svggraph', 'problems'],
      pages: [
        { dashboard_pageid: 'dp-3', name: 'Database Tier', widget_count: 4 }
      ]
    }
  ];
}

export function renderDemoZabbixDashboard(dashboardid: string, pageIndex: number, timeRange?: string) {
  const timeCtx = resolveTimeRangeSeconds(timeRange);
  const nowSec = Math.floor(Date.now() / 1000);
  const makeTrendPoints = (baseA: number, baseB: number) => {
    const pts = [];
    for (let i = 15; i >= 0; i--) {
      const clock = nowSec - i * Math.floor(timeCtx.seconds / 16);
      const d = new Date(clock * 1000);
      pts.push({
        clock,
        time: timeCtx.seconds <= 24 * 3600 ? d.toISOString().slice(11, 16) : `${d.toISOString().slice(5, 10)} ${d.toISOString().slice(11, 16)}`,
        s0: Number((baseA + Math.sin(i * 0.7) * 6 + (i % 3)).toFixed(2)),
        s1: Number((baseB + Math.cos(i * 0.5) * 4).toFixed(2))
      });
    }
    return pts;
  };

  if (dashboardid === 'demo-dash-2') {
    return {
      dashboardid: 'demo-dash-2',
      name: 'Production Database & SLA Health',
      display_period: 60,
      grid_columns: 24,
      page_index: 0,
      pages: [{ dashboard_pageid: 'dp-3', name: 'Database Tier', widget_count: 4 }],
      frontend_dashboard_url: null,
      time_range: timeCtx.key,
      refreshed_at: new Date().toISOString(),
      is_live: false,
      widgets: [
        {
          widgetid: 'dw-21',
          type: 'slareport',
          name: 'Enterprise Database Cluster SLA',
          x: 0, y: 0, width: 12, height: 4, status: 'ok',
          data: { slaid: 'sla-2', sla_name: 'Enterprise Database Cluster', target_slo: 99.95, achieved_sli: 99.9821, status: 'Met', uptime: '29d 23h 52m', downtime: '7m' }
        },
        {
          widgetid: 'dw-22',
          type: 'gauge',
          name: 'PostgreSQL Active Connections',
          x: 12, y: 0, width: 12, height: 4, status: 'ok',
          data: { itemid: 'i-1', item_name: 'Active DB Connections (%)', host_name: 'pg-prod-primary-01', raw_value: '64.2', numeric_value: 64.2, formatted_value: '64.20%', units: '%', last_check: 'Just now', min: 0, max: 100, sparkline: [] }
        },
        {
          widgetid: 'dw-23',
          type: 'svggraph',
          name: 'Database Replication Lag & Disk IOPS',
          x: 0, y: 4, width: 24, height: 5, status: 'ok',
          data: {
            chart_mode: 'area',
            points: makeTrendPoints(34, 18),
            series: [
              { key: 's0', label: 'pg-prod-primary-01: CPU Utilization', color: '#6366f1', units: '%', hostName: 'pg-prod-primary-01', lastValue: 38.4, lastFormatted: '38.40%' },
              { key: 's1', label: 'pg-prod-replica-02: CPU Utilization', color: '#10b981', units: '%', hostName: 'pg-prod-replica-02', lastValue: 21.6, lastFormatted: '21.60%' }
            ]
          }
        },
        {
          widgetid: 'dw-24',
          type: 'problems',
          name: 'Active Database Problems',
          x: 0, y: 9, width: 24, height: 4, status: 'ok',
          data: {
            total: 1,
            rows: [
              { eventid: 'ev-1', host: 'pg-prod-replica-02', name: 'PostgreSQL: Replication lag > 15s', severity: 'Warning', severity_level: 2, age: '14m', time_ago: '14m ago', acknowledged: false }
            ]
          }
        }
      ]
    };
  }

  const safePageIdx = pageIndex === 1 ? 1 : 0;
  return {
    dashboardid: 'demo-dash-1',
    name: 'Global Infrastructure View',
    display_period: 30,
    grid_columns: 24,
    page_index: safePageIdx,
    pages: [
      { dashboard_pageid: 'dp-1', name: 'Executive Overview', widget_count: 5 },
      { dashboard_pageid: 'dp-2', name: 'Compute & Network', widget_count: 2 }
    ],
    frontend_dashboard_url: null,
    time_range: timeCtx.key,
    refreshed_at: new Date().toISOString(),
    is_live: false,
    widgets: safePageIdx === 0
      ? [
          {
            widgetid: 'dw-1',
            type: 'systeminfo',
            name: 'System Information',
            x: 0, y: 0, width: 8, height: 4, status: 'ok',
            data: { zabbix_version: '7.0.2 LTS', monitored_hosts: 48, enabled_triggers: 184, monitored_items: 2410, active_problems: 3, server_name: 'Demo Zabbix' }
          },
          {
            widgetid: 'dw-2',
            type: 'hostavail',
            name: 'Host Availability',
            x: 8, y: 0, width: 8, height: 4, status: 'ok',
            data: {
              total_hosts: 48,
              rows: [
                { label: 'Zabbix agent', available: 34, unavailable: 1, unknown: 0, total: 35 },
                { label: 'SNMP', available: 12, unavailable: 0, unknown: 1, total: 13 }
              ]
            }
          },
          {
            widgetid: 'dw-3',
            type: 'problemsbysv',
            name: 'Problems by Severity',
            x: 16, y: 0, width: 8, height: 4, status: 'ok',
            data: {
              total: 3,
              severities: [
                { level: 5, label: 'Disaster', count: 0 },
                { level: 4, label: 'High', count: 1 },
                { level: 3, label: 'Average', count: 1 },
                { level: 2, label: 'Warning', count: 1 },
                { level: 1, label: 'Information', count: 0 },
                { level: 0, label: 'Not classified', count: 0 }
              ]
            }
          },
          {
            widgetid: 'dw-4',
            type: 'svggraph',
            name: 'Core Cluster CPU & Memory Utilization',
            x: 0, y: 4, width: 14, height: 5, status: 'ok',
            data: {
              chart_mode: 'area',
              points: makeTrendPoints(48, 67),
              series: [
                { key: 's0', label: 'kvm-node-01: CPU utilization', color: '#6366f1', units: '%', hostName: 'kvm-node-01', lastValue: 51.4, lastFormatted: '51.40%' },
                { key: 's1', label: 'kvm-node-01: Memory utilization', color: '#06b6d4', units: '%', hostName: 'kvm-node-01', lastValue: 69.2, lastFormatted: '69.20%' }
              ]
            }
          },
          {
            widgetid: 'dw-5',
            type: 'problems',
            name: 'Current Problems',
            x: 14, y: 4, width: 10, height: 5, status: 'ok',
            data: {
              total: 3,
              rows: [
                { eventid: 'ev-101', host: 'auth-ldap-01', name: 'LDAP response time > 2000ms', severity: 'High', severity_level: 4, age: '22m', time_ago: '22m ago', acknowledged: false },
                { eventid: 'ev-102', host: 'web-edge-03', name: 'High HTTP 5xx error rate', severity: 'Average', severity_level: 3, age: '1h 10m', time_ago: '1h ago', acknowledged: true },
                { eventid: 'ev-103', host: 'kvm-node-04', name: 'Memory usage > 85%', severity: 'Warning', severity_level: 2, age: '3h 40m', time_ago: '3h ago', acknowledged: false }
              ]
            }
          }
        ]
      : [
          {
            widgetid: 'dw-6',
            type: 'tophosts',
            name: 'Top Hosts by CPU Load',
            x: 0, y: 0, width: 12, height: 5, status: 'ok',
            data: {
              metric_label: 'CPU utilization',
              rows: [
                { hostid: 'h-1', host: 'kvm-node-04', item_name: 'CPU utilization', raw_value: 78.4, formatted_value: '78.40%', units: '%' },
                { hostid: 'h-2', host: 'pg-prod-primary-01', item_name: 'CPU utilization', raw_value: 61.2, formatted_value: '61.20%', units: '%' },
                { hostid: 'h-3', host: 'api-gw-01', item_name: 'CPU utilization', raw_value: 44.8, formatted_value: '44.80%', units: '%' }
              ]
            }
          },
          {
            widgetid: 'dw-7',
            type: 'clock',
            name: 'NOC Operations Clock',
            x: 12, y: 0, width: 12, height: 5, status: 'ok',
            data: { time_type: '0', tzone: 'UTC', clock_type: '1' }
          }
        ]
  };
}
