import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";
import {
  getTenantPrefix,
  scopeSessionForTenant,
  unscopeSessionForTenant,
} from "@/lib/tenant";
import {
  fetchAllOwnerSessions,
  fetchTenantWhatsAppGroups,
  getConfiguredWahaNodes,
  getWahaApiKey,
  resolveNodeForSessionAction,
} from "@/lib/wahaNodes";

export const maxDuration = 30;

const ALLOWED_ORIGINS = new Set([
  "https://pokobot.fluxy.id",
  "https://ping-clone-poc.vercel.app",
  "http://localhost:3000",
]);

function getCorsHeaders(req?: NextRequest) {
  const origin = req?.headers.get("origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://pokobot.fluxy.id";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function isDisallowedWahaOverride(rawUrl: string): boolean {
  if (!rawUrl) return false;
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?/i.test(
    rawUrl
  );
}

function resolveWahaConfig(req: NextRequest, body?: any) {
  const callerUrl = (
    req.headers.get("x-waha-url") ||
    req.nextUrl.searchParams.get("wahaUrl") ||
    body?.wahaUrl ||
    ""
  )
    .toString()
    .trim();

  const isCloudEnv = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
  if (callerUrl && isDisallowedWahaOverride(callerUrl) && isCloudEnv) {
    return {
      configured: false,
      error: "Backend WAHA tidak boleh menggunakan localhost pada server Cloud.",
      code: "WAHA_LOCALHOST_BLOCKED",
      wahaUrl: "",
      apiKey: "",
    };
  }

  // Strictly ignore external caller URL/Key overrides to prevent SSRF or credential hijacking
  const nodes = getConfiguredWahaNodes();
  const rawUrl = nodes[0] || "";
  const apiKey = getWahaApiKey();

  if (!rawUrl) {
    return {
      configured: false,
      error: "Layanan WhatsApp Cloud sedang disiapkan oleh administrator.",
      code: "WAHA_NOT_CONFIGURED",
      wahaUrl: "",
      apiKey: "",
    };
  }

  if (isDisallowedWahaOverride(rawUrl) && isCloudEnv) {
    return {
      configured: false,
      error: "Backend WAHA tidak boleh menggunakan localhost pada server Cloud.",
      code: "WAHA_LOCALHOST_BLOCKED",
      wahaUrl: "",
      apiKey: "",
    };
  }

  return {
    configured: true,
    wahaUrl: rawUrl,
    apiKey,
    error: null,
    code: null,
  };
}

function buildWahaHeaders(
  apiKey: string,
  extra: Record<string, string> = {},
  ownerEmail?: string
) {
  const headers: Record<string, string> = {
    Accept: "application/json, image/png, */*",
    ...extra,
  };
  if (apiKey) {
    headers["X-Api-Key"] = apiKey;
  }
  if (ownerEmail) {
    headers["X-Owner-Email"] = ownerEmail.toLowerCase();
  }
  return headers;
}

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(id);
  }
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(req) });
}

export async function GET(req: NextRequest) {
  const CORS_HEADERS = getCorsHeaders(req);
  const action = req.nextUrl.searchParams.get("action") || "sessions";
  const session = req.nextUrl.searchParams.get("session") || "default";
  const label = req.nextUrl.searchParams.get("label") || session;

  const config = resolveWahaConfig(req);
  if (!config.configured) {
    return NextResponse.json(
      {
        configured: false,
        code: config.code,
        error: config.error,
        sessions: [],
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  const { wahaUrl, apiKey } = config;
  const user = await verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);

  try {
    // 1. LIST SESSIONS FOR CURRENT AUTHENTICATED USER ONLY
    if (action === "sessions") {
      if (!user?.email) {
        return NextResponse.json(
          {
            configured: true,
            connected: true,
            sessions: [],
          },
          { headers: CORS_HEADERS }
        );
      }

      const ownerEmail = user.email.toLowerCase();
      const prefix = getTenantPrefix(ownerEmail);
      const { sessions: rawList, errors, responsiveNodes } = await fetchAllOwnerSessions(ownerEmail, 8000);
      if (responsiveNodes.length === 0 && errors.length > 0) {
        return NextResponse.json(
          {
            configured: true,
            connected: false,
            error: `Gateway merespons error: ${errors[0].slice(0, 150)}`,
            sessions: [],
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      const sessions = rawList
        .filter((s: any) => {
          const itemOwner = String(s?.owner || "").toLowerCase();
          const itemName = String(s?.name || "");
          return itemOwner === ownerEmail || itemName.startsWith(prefix);
        })
        .map(({ _nodeUrl, ...s }: any) => ({
          ...s,
          name: unscopeSessionForTenant(ownerEmail, String(s.name || "")),
        }));

      return NextResponse.json(
        {
          configured: true,
          connected: true,
          sessions,
        },
        { headers: CORS_HEADERS }
      );
    }

    // 2. FETCH LIVE QR CODE FOR SPECIFIC SESSION + LABEL (Tenant-isolated)
    if (action === "qr") {
      if (!user?.email) {
        return NextResponse.json(
          {
            configured: true,
            connected: false,
            error: "Silakan login terlebih dahulu untuk menghubungkan WhatsApp.",
          },
          { status: 401, headers: CORS_HEADERS }
        );
      }

      const ownerEmail = user.email.toLowerCase();
      const scopedSession = scopeSessionForTenant(ownerEmail, session);
      const cleanSessionName = unscopeSessionForTenant(ownerEmail, scopedSession);
      const headers = buildWahaHeaders(apiKey, {}, ownerEmail);
      const targetNodeUrl = (await resolveNodeForSessionAction(ownerEmail, scopedSession, "qr")) || wahaUrl;

      let sessionStatus = "STOPPED";
      let sessionInfo: any = null;

      const infoRes = await fetchWithTimeout(
        `${targetNodeUrl}/api/sessions/${encodeURIComponent(scopedSession)}?owner=${encodeURIComponent(ownerEmail)}`,
        { headers }
      );

      if (infoRes.status === 409) {
        const conflictBody = await infoRes.json().catch(() => ({}));
        return NextResponse.json(
          {
            configured: true,
            connected: false,
            session: cleanSessionName,
            status: "CONFLICT",
            error:
              conflictBody?.error ||
              "Nomor WhatsApp ini sedang aktif terhubung pada akun PokoBot lain.",
            qrImageDataUrl: null,
          },
          { status: 409, headers: CORS_HEADERS }
        );
      }

      if (infoRes.ok) {
        sessionInfo = await infoRes.json();
        sessionStatus = sessionInfo?.status || "STOPPED";
      } else if (infoRes.status === 404) {
        const origin = req.nextUrl.origin;
        const createRes = await fetchWithTimeout(`${targetNodeUrl}/api/sessions`, {
          method: "POST",
          headers: buildWahaHeaders(apiKey, { "Content-Type": "application/json" }, ownerEmail),
          body: JSON.stringify({
            name: scopedSession,
            label,
            owner: ownerEmail,
            start: true,
            config: {
              webhooks: [
                {
                  url: `${origin}/api/webhook`,
                  events: ["message", "session.status"],
                },
              ],
            },
          }),
        });
        if (createRes.ok) {
          sessionInfo = await createRes.json();
          sessionStatus = sessionInfo?.status || "STARTING";
        }
      }

      if (sessionStatus === "WORKING") {
        return NextResponse.json(
          {
            configured: true,
            connected: true,
            session: cleanSessionName,
            label: sessionInfo?.label || label,
            status: "WORKING",
            me: sessionInfo?.me || null,
            qrImageDataUrl: null,
          },
          { headers: CORS_HEADERS }
        );
      }

      // Fetch live QR code directly - the orchestrator auto-recovers stopped/failed sessions seamlessly
      let qrRes: Response | null = null;
      try {
        qrRes = await fetchWithTimeout(
          `${targetNodeUrl}/api/${encodeURIComponent(scopedSession)}/auth/qr?format=image&owner=${encodeURIComponent(ownerEmail)}`,
          { headers },
          8000
        );
      } catch {
        qrRes = null;
      }

      if (qrRes && qrRes.ok) {
        const contentType = qrRes.headers.get("content-type") || "";
        if (contentType.includes("image/")) {
          const arrayBuffer = await qrRes.arrayBuffer();
          const base64 = Buffer.from(arrayBuffer).toString("base64");
          return NextResponse.json(
            {
              configured: true,
              connected: true,
              session: cleanSessionName,
              label,
              status: "SCAN_QR_CODE",
              qrImageDataUrl: `data:${contentType};base64,${base64}`,
            },
            { headers: CORS_HEADERS }
          );
        }

        const qrJson = await qrRes.json().catch(() => null);
        if (qrJson?.status === "WORKING") {
          return NextResponse.json(
            {
              configured: true,
              connected: true,
              session: cleanSessionName,
              label: qrJson?.label || label,
              status: "WORKING",
              me: qrJson?.me || null,
              qrImageDataUrl: null,
            },
            { headers: CORS_HEADERS }
          );
        }
        const rawValue = qrJson?.value || qrJson?.qr || qrJson?.data;
        if (rawValue && typeof rawValue === "string") {
          const qrImageDataUrl = rawValue.startsWith("data:image/")
            ? rawValue
            : await QRCode.toDataURL(rawValue, {
                width: 320,
                margin: 2,
                color: { dark: "#171717", light: "#FFFFFF" },
              });
          return NextResponse.json(
            {
              configured: true,
              connected: true,
              session: cleanSessionName,
              label,
              status: "SCAN_QR_CODE",
              qrImageDataUrl,
            },
            { headers: CORS_HEADERS }
          );
        }
      }

      return NextResponse.json(
        {
          configured: true,
          connected: true,
          session: cleanSessionName,
          label,
          status: "STARTING",
          qrImageDataUrl: null,
          message: "Menyiapkan QR Code WhatsApp...",
        },
        { headers: CORS_HEADERS }
      );
    }

    // 3. LIST CACHED WHATSAPP GROUPS FOR AUTHENTICATED TENANT
    if (action === "groups") {
      if (!user?.email) {
        return NextResponse.json(
          {
            configured: true,
            connected: false,
            error: "Silakan login terlebih dahulu untuk mengambil daftar grup WhatsApp.",
            groups: [],
          },
          { status: 401, headers: CORS_HEADERS }
        );
      }

      const ownerEmail = user.email.toLowerCase();
      const scopedSession = scopeSessionForTenant(ownerEmail, session);
      const refresh =
        req.nextUrl.searchParams.get("refresh") === "1" ||
        req.nextUrl.searchParams.get("refresh") === "true";

      const res = await fetchTenantWhatsAppGroups({
        ownerEmail,
        scopedSession,
        refresh,
      });

      return NextResponse.json(
        {
          configured: true,
          connected: res.ok,
          ok: res.ok,
          session,
          cached: res.cached,
          throttled: res.throttled,
          updatedAt: res.updatedAt,
          count: res.count,
          groups: res.groups,
          error: res.error || null,
        },
        { status: res.ok ? 200 : res.statusCode, headers: CORS_HEADERS }
      );
    }

    return NextResponse.json({ error: "Action tidak dikenal" }, { status: 400, headers: CORS_HEADERS });
  } catch (error: any) {
    if (action === "qr") {
      return NextResponse.json(
        {
          configured: true,
          connected: true,
          status: "STARTING",
          message: "Sedang menyiapkan koneksi ke WhatsApp...",
          qrImageDataUrl: null,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return NextResponse.json(
      {
        configured: true,
        connected: false,
        error: `Koneksi ke gateway WhatsApp tertunda: ${error.name === "AbortError" ? "Timeout" : error.message}`,
        sessions: [],
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const CORS_HEADERS = getCorsHeaders(req);

  const reqOrigin = req.headers.get("origin");
  if (
    reqOrigin &&
    !ALLOWED_ORIGINS.has(reqOrigin) &&
    reqOrigin !== req.nextUrl.origin
  ) {
    return NextResponse.json({ ok: false, error: "Forbidden origin" }, { status: 403, headers: CORS_HEADERS });
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400, headers: CORS_HEADERS });
  }

  const { action = "start", session = "default", label = "" } = body;
  const config = resolveWahaConfig(req, body);

  if (!config.configured) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        code: config.code,
        error: config.error,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  const { wahaUrl, apiKey } = config;
  const user = await verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);

  try {
    if (!user?.email) {
      return NextResponse.json(
        { ok: false, error: "Silakan login terlebih dahulu untuk mengelola perangkat WhatsApp." },
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (action === "test") {
      const start = Date.now();
      const res = await fetchWithTimeout(`${wahaUrl}/api/version`, { headers: buildWahaHeaders(apiKey) });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: `Gateway status ${res.status}` }, { status: 200, headers: CORS_HEADERS });
      }
      const versionData = await res.json().catch(() => ({}));
      return NextResponse.json({ ok: true, latencyMs, version: versionData?.version || "Active" }, { headers: CORS_HEADERS });
    }

    const ownerEmail = user.email.toLowerCase();
    const scopedSession = scopeSessionForTenant(ownerEmail, session);
    const headers = buildWahaHeaders(apiKey, { "Content-Type": "application/json" }, ownerEmail);
    const targetNodeUrl =
      (await resolveNodeForSessionAction(
        ownerEmail,
        scopedSession,
        action === "logout" || action === "stop" || action === "delete" ? action : "start"
      )) || wahaUrl;

    if (action === "start") {
      const origin = req.nextUrl.origin;
      const createRes = await fetchWithTimeout(`${targetNodeUrl}/api/sessions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: scopedSession,
          label: label || session,
          owner: ownerEmail,
          start: true,
          config: {
            webhooks: [
              {
                url: `${origin}/api/webhook`,
                events: ["message", "session.status"],
              },
            ],
          },
        }),
      });

      if (createRes.status === 422 || createRes.status === 409) {
        const startRes = await fetchWithTimeout(
          `${targetNodeUrl}/api/sessions/${encodeURIComponent(scopedSession)}/start?owner=${encodeURIComponent(ownerEmail)}`,
          {
            method: "POST",
            headers: buildWahaHeaders(apiKey, {}, ownerEmail),
          }
        );
        const data = await startRes.json().catch(() => ({}));
        return NextResponse.json({ ok: startRes.ok, session: data }, { headers: CORS_HEADERS });
      }

      const data = await createRes.json().catch(() => ({}));
      return NextResponse.json({ ok: createRes.ok, session: data }, { headers: CORS_HEADERS });
    }

    if (action === "logout" || action === "stop" || action === "delete") {
      await fetchWithTimeout(
        `${targetNodeUrl}/api/sessions/${encodeURIComponent(scopedSession)}/logout?owner=${encodeURIComponent(ownerEmail)}`,
        {
          method: "POST",
          headers: buildWahaHeaders(apiKey, {}, ownerEmail),
        }
      ).catch(() => {});
      await fetchWithTimeout(
        `${targetNodeUrl}/api/sessions/${encodeURIComponent(scopedSession)}?owner=${encodeURIComponent(ownerEmail)}`,
        {
          method: "DELETE",
          headers: buildWahaHeaders(apiKey, {}, ownerEmail),
        }
      ).catch(() => {});
      return NextResponse.json({ ok: true, status: "STOPPED" }, { headers: CORS_HEADERS });
    }

    if (action === "fetch_groups") {
      const res = await fetchTenantWhatsAppGroups({
        ownerEmail,
        scopedSession,
        refresh: true,
      });
      return NextResponse.json(
        {
          ok: res.ok,
          status: res.ok,
          session,
          cached: res.cached,
          throttled: res.throttled,
          updatedAt: res.updatedAt,
          count: res.count,
          groups: res.groups,
          detail: res.detail,
          error: res.error || null,
        },
        { status: res.ok ? 200 : res.statusCode, headers: CORS_HEADERS }
      );
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400, headers: CORS_HEADERS });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Gagal memproses aksi WhatsApp" },
      { status: 200, headers: CORS_HEADERS }
    );
  }
}
