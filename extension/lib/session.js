export const CHATGPT_ORIGIN = "https://chatgpt.com";
export const CHATGPT_COOKIE_URL = "https://chatgpt.com/";
export const SESSION_COOKIE_NAME = "__Secure-next-auth.session-token";
export const DEVICE_ID_COOKIE_NAME = "oai-did";
export const DEFAULT_CHUNK_SIZE = 3800;

/**
 * Split a session token into one cookie or NextAuth chunked cookies (.0, .1, ...)
 * so each cookie stays well under the browser 4096-byte limit.
 */
export function splitSessionToken(token, maxChunkSize = DEFAULT_CHUNK_SIZE) {
  const clean = typeof token === "string" ? token.trim() : "";
  if (!clean) {
    throw new Error("sessionToken 不能为空");
  }
  if (clean.length <= maxChunkSize) {
    return [{ name: SESSION_COOKIE_NAME, value: clean }];
  }
  const chunks = [];
  for (let offset = 0, index = 0; offset < clean.length; offset += maxChunkSize, index += 1) {
    chunks.push({
      name: `${SESSION_COOKIE_NAME}.${index}`,
      value: clean.slice(offset, offset + maxChunkSize),
    });
  }
  return chunks;
}

/**
 * Reconstruct the full session token from browser cookies (single or chunked .0/.1/...).
 * Deduplicates by cookie name (preferring host-only chatgpt.com) so domain + host cookies never double-concat.
 */
export function joinSessionCookies(cookies) {
  if (!Array.isArray(cookies)) return null;
  const rank = (c) => (c?.hostOnly || c?.domain === "chatgpt.com" ? 0 : 1);
  const direct = cookies
    .filter((c) => c?.name === SESSION_COOKIE_NAME && typeof c.value === "string" && c.value)
    .sort((a, b) => rank(a) - rank(b))[0];
  if (direct) return direct.value;

  const prefix = `${SESSION_COOKIE_NAME}.`;
  const byIndex = new Map();
  for (const c of cookies) {
    if (typeof c?.name !== "string" || !c.name.startsWith(prefix)) continue;
    const suffix = c.name.slice(prefix.length);
    if (!/^\d+$/.test(suffix)) continue;
    const index = Number(suffix);
    const existing = byIndex.get(index);
    if (!existing || rank(c) < existing.rank) {
      byIndex.set(index, { index, value: String(c.value ?? ""), rank: rank(c) });
    }
  }

  if (byIndex.size === 0) return null;
  return [...byIndex.values()]
    .sort((a, b) => a.index - b.index)
    .map((p) => p.value)
    .join("");
}

/**
 * Check whether a cookie name is a ChatGPT session token cookie (direct or chunked).
 */
export function isSessionCookieName(name) {
  if (name === SESSION_COOKIE_NAME) return true;
  const prefix = `${SESSION_COOKIE_NAME}.`;
  return typeof name === "string" && name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length));
}

function parseExpirationDate(expires) {
  const fallback = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
  if (!expires) return fallback;
  const ms = typeof expires === "number" ? (expires > 1e12 ? expires : expires * 1000) : Date.parse(String(expires));
  if (!Number.isFinite(ms) || ms <= Date.now()) return fallback;
  return Math.floor(ms / 1000);
}

/**
 * Parse user input into normalized login payload.
 * Supports:
 * 1) Full ChatGPT / AutoPup session JSON (with sessionToken)
 * 2) Cookie array JSON (e.g. Cookie-Editor export)
 * 3) Raw sessionToken string
 */
export function parseSessionInput(rawInput) {
  const text = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!text) {
    throw new Error("请先粘贴 Session JSON 或选择本地 JSON 文件");
  }

  if (text.startsWith("{") || text.startsWith("[")) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("JSON 格式无效，请检查内容是否完整");
    }

    if (Array.isArray(parsed)) {
      const sessionToken = joinSessionCookies(parsed);
      if (!sessionToken) {
        throw new Error(`Cookie 数组中未找到 ${SESSION_COOKIE_NAME}`);
      }
      const deviceCookie = parsed.find((c) => c?.name === DEVICE_ID_COOKIE_NAME && typeof c.value === "string");
      return {
        source: "cookies",
        sessionToken,
        deviceId: deviceCookie?.value?.trim() || null,
        email: null,
        planType: null,
        accountId: null,
        expires: null,
        expirationDate: parseExpirationDate(null),
      };
    }

    if (parsed && typeof parsed === "object") {
      const sessionToken =
        typeof parsed.sessionToken === "string" && parsed.sessionToken.trim()
          ? parsed.sessionToken.trim()
          : Array.isArray(parsed.cookies)
            ? joinSessionCookies(parsed.cookies)
            : null;

      if (!sessionToken) {
        if (typeof parsed.accessToken === "string" && parsed.accessToken.trim()) {
          throw new Error(
            "该 JSON 仅包含 accessToken，缺少 sessionToken（__Secure-next-auth.session-token Cookie），无法直接用于浏览器网页登录",
          );
        }
        throw new Error("JSON 中未找到 sessionToken 字段");
      }

      const deviceId =
        (typeof parsed.statsigContext?.deviceId === "string" && parsed.statsigContext.deviceId.trim()) ||
        (typeof parsed.deviceId === "string" && parsed.deviceId.trim()) ||
        null;

      return {
        source: "session_json",
        sessionToken,
        deviceId,
        email: typeof parsed.user?.email === "string" ? parsed.user.email : null,
        planType: typeof parsed.account?.planType === "string" ? parsed.account.planType : null,
        accountId: typeof parsed.account?.id === "string" ? parsed.account.id : null,
        expires: typeof parsed.expires === "string" ? parsed.expires : null,
        expirationDate: parseExpirationDate(parsed.expires),
      };
    }
  }

  if (text.length < 20 || /\s/.test(text)) {
    throw new Error("输入不是有效的 JSON，也不像合法的 sessionToken");
  }

  return {
    source: "raw_token",
    sessionToken: text,
    deviceId: null,
    email: null,
    planType: null,
    accountId: null,
    expires: null,
    expirationDate: parseExpirationDate(null),
  };
}
