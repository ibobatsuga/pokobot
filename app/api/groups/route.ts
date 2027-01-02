import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken, verifyUserApiKey } from "@/lib/session";
import { scopeSessionForTenant } from "@/lib/tenant";
import { fetchTenantWhatsAppGroups } from "@/lib/wahaNodes";

export const maxDuration = 30;

const SANDBOX_QA_KEY = "pk_live_fluxy_pokobot_enterprise";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Api-Key, X-Requested-With",
};

const SANDBOX_GROUPS = [
  {
    id: "120363000000000001@g.us",
    name: "Grup Simulasi PokoBot",
    participantsCount: 12,
    announce: false,
    isCommunity: false,
  },
];

async function resolveCaller(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || req.headers.get("x-api-key") || "";
  const queryKey =
    req.nextUrl.searchParams.get("apiKey") ||
    req.nextUrl.searchParams.get("api_key") ||
    req.nextUrl.searchParams.get("key") ||
    "";
  const rawKey = (authHeader.startsWith("Bearer ") ? authHeader.slice(7) : authHeader) || queryKey;
  const token = rawKey.trim();

  if (token) {
    if (token === SANDBOX_QA_KEY) {
      return { ownerEmail: null, isSandbox: true, authError: null };
    }
    if (token.startsWith("pk_user_")) {
      const email = await verifyUserApiKey(token);
      if (!email) {
        return {
          ownerEmail: null,
          isSandbox: false,
          authError: "Personal API Key tidak valid atau signature rusak.",
        };
      }
      return { ownerEmail: email.toLowerCase(), isSandbox: false, authError: null };
    }
    return {
      ownerEmail: null,
      isSandbox: false,
      authError: "Kunci API tidak valid. Gunakan Personal API Key (pk_user_...) dari menu Settings.",
    };
  }

  const cookieUser = await verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  return {
    ownerEmail: cookieUser?.email ? cookieUser.email.toLowerCase() : null,
    isSandbox: false,
    authError: null,
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const caller = await resolveCaller(req);
  if (caller.authError) {
    return NextResponse.json(
      { status: false, error: "Unauthorized", message: caller.authError },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const session = req.nextUrl.searchParams.get("session") || "default";
  const refresh =
    req.nextUrl.searchParams.get("refresh") === "true" ||
    req.nextUrl.searchParams.get("refresh") === "1";

  if (!caller.ownerEmail) {
    if (caller.isSandbox) {
      return NextResponse.json(
        {
          status: true,
          ok: true,
          session,
          cached: true,
          count: SANDBOX_GROUPS.length,
          groups: SANDBOX_GROUPS,
          data: SANDBOX_GROUPS,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    }
    return NextResponse.json(
      {
        status: false,
        error: "Unauthorized",
        message: "Login akun PokoBot atau sertakan Personal API Key (pk_user_...) untuk membaca daftar grup.",
      },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const scopedSession = scopeSessionForTenant(caller.ownerEmail, session);
  const result = await fetchTenantWhatsAppGroups({
    ownerEmail: caller.ownerEmail,
    scopedSession,
    refresh,
  });

  if (!result.ok) {
    return NextResponse.json(
      { status: false, ok: false, error: result.error, groups: [], data: [] },
      { status: result.statusCode, headers: CORS_HEADERS }
    );
  }

  return NextResponse.json(
    {
      status: true,
      ok: true,
      session,
      cached: result.cached,
      throttled: result.throttled,
      updatedAt: result.updatedAt,
      count: result.count,
      groups: result.groups,
      data: result.groups,
    },
    { status: 200, headers: CORS_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  const caller = await resolveCaller(req);
  if (caller.authError) {
    return NextResponse.json(
      { status: false, error: "Unauthorized", message: caller.authError },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const body = await req.json().catch(() => ({}));
  const session = String(body?.session || "default");
  const forceRefresh = body?.action !== "list";

  if (!caller.ownerEmail) {
    if (caller.isSandbox) {
      return NextResponse.json(
        {
          status: true,
          ok: true,
          detail: "update whatsapp group list finished",
          session,
          count: SANDBOX_GROUPS.length,
          groups: SANDBOX_GROUPS,
          data: SANDBOX_GROUPS,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    }
    return NextResponse.json(
      {
        status: false,
        error: "Unauthorized",
        message: "Login akun PokoBot atau sertakan Personal API Key (pk_user_...) untuk sinkronisasi grup.",
      },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const scopedSession = scopeSessionForTenant(caller.ownerEmail, session);
  const result = await fetchTenantWhatsAppGroups({
    ownerEmail: caller.ownerEmail,
    scopedSession,
    refresh: forceRefresh,
  });

  if (!result.ok) {
    return NextResponse.json(
      { status: false, ok: false, error: result.error, groups: [], data: [] },
      { status: result.statusCode, headers: CORS_HEADERS }
    );
  }

  return NextResponse.json(
    {
      status: true,
      ok: true,
      detail: result.detail || "update whatsapp group list finished",
      session,
      cached: result.cached,
      throttled: result.throttled,
      updatedAt: result.updatedAt,
      count: result.count,
      groups: result.groups,
      data: result.groups,
    },
    { status: 200, headers: CORS_HEADERS }
  );
}
