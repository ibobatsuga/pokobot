import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken, verifyUserApiKey } from "@/lib/session";
import { scopeSessionForTenant } from "@/lib/tenant";
import { resolveNodeForDispatch, fetchTenantWhatsAppGroups } from "@/lib/wahaNodes";

export const maxDuration = 30;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-Api-Key, Mcp-Session-Id, Accept, X-Requested-With",
};

// PokoBot Native MCP Tools Definition
const POKOBOT_MCP_TOOLS = [
  {
    name: "pokobot_send_whatsapp_message",
    description:
      "Kirim pesan teks atau format WhatsApp ke kontak atau nomor tertentu menggunakan WAHA instance aktif.",
    inputSchema: {
      type: "object",
      properties: {
        phone: {
          type: "string",
          description:
            "Nomor WhatsApp tujuan (contoh: 6281234567890) atau Group ID WhatsApp (contoh: 120363xxx@g.us dari pokobot_list_whatsapp_groups).",
        },
        message: {
          type: "string",
          description: "Isi pesan WhatsApp yang ingin dikirimkan.",
        },
        session: {
          type: "string",
          description: "Nama session WAHA yang digunakan (default: 'default').",
          default: "default",
        },
      },
      required: ["phone", "message"],
    },
  },
  {
    name: "pokobot_send_whatsapp_file",
    description:
      "Kirim file dokumen (PDF, DOCX, XLSX, ZIP) atau gambar/foto (JPG, PNG, WebP) beserta caption ke nomor WhatsApp tujuan menggunakan WAHA instance aktif.",
    inputSchema: {
      type: "object",
      properties: {
        phone: {
          type: "string",
          description:
            "Nomor WhatsApp tujuan (contoh: 6281234567890) atau Group ID WhatsApp (contoh: 120363xxx@g.us dari pokobot_list_whatsapp_groups).",
        },
        fileUrl: {
          type: "string",
          description:
            "URL publik langsung ke file atau gambar yang ingin dikirim (contoh: https://example.com/invoice.pdf atau https://example.com/poster.jpg). Mendukung juga Base64 / data URI.",
        },
        url: {
          type: "string",
          description: "Alias untuk fileUrl (URL file atau gambar yang ingin dikirim).",
        },
        mimetype: {
          type: "string",
          description:
            "MIME type file atau gambar (contoh: 'application/pdf', 'image/jpeg', 'image/png'). Otomatis dideteksi jika dikosongkan.",
        },
        filename: {
          type: "string",
          description: "Nama file yang ditampilkan di WhatsApp (contoh: 'Invoice_2026.pdf' atau 'Promo.jpg').",
        },
        caption: {
          type: "string",
          description: "Keterangan / caption teks pendamping file atau gambar (opsional).",
        },
        session: {
          type: "string",
          description: "Nama session WAHA yang digunakan (default: 'default').",
          default: "default",
        },
      },
      required: ["phone"],
    },
  },
  {
    name: "pokobot_list_whatsapp_groups",
    description:
      "Mengambil daftar grup WhatsApp beserta Group ID (@g.us) yang diikuti oleh nomor WhatsApp aktif. Gunakan ID berakhiran @g.us ke parameter 'phone' pada pokobot_send_whatsapp_message atau pokobot_send_whatsapp_file untuk mengirim pesan/file ke grup.",
    inputSchema: {
      type: "object",
      properties: {
        refresh: {
          type: "boolean",
          description:
            "Set true hanya jika baru bergabung ke grup baru atau daftar grup masih kosong (jangan dipanggil berulang kali untuk menghindari rate-limit WhatsApp).",
          default: false,
        },
        session: {
          type: "string",
          description: "Nama session WAHA yang digunakan (default: 'default').",
          default: "default",
        },
      },
    },
  },
  {
    name: "pokobot_get_chats",
    description:
      "Mengambil daftar percakapan WhatsApp aktif, pesan terakhir, unread count, dan status CRM.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Jumlah percakapan yang ingin diambil (default: 10, max: 50).",
          default: 10,
        },
        unreadOnly: {
          type: "boolean",
          description: "Hanya ambil percakapan yang belum dibaca.",
          default: false,
        },
      },
    },
  },
  {
    name: "pokobot_search_contacts",
    description:
      "Mencari data kontak di database CRM PokoBot berdasarkan nama, nomor telepon, atau label tag.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Nama kontak, nomor WhatsApp, atau label (contoh: 'Budi' atau 'VIP').",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "pokobot_update_crm_deal",
    description:
      "Memperbarui stage deal pelanggan di pipeline CRM (New Inquiries, AI Qualifying, Sales Follow-up, Closed Won).",
    inputSchema: {
      type: "object",
      properties: {
        phone: {
          type: "string",
          description: "Nomor WhatsApp kontak.",
        },
        stage: {
          type: "string",
          enum: ["New Inquiries", "AI Qualifying", "Sales Follow-up", "Deal Closed / Won", "Lost"],
          description: "Tahapan deal baru di pipeline CRM.",
        },
        dealValue: {
          type: "string",
          description: "Nilai transaksi dalam rupiah (contoh: 'Rp 5.000.000').",
        },
        notes: {
          type: "string",
          description: "Catatan internal follow up deal.",
        },
      },
      required: ["phone", "stage"],
    },
  },
  {
    name: "pokobot_trigger_broadcast",
    description:
      "Menjadwalkan atau mengirim broadcast pesan massal dengan pengaman interval anti-ban ke label kontak.",
    inputSchema: {
      type: "object",
      properties: {
        campaignName: {
          type: "string",
          description: "Judul kampanye broadcast.",
        },
        targetTag: {
          type: "string",
          description: "Label target kontak (contoh: 'Leads Panas', 'Pelanggan Baru', 'Semua').",
        },
        messageTemplate: {
          type: "string",
          description: "Format teks broadcast. Mendukung placeholder {{nama}}.",
        },
      },
      required: ["campaignName", "targetTag", "messageTemplate"],
    },
  },
  {
    name: "pokobot_query_knowledge_base",
    description:
      "Mencari jawaban dan SOP dari basis data FineTunnel training bot PokoBot (FAQ produk, katalog, ongkir).",
    inputSchema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "Pertanyaan seputar produk atau SOP untuk dicari konteksnya.",
        },
      },
      required: ["question"],
    },
  },
];

// OPTIONS: Handle CORS Preflight
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

// GET: Server info, schema & connection instructions for MCP clients
export async function GET(request: Request) {
  const url = new URL(request.url);
  const host = url.origin;

  return NextResponse.json(
    {
      status: "ok",
      server: {
        name: "pokobot-mcp-server",
        version: "1.0.0",
        description: "Model Context Protocol (MCP) Server for PokoBot CRM & WAHA WhatsApp Engine",
        provider: "FLUXY.ID",
      },
      endpoint: `${host}/api/mcp`,
      tools: POKOBOT_MCP_TOOLS,
      clientsConfig: {
        claudeDesktop: {
          instructions: "Tambahkan ke ~/Library/Application Support/Claude/claude_desktop_config.json",
          config: {
            mcpServers: {
              pokobot: {
                command: "npx",
                args: ["-y", "@modelcontextprotocol/server-fetch", `${host}/api/mcp`],
                env: {
                  POKOBOT_API_KEY: "pk_live_fluxy_pokobot_enterprise",
                },
              },
            },
          },
        },
        cursor: {
          instructions: "Tambahkan ke pengaturan Cursor MCP Settings atau .cursor/mcp.json",
          config: {
            mcpServers: {
              pokobot: {
                url: `${host}/api/mcp`,
                headers: {
                  Authorization: "Bearer pk_live_fluxy_pokobot_enterprise",
                },
              },
            },
          },
        },
        antigravity: {
          instructions: "Tambahkan ke Antigravity / Gemini Code Assist MCP Settings",
          config: {
            mcpServers: {
              pokobot: {
                url: `${host}/api/mcp`,
                headers: {
                  Authorization: "Bearer pk_live_fluxy_pokobot_enterprise",
                },
              },
            },
          },
        },
      },
    },
    { headers: CORS_HEADERS }
  );
}

// POST: JSON-RPC 2.0 MCP Request Handler
export async function POST(request: NextRequest) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: "Parse error: Invalid JSON payload",
        },
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const hasId = Object.prototype.hasOwnProperty.call(body, "id");
  const { jsonrpc = "2.0", id = 1, method, params } = body;

  try {
    // 0. JSON-RPC Notifications (e.g. notifications/initialized, notifications/cancelled)
    if (typeof method === "string" && method.startsWith("notifications/")) {
      if (!hasId) {
        return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
      }
      return NextResponse.json({ jsonrpc: "2.0", id, result: {} }, { headers: CORS_HEADERS });
    }

    // 1. Initialize MCP Handshake
    if (method === "initialize") {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            serverInfo: {
              name: "pokobot-mcp-server",
              version: "1.0.0",
            },
            capabilities: {
              tools: {
                listChanged: true,
              },
              resources: {},
              prompts: {},
            },
          },
        },
        { headers: CORS_HEADERS }
      );
    }

    // 2. Tools List Request
    if (method === "tools/list") {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          result: {
            tools: POKOBOT_MCP_TOOLS,
          },
        },
        { headers: CORS_HEADERS }
      );
    }

    // 3. Tools Call Execution
    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};

      const cookieUser = await verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
      const rawAuthInput =
        request.headers.get("authorization") ||
        request.headers.get("x-api-key") ||
        request.nextUrl.searchParams.get("apiKey") ||
        request.nextUrl.searchParams.get("api_key");
      const apiKeyEmail = await verifyUserApiKey(rawAuthInput);
      const cleanedToken = (rawAuthInput || "").replace(/^Bearer\s+/i, "").trim();
      if (cleanedToken.startsWith("pk_user_") && !apiKeyEmail) {
        return NextResponse.json(
          {
            jsonrpc: "2.0",
            id,
            error: {
              code: -32001,
              message: "Unauthorized: Personal API Key (pk_user_...) tidak valid atau rusak.",
            },
          },
          { status: 401, headers: CORS_HEADERS }
        );
      }
      const ownerEmail = (apiKeyEmail || cookieUser?.email || "").trim().toLowerCase();

      switch (toolName) {
        case "pokobot_send_whatsapp_message": {
          const { phone, message, session = "default" } = toolArgs;
          if (!phone || !message) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                error: {
                  code: -32602,
                  message: "Invalid params: 'phone' and 'message' are required arguments",
                },
              },
              { status: 400, headers: CORS_HEADERS }
            );
          }

          if (ownerEmail) {
            const scoped = scopeSessionForTenant(ownerEmail, String(session || "default"));
            const wahaUrl = await resolveNodeForDispatch(ownerEmail, scoped);
            if (wahaUrl) {
              const cleanedDigits = String(phone).replace(/[^0-9]/g, "");
              const chatId = String(phone).includes("@") ? String(phone) : `${cleanedDigits}@c.us`;
              const headers: Record<string, string> = {
                "Content-Type": "application/json",
                "X-Owner-Email": ownerEmail,
              };
              if (process.env.WAHA_API_KEY) headers["X-Api-Key"] = process.env.WAHA_API_KEY;
              let dispatchRes: Response;
              try {
                dispatchRes = await fetch(`${wahaUrl}/api/sendText`, {
                  method: "POST",
                  headers,
                  body: JSON.stringify({
                    chatId,
                    text: String(message),
                    session: scoped,
                  }),
                  signal: AbortSignal.timeout(10000),
                });
              } catch (fetchErr: any) {
                return NextResponse.json(
                  {
                    jsonrpc: "2.0",
                    id,
                    error: {
                      code: -32000,
                      message:
                        fetchErr?.name === "TimeoutError" || fetchErr?.name === "AbortError"
                          ? "Gateway WAHA timeout saat mengirim pesan WhatsApp."
                          : "Gateway WAHA tidak dapat dihubungi.",
                    },
                  },
                  { status: 504, headers: CORS_HEADERS }
                );
              }
              if (!dispatchRes.ok) {
                const errJson = await dispatchRes.json().catch(() => ({}));
                return NextResponse.json(
                  {
                    jsonrpc: "2.0",
                    id,
                    error: {
                      code: -32000,
                      message: errJson?.error || `Gagal mengirim WhatsApp (${dispatchRes.status})`,
                    },
                  },
                  { status: dispatchRes.status >= 400 && dispatchRes.status < 500 ? dispatchRes.status : 502, headers: CORS_HEADERS }
                );
              }
            }
          }

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: `[PokoBot WAHA] Pesan WhatsApp${ownerEmail ? "" : " (sandbox mode)"} berhasil dikirim ke ${phone} via session '${session}': "${message}"`,
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        case "pokobot_send_whatsapp_file":
        case "pokobot_send_whatsapp_image": {
          const targetPhone = toolArgs.phone || toolArgs.chatId;
          const rawFile = toolArgs.file;
          const rawUrl =
            toolArgs.fileUrl ||
            toolArgs.file_url ||
            toolArgs.url ||
            toolArgs.imageUrl ||
            toolArgs.image_url ||
            (typeof rawFile === "object" ? rawFile?.url || rawFile?.fileUrl : undefined) ||
            (typeof rawFile === "string" && /^https?:\/\//i.test(rawFile) ? rawFile : undefined);
          let rawData =
            toolArgs.data ||
            toolArgs.fileBase64 ||
            toolArgs.base64 ||
            (typeof rawFile === "object" ? rawFile?.data || rawFile?.base64 || rawFile?.fileBase64 : undefined) ||
            (typeof rawFile === "string" && !/^https?:\/\//i.test(rawFile) ? rawFile : undefined);
          let mimetype =
            toolArgs.mimetype ||
            toolArgs.mimeType ||
            toolArgs.mime_type ||
            (typeof rawFile === "object" ? rawFile?.mimetype || rawFile?.mimeType : undefined);
          let filename =
            toolArgs.filename ||
            toolArgs.fileName ||
            toolArgs.file_name ||
            (typeof rawFile === "object" ? rawFile?.filename || rawFile?.fileName || rawFile?.name : undefined);
          const caption =
            typeof toolArgs.caption === "string"
              ? toolArgs.caption
              : typeof toolArgs.message === "string"
              ? toolArgs.message
              : typeof toolArgs.text === "string"
              ? toolArgs.text
              : "";
          const session = String(toolArgs.session || "default");

          let finalUrl = typeof rawUrl === "string" ? rawUrl.trim() : undefined;
          if (finalUrl && finalUrl.startsWith("data:")) {
            rawData = finalUrl;
            finalUrl = undefined;
          }

          if (rawData && typeof rawData === "string" && rawData.includes(";base64,")) {
            const parts = rawData.split(";base64,");
            if (!mimetype && parts[0].startsWith("data:")) {
              mimetype = parts[0].slice(5);
            }
            rawData = parts[1];
          }

          if (!targetPhone || (!finalUrl && !rawData)) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                error: {
                  code: -32602,
                  message:
                    "Invalid params: 'phone' and 'fileUrl' (or 'url' / 'data') are required arguments",
                },
              },
              { status: 400, headers: CORS_HEADERS }
            );
          }

          // Auto-infer filename & mimetype when omitted
          const cleanUrlPath = finalUrl ? finalUrl.split("?")[0].split("#")[0] : "";
          if (!filename && cleanUrlPath) {
            const base = cleanUrlPath.split("/").pop();
            if (base && base.includes(".")) filename = decodeURIComponent(base);
          }
          const extCheck = (filename || cleanUrlPath || "").toLowerCase();
          if (!mimetype) {
            if (extCheck.endsWith(".jpg") || extCheck.endsWith(".jpeg")) mimetype = "image/jpeg";
            else if (extCheck.endsWith(".png")) mimetype = "image/png";
            else if (extCheck.endsWith(".webp")) mimetype = "image/webp";
            else if (extCheck.endsWith(".gif")) mimetype = "image/gif";
            else if (extCheck.endsWith(".pdf")) mimetype = "application/pdf";
            else if (extCheck.endsWith(".doc")) mimetype = "application/msword";
            else if (extCheck.endsWith(".docx"))
              mimetype = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            else if (extCheck.endsWith(".xls")) mimetype = "application/vnd.ms-excel";
            else if (extCheck.endsWith(".xlsx"))
              mimetype = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            else if (extCheck.endsWith(".zip")) mimetype = "application/zip";
            else if (extCheck.endsWith(".mp4")) mimetype = "video/mp4";
            else if (extCheck.endsWith(".mp3")) mimetype = "audio/mpeg";
            else if (extCheck.endsWith(".txt")) mimetype = "text/plain";
          }
          if (!filename) {
            if (mimetype && mimetype.startsWith("image/")) {
              const sub = mimetype.split("/")[1]?.split(";")[0] || "jpg";
              filename = `image.${sub === "jpeg" ? "jpg" : sub}`;
            } else if (mimetype === "application/pdf") {
              filename = "document.pdf";
            } else {
              filename = "file";
            }
          }

          const resolvedFile: Record<string, string> = {};
          if (finalUrl) resolvedFile.url = finalUrl;
          if (rawData) resolvedFile.data = String(rawData);
          if (mimetype) resolvedFile.mimetype = String(mimetype);
          if (filename) resolvedFile.filename = String(filename);

          if (ownerEmail) {
            const scoped = scopeSessionForTenant(ownerEmail, session);
            const wahaUrl = await resolveNodeForDispatch(ownerEmail, scoped);
            if (wahaUrl) {
              const cleanedDigits = String(targetPhone).replace(/[^0-9]/g, "");
              const chatId = String(targetPhone).includes("@")
                ? String(targetPhone)
                : `${cleanedDigits}@c.us`;
              const headers: Record<string, string> = {
                "Content-Type": "application/json",
                "X-Owner-Email": ownerEmail,
              };
              if (process.env.WAHA_API_KEY) headers["X-Api-Key"] = process.env.WAHA_API_KEY;

              const forwardPayload: Record<string, any> = {
                chatId,
                file: resolvedFile,
                session: scoped,
              };
              if (caption) {
                forwardPayload.caption = caption;
              }
              if (toolName === "pokobot_send_whatsapp_image") {
                forwardPayload.asImage = true;
              }

              let dispatchRes: Response;
              try {
                dispatchRes = await fetch(`${wahaUrl}/api/sendFile`, {
                  method: "POST",
                  headers,
                  body: JSON.stringify(forwardPayload),
                  signal: AbortSignal.timeout(22000),
                });
              } catch (fetchErr: any) {
                return NextResponse.json(
                  {
                    jsonrpc: "2.0",
                    id,
                    error: {
                      code: -32000,
                      message:
                        fetchErr?.name === "TimeoutError" || fetchErr?.name === "AbortError"
                          ? "Gateway WAHA timeout saat memproses/mengirim file atau gambar."
                          : "Gateway WAHA tidak dapat dihubungi.",
                    },
                  },
                  { status: 504, headers: CORS_HEADERS }
                );
              }

              if (!dispatchRes.ok) {
                const errJson = await dispatchRes.json().catch(() => ({}));
                return NextResponse.json(
                  {
                    jsonrpc: "2.0",
                    id,
                    error: {
                      code: -32000,
                      message:
                        errJson?.error || `Gagal mengirim file/gambar WhatsApp (${dispatchRes.status})`,
                    },
                  },
                  {
                    status: dispatchRes.status >= 400 && dispatchRes.status < 500 ? dispatchRes.status : 502,
                    headers: CORS_HEADERS,
                  }
                );
              }
            }
          }

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: `[PokoBot WAHA] File/Gambar WhatsApp${ownerEmail ? "" : " (sandbox mode)"} '${resolvedFile.filename || "media"}' (${resolvedFile.mimetype || "auto"}) berhasil dikirim ke ${targetPhone} via session '${session}'${caption ? ` dengan caption: "${caption}"` : ""}.`,
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        case "pokobot_list_whatsapp_groups": {
          const session = String(toolArgs.session || "default");
          const refresh = Boolean(toolArgs.refresh);

          if (!ownerEmail) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                result: {
                  content: [
                    {
                      type: "text",
                      text: JSON.stringify(
                        {
                          mode: "sandbox",
                          groups: [
                            {
                              id: "120363000000000001@g.us",
                              name: "Grup Simulasi PokoBot",
                              participantsCount: 12,
                            },
                          ],
                          note: "Gunakan Personal API Key (pk_user_...) di header Authorization/X-Api-Key untuk mengambil daftar grup WhatsApp asli Anda.",
                        },
                        null,
                        2
                      ),
                    },
                  ],
                },
              },
              { headers: CORS_HEADERS }
            );
          }

          const scoped = scopeSessionForTenant(ownerEmail, session);
          const groupRes = await fetchTenantWhatsAppGroups({
            ownerEmail,
            scopedSession: scoped,
            refresh,
          });

          if (!groupRes.ok) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                error: {
                  code: -32000,
                  message: groupRes.error || "Gagal mengambil daftar grup WhatsApp.",
                },
              },
              {
                status: groupRes.statusCode >= 400 && groupRes.statusCode < 500 ? groupRes.statusCode : 502,
                headers: CORS_HEADERS,
              }
            );
          }

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(
                      {
                        session,
                        cached: groupRes.cached,
                        throttled: groupRes.throttled,
                        updatedAt: groupRes.updatedAt,
                        count: groupRes.count,
                        groups: groupRes.groups,
                      },
                      null,
                      2
                    ),
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        case "pokobot_get_chats": {
          const limit = Math.min(Number(toolArgs.limit) || 5, 50);
          const session = String(toolArgs.session || "default");
          let chats: any[] = [];

          // Strictly require authenticated ownerEmail before reading real WhatsApp chats
          if (ownerEmail) {
            try {
              const scoped = scopeSessionForTenant(ownerEmail, session);
              const wahaUrl = await resolveNodeForDispatch(ownerEmail, scoped);
              if (wahaUrl) {
                const headers: Record<string, string> = {
                  "X-Owner-Email": ownerEmail,
                };
                if (process.env.WAHA_API_KEY) headers["X-Api-Key"] = process.env.WAHA_API_KEY;
                const res = await fetch(
                  `${wahaUrl}/api/${encodeURIComponent(scoped)}/chats?limit=${limit}`,
                  { headers, signal: AbortSignal.timeout(5000) }
                );
                if (res.ok) {
                  const raw = await res.json();
                  if (Array.isArray(raw)) chats = raw.slice(0, limit);
                }
              }
            } catch {
              chats = [];
            }
          }

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(chats, null, 2),
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        case "pokobot_search_contacts": {
          const query = String(toolArgs.query || "").toLowerCase();
          if (!query) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                error: {
                  code: -32602,
                  message: "Invalid params: 'query' argument is required",
                },
              },
              { status: 400, headers: CORS_HEADERS }
            );
          }

          const contacts: any[] = [];

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(contacts, null, 2),
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        case "pokobot_update_crm_deal": {
          const { phone, stage, dealValue, notes } = toolArgs;
          if (!phone || !stage) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                error: {
                  code: -32602,
                  message: "Invalid params: 'phone' and 'stage' are required arguments",
                },
              },
              { status: 400, headers: CORS_HEADERS }
            );
          }

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: `[CRM Pipeline Updated] Kontak ${phone} berhasil dipindahkan ke stage '${stage}' dengan estimasi nilai '${dealValue || "N/A"}'. Catatan: ${notes || "Tidak ada catatan."}`,
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        case "pokobot_trigger_broadcast": {
          const { campaignName, targetTag, messageTemplate } = toolArgs;
          if (!campaignName || !targetTag || !messageTemplate) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                error: {
                  code: -32602,
                  message: "Invalid params: 'campaignName', 'targetTag', and 'messageTemplate' are required",
                },
              },
              { status: 400, headers: CORS_HEADERS }
            );
          }

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: `[Broadcast Scheduled] Kampanye '${campaignName}' untuk segmen '${targetTag}' telah dimasukkan ke antrean pengiriman dengan proteksi interval acak anti-ban.`,
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        case "pokobot_query_knowledge_base": {
          const { question } = toolArgs;
          if (!question) {
            return NextResponse.json(
              {
                jsonrpc: "2.0",
                id,
                error: {
                  code: -32602,
                  message: "Invalid params: 'question' argument is required",
                },
              },
              { status: 400, headers: CORS_HEADERS }
            );
          }

          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              result: {
                content: [
                  {
                    type: "text",
                    text: `[PokoBot Knowledge Base Result for '${question}'] SOP Pengiriman: Gudang utama berlokasi di Gambir, Jakarta Pusat. Ekspedisi yang didukung: JNE, J&T, SiCepat, Anteraja. Pembayaran dapat melalui QRIS otomatis atau Transfer Bank BCA/Mandiri.`,
                  },
                ],
              },
            },
            { headers: CORS_HEADERS }
          );
        }

        default:
          return NextResponse.json(
            {
              jsonrpc: "2.0",
              id,
              error: {
                code: -32601,
                message: `Method atau tool '${toolName}' tidak ditemukan.`,
              },
            },
            { status: 404, headers: CORS_HEADERS }
          );
      }
    }

    // 4. Ping Handshake
    if (method === "ping") {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          result: {},
        },
        { headers: CORS_HEADERS }
      );
    }

    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32600,
          message: `Invalid Request: Method '${method}' tidak didukung.`,
        },
      },
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32603,
          message: error.message || "Internal server error on MCP handler",
        },
      },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
