export interface WahaSessionSummary {
  name: string;
  label?: string;
  owner?: string;
  status: string;
  me?: {
    id?: string;
    pushName?: string;
    [key: string]: any;
  } | null;
  createdAt?: string;
  _nodeUrl?: string;
}

export function isDisallowedWahaUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?/i.test(
    rawUrl
  );
}

/**
 * Returns all configured WAHA orchestrator base URLs in priority order.
 * Supports WAHA_NODES (comma-separated) alongside WAHA_BASE_URL and WAHA_SECONDARY_URL.
 */
export function getConfiguredWahaNodes(): string[] {
  const isCloudEnv = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
  const candidates = [
    ...(process.env.WAHA_NODES || "").split(","),
    process.env.WAHA_BASE_URL || "",
    process.env.WAHA_SECONDARY_URL || "",
  ];

  const seen = new Set<string>();
  const nodes: string[] = [];

  for (const raw of candidates) {
    const clean = String(raw || "").trim().replace(/\/+$/, "");
    if (!clean) continue;
    if (isCloudEnv && isDisallowedWahaUrl(clean)) continue;
    if (!/^https?:\/\//i.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      nodes.push(clean);
    }
  }

  return nodes;
}

export function getWahaApiKey(): string {
  return (process.env.WAHA_API_KEY || "").trim();
}

export function buildWahaHeaders(
  ownerEmail?: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json, image/png, */*",
    ...extra,
  };
  const apiKey = getWahaApiKey();
  if (apiKey) headers["X-Api-Key"] = apiKey;
  if (ownerEmail) headers["X-Owner-Email"] = ownerEmail.trim().toLowerCase();
  return headers;
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs: number) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(id);
  }
}

/**
 * Queries all configured WAHA VPS nodes in parallel for sessions belonging to ownerEmail.
 */
export async function fetchAllOwnerSessions(
  ownerEmail: string,
  timeoutMs = 5000
): Promise<{
  sessions: WahaSessionSummary[];
  errors: string[];
  responsiveNodes: string[];
}> {
  const nodes = getConfiguredWahaNodes();
  const cleanOwner = ownerEmail.trim().toLowerCase();
  const headers = buildWahaHeaders(cleanOwner);

  const results = await Promise.allSettled(
    nodes.map(async (nodeUrl) => {
      const data = await fetchJsonWithTimeout(
        `${nodeUrl}/api/sessions?all=true&owner=${encodeURIComponent(cleanOwner)}`,
        headers,
        timeoutMs
      );
      const list = Array.isArray(data) ? data : [];
      return {
        nodeUrl,
        sessions: list.map((s: any) => ({ ...s, _nodeUrl: nodeUrl })) as WahaSessionSummary[],
      };
    })
  );

  const sessions: WahaSessionSummary[] = [];
  const errors: string[] = [];
  const responsiveNodes: string[] = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.status === "fulfilled") {
      responsiveNodes.push(r.value.nodeUrl);
      sessions.push(...r.value.sessions);
    } else {
      errors.push(`${nodes[i]}: ${r.reason?.message || "unreachable"}`);
    }
  }

  return { sessions, errors, responsiveNodes };
}

/**
 * Picks the best WAHA node for outbound messages/files/chats of an owner.
 * Automatically routes to whichever VPS holds the owner's active WORKING device.
 */
export async function resolveNodeForDispatch(
  ownerEmail: string,
  scopedSession?: string,
  timeoutMs = 4500
): Promise<string | null> {
  const nodes = getConfiguredWahaNodes();
  if (nodes.length === 0) return null;
  if (nodes.length === 1) return nodes[0];

  const { sessions } = await fetchAllOwnerSessions(ownerEmail, timeoutMs);

  // 1. Exact scoped session match that is WORKING
  if (scopedSession) {
    const exactWorking = sessions.find(
      (s) => s.name === scopedSession && s.status === "WORKING" && s._nodeUrl
    );
    if (exactWorking?._nodeUrl) return exactWorking._nodeUrl;
  }

  // 2. Any WORKING session owned by this user on any VPS
  const anyWorking = sessions.find((s) => s.status === "WORKING" && s._nodeUrl);
  if (anyWorking?._nodeUrl) return anyWorking._nodeUrl;

  // 3. Exact session match (e.g. STARTING/STOPPED)
  if (scopedSession) {
    const exactAny = sessions.find((s) => s.name === scopedSession && s._nodeUrl);
    if (exactAny?._nodeUrl) return exactAny._nodeUrl;
  }

  // 4. Any owned session on any VPS
  if (sessions[0]?._nodeUrl) return sessions[0]._nodeUrl;

  return nodes[nodes.length - 1] || nodes[0];
}

/**
 * Resolves which VPS node should handle a QR fetch / start / logout / delete request.
 * Existing sessions stay pinned to their current VPS; new sessions spill over to the
 * expansion VPS (e.g. vps-frappe) so the primary node stays under safe RAM limits.
 */
export async function resolveNodeForSessionAction(
  ownerEmail: string,
  scopedSession: string,
  action: "qr" | "start" | "logout" | "stop" | "delete"
): Promise<string | null> {
  const nodes = getConfiguredWahaNodes();
  if (nodes.length === 0) return null;
  if (nodes.length === 1) return nodes[0];

  const { sessions, responsiveNodes } = await fetchAllOwnerSessions(ownerEmail, 4500);

  // 1. If the requested session already lives on a specific VPS, always route there
  const exactMatch = sessions.find((s) => s.name === scopedSession && s._nodeUrl);
  if (exactMatch?._nodeUrl) return exactMatch._nodeUrl;

  // 2. For destructive actions, pick whichever node owns any session for this user (or node[0])
  if (action === "logout" || action === "stop" || action === "delete") {
    return sessions[0]?._nodeUrl || nodes[0];
  }

  // 3. For QR/start of a session name not yet in registry:
  //    Reuse an existing unpaired session for this owner if one already exists
  const unpaired = sessions.find(
    (s) => !s.me?.id && s.status !== "WORKING" && s._nodeUrl
  );
  if (unpaired?._nodeUrl) return unpaired._nodeUrl;

  // 4. Otherwise pick the healthiest node with lowest active load, preferring expansion nodes
  //    once Node 1 already has 4+ devices.
  const headers = buildWahaHeaders();
  const statusChecks = await Promise.allSettled(
    nodes.map(async (nodeUrl) => {
      const data = await fetchJsonWithTimeout(`${nodeUrl}/api/system-status`, headers, 3000);
      const count = Array.isArray(data?.devices)
        ? data.devices.length
        : Number(data?.working_count || 0);
      return { nodeUrl, count, ok: true };
    })
  );

  const healthyNodes: Array<{ nodeUrl: string; count: number; index: number }> = [];
  statusChecks.forEach((res, index) => {
    if (res.status === "fulfilled") {
      healthyNodes.push({ nodeUrl: res.value.nodeUrl, count: res.value.count, index });
    }
  });

  if (healthyNodes.length > 0) {
    // Prefer nodes beyond index 0 (expansion VPS like vps-frappe) whenever node 0 has >= 4 devices
    // or whenever expansion node has <= node 0's count + 2 (keeps almond comfortably loaded)
    healthyNodes.sort((a, b) => {
      const aEffective = a.index === 0 ? a.count + 4 : a.count;
      const bEffective = b.index === 0 ? b.count + 4 : b.count;
      return aEffective - bEffective;
    });
    return healthyNodes[0].nodeUrl;
  }

  return responsiveNodes[responsiveNodes.length - 1] || nodes[nodes.length - 1] || nodes[0];
}

/**
 * Aggregates /api/system-status across all configured WAHA VPS nodes.
 */
export async function fetchAggregatedSystemStatus(ownerEmail?: string | null) {
  const nodes = getConfiguredWahaNodes();
  const cleanOwner = ownerEmail ? ownerEmail.trim().toLowerCase() : undefined;
  const headers = buildWahaHeaders(cleanOwner);

  const results = await Promise.allSettled(
    nodes.map(async (nodeUrl) => {
      const url = new URL(`${nodeUrl}/api/system-status`);
      if (cleanOwner) url.searchParams.set("owner", cleanOwner);
      const data = await fetchJsonWithTimeout(url.toString(), headers, 4500);
      return { nodeUrl, data };
    })
  );

  let primaryConnected: any = null;
  const allDevices: any[] = [];
  let totalWorkingCount = 0;

  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const { nodeUrl, data } = r.value;
    if (Array.isArray(data?.devices)) {
      for (const d of data.devices) {
        allDevices.push({ ...d, node: nodeUrl });
      }
    }
    totalWorkingCount += Number(data?.working_count || 0);
    if (data?.connected && (data?.connected_number || data?.phone)) {
      if (!primaryConnected) {
        primaryConnected = data;
      }
    }
  }

  return {
    connected: Boolean(primaryConnected),
    primary: primaryConnected,
    working_count: totalWorkingCount,
    devices: allDevices,
  };
}

export interface WhatsAppGroupItem {
  id: string;
  name: string;
  participantsCount?: number;
  announce?: boolean;
  isCommunity?: boolean;
}

/**
 * Lists or force-refreshes WhatsApp groups for a tenant's active session on the resolved VPS node.
 */
export async function fetchTenantWhatsAppGroups(params: {
  ownerEmail: string;
  scopedSession: string;
  refresh?: boolean;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  statusCode: number;
  cached?: boolean;
  throttled?: boolean;
  updatedAt?: string | null;
  count: number;
  groups: WhatsAppGroupItem[];
  detail?: string;
  error?: string;
}> {
  const cleanOwner = params.ownerEmail.trim().toLowerCase();
  const wahaUrl = await resolveNodeForDispatch(cleanOwner, params.scopedSession);
  if (!wahaUrl) {
    return {
      ok: false,
      statusCode: 503,
      count: 0,
      groups: [],
      error: "Layanan WhatsApp Cloud belum dikonfigurasi.",
    };
  }

  const headers = buildWahaHeaders(cleanOwner, params.refresh ? { "Content-Type": "application/json" } : {});
  const timeoutMs = params.timeoutMs ?? (params.refresh ? 15000 : 10000);
  const endpoint = params.refresh
    ? `${wahaUrl}/api/${encodeURIComponent(params.scopedSession)}/groups/fetch`
    : `${wahaUrl}/api/${encodeURIComponent(params.scopedSession)}/groups`;

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: params.refresh ? "POST" : "GET",
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        count: 0,
        groups: [],
        error: payload?.error || `Gateway WAHA mengembalikan status ${res.status}`,
      };
    }

    const groups: WhatsAppGroupItem[] = Array.isArray(payload?.groups)
      ? payload.groups
      : Array.isArray(payload?.data)
        ? payload.data
        : [];

    return {
      ok: true,
      statusCode: 200,
      cached: Boolean(payload?.cached),
      throttled: Boolean(payload?.throttled),
      updatedAt: payload?.updatedAt || null,
      count: groups.length,
      groups,
      detail: payload?.detail,
    };
  } catch (err: any) {
    return {
      ok: false,
      statusCode: err?.name === "AbortError" ? 504 : 502,
      count: 0,
      groups: [],
      error:
        err?.name === "AbortError"
          ? "Gateway WAHA timeout saat mengambil daftar grup WhatsApp."
          : err?.message || "Gagal menghubungi gateway WhatsApp.",
    };
  } finally {
    clearTimeout(id);
  }
}
