import {
  CHATGPT_COOKIE_URL,
  CHATGPT_ORIGIN,
  DEVICE_ID_COOKIE_NAME,
  isSessionCookieName,
  joinSessionCookies,
  parseSessionInput,
  splitSessionToken,
} from "./lib/session.js";

const $ = (id) => document.getElementById(id);

const statusCard = $("statusCard");
const loginBtnLabel = $("loginBtnLabel");
const statusBadgeText = $("statusBadgeText");
const themeBtn = $("themeBtn");
const themeIcon = $("themeIcon");
const statusAccount = $("statusAccount");
const statusMeta = $("statusMeta");
const refreshBtn = $("refreshBtn");
const logoutBtn = $("logoutBtn");

const tabImport = $("tabImport");
const tabExport = $("tabExport");
const panelImport = $("panelImport");
const panelExport = $("panelExport");

const fileInput = $("fileInput");
const clearInputBtn = $("clearInputBtn");
const sessionInput = $("sessionInput");
const syncDeviceId = $("syncDeviceId");
const previewBox = $("previewBox");
const importAlert = $("importAlert");
const loginBtn = $("loginBtn");

const fetchExportBtn = $("fetchExportBtn");
const copyExportBtn = $("copyExportBtn");
const downloadExportBtn = $("downloadExportBtn");
const exportAlert = $("exportAlert");
const exportOutput = $("exportOutput");

let parsedCandidate = null;
let exportedPayload = null;

function setAlert(el, kind, message) {
  if (!message) {
    el.className = "alert hidden";
    el.textContent = "";
    return;
  }
  el.className = `alert ${kind === "success" ? "alert-success" : "alert-error"}`;
  el.textContent = message;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function switchTab(mode) {
  const isImport = mode === "import";
  tabImport.tabIndex = isImport ? 0 : -1;
  tabImport.setAttribute("aria-selected", String(isImport));
  tabExport.tabIndex = isImport ? -1 : 0;
  tabExport.setAttribute("aria-selected", String(!isImport));
  panelImport.classList.toggle("hidden", !isImport);
  panelExport.classList.toggle("hidden", isImport);
  if (!isImport && !exportOutput.value) {
    void loadCurrentSessionForExport();
  }
}

async function getChatGPTCookies() {
  return chrome.cookies.getAll({ domain: "chatgpt.com" });
}

function cookieUrl(cookie) {
  const host = String(cookie.domain || "chatgpt.com").replace(/^\./, "");
  const path = cookie.path || "/";
  return `https://${host}${path}`;
}

async function removeSessionCookies() {
  const cookies = await getChatGPTCookies();
  const targets = cookies.filter((c) => isSessionCookieName(c.name));
  await Promise.all(
    targets.map((c) =>
      chrome.cookies.remove({
        url: cookieUrl(c),
        name: c.name,
        storeId: c.storeId,
      }),
    ),
  );
  return targets.length;
}

async function fetchAuthSession() {
  const res = await fetch(`${CHATGPT_ORIGIN}/api/auth/session`, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

const formatCount = (n) => n.toLocaleString("en-US");

function setStatus(state, badge, title, meta) {
  statusCard.dataset.state = state;
  statusBadgeText.textContent = badge;
  statusAccount.textContent = title;
  statusAccount.title = title;
  statusMeta.textContent = meta;
  statusMeta.title = meta;
}

async function refreshStatus() {
  resetLogoutConfirm();
  statusCard.dataset.state = "loading";
  statusBadgeText.textContent = "检测中";
  try {
    const [cookies, session] = await Promise.all([
      getChatGPTCookies(),
      fetchAuthSession().catch(() => null),
    ]);
    const sessionNames = new Set(cookies.filter((c) => isSessionCookieName(c.name)).map((c) => c.name));
    const joined = joinSessionCookies(cookies);
    const cookieMeta = joined ? `Cookie ${sessionNames.size} 片，${formatCount(joined.length)} 字符` : "";
    const email = session?.user?.email;
    const plan = session?.account?.planType;
    logoutBtn.disabled = sessionNames.size === 0;

    if (email && session?.accessToken) {
      setStatus(
        "success",
        plan ? `已登录 ${String(plan).toUpperCase()}` : "已登录",
        email,
        cookieMeta || "已获取到网页登录态",
      );
    } else if (joined) {
      setStatus("warn", "待验证", "Cookie 已写入", cookieMeta);
    } else {
      setStatus("idle", "未登录", "尚无会话 Cookie", "导入会话数据后即可登录");
    }
  } catch (err) {
    logoutBtn.disabled = true;
    setStatus("error", "检测失败", "无法检查登录状态", err instanceof Error ? err.message : String(err));
  }
}

function updateImportPreview() {
  const raw = sessionInput.value;
  if (!raw.trim()) {
    fileInput.value = "";
    parsedCandidate = null;
    previewBox.classList.add("hidden");
    previewBox.innerHTML = "";
    setAlert(importAlert, null, "");
    loginBtn.disabled = true;
    return;
  }

  try {
    const parsed = parseSessionInput(raw);
    const chunks = splitSessionToken(parsed.sessionToken);
    parsedCandidate = { ...parsed, chunks };
    setAlert(importAlert, null, "");

    const rows = [
      ["账号", parsed.email || "未提供"],
      ["套餐", parsed.planType ? parsed.planType.toUpperCase() : "未知"],
      ["Cookie", `${formatCount(parsed.sessionToken.length)} 字符 → ${chunks.length} 片`],
      ["oai-did", parsed.deviceId ? `${parsed.deviceId.slice(0, 12)}…` : "无"],
    ];
    previewBox.innerHTML = rows
      .map(
        ([label, value]) =>
          `<div class="preview-row"><span class="preview-label">${escapeHtml(label)}</span><span class="preview-value">${escapeHtml(value)}</span></div>`,
      )
      .join("");
    previewBox.classList.remove("hidden");
    loginBtn.disabled = false;
  } catch (err) {
    parsedCandidate = null;
    previewBox.classList.add("hidden");
    previewBox.innerHTML = "";
    setAlert(importAlert, "error", err instanceof Error ? err.message : String(err));
    loginBtn.disabled = true;
  }
}

async function openOrReloadChatGPT() {
  const tabs = await chrome.tabs.query({ url: [`${CHATGPT_ORIGIN}/*`] });
  if (tabs.length > 0 && tabs[0].id != null) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.tabs.reload(tab.id, { bypassCache: true });
    return "reloaded";
  }
  await chrome.tabs.create({ url: `${CHATGPT_ORIGIN}/`, active: true });
  return "opened";
}

async function applyLogin() {
  if (!parsedCandidate) return;
  const idleLabel = loginBtnLabel.textContent;
  loginBtn.disabled = true;
  loginBtnLabel.textContent = "正在写入…";
  setAlert(importAlert, null, "");

  try {
    await removeSessionCookies();

    for (const chunk of parsedCandidate.chunks) {
      const saved = await chrome.cookies.set({
        url: CHATGPT_COOKIE_URL,
        name: chunk.name,
        value: chunk.value,
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        expirationDate: parsedCandidate.expirationDate,
      });
      if (!saved) {
        throw new Error(`写入 Cookie ${chunk.name} 失败`);
      }
    }

    if (syncDeviceId.checked && parsedCandidate.deviceId) {
      await chrome.cookies.set({
        url: CHATGPT_COOKIE_URL,
        name: DEVICE_ID_COOKIE_NAME,
        value: parsedCandidate.deviceId,
        path: "/",
        secure: true,
        sameSite: "lax",
        expirationDate: parsedCandidate.expirationDate,
      });
    }

    const action = await openOrReloadChatGPT();
    setAlert(
      importAlert,
      "success",
      `已写入 ${parsedCandidate.chunks.length} 片 Session Cookie，并${action === "reloaded" ? "刷新" : "打开"} chatgpt.com`,
    );
    await refreshStatus();
  } catch (err) {
    setAlert(importAlert, "error", `写入失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    loginBtnLabel.textContent = idleLabel;
    loginBtn.disabled = !parsedCandidate;
  }
}

async function loadCurrentSessionForExport() {
  setAlert(exportAlert, null, "");
  copyExportBtn.disabled = true;
  downloadExportBtn.disabled = true;
  exportOutput.value = "";
  exportedPayload = null;

  try {
    const [cookies, session] = await Promise.all([getChatGPTCookies(), fetchAuthSession()]);
    if (!session?.accessToken) {
      throw new Error("尚未登录 ChatGPT，请先登录再导出");
    }
    const sessionToken = joinSessionCookies(cookies);
    const deviceId = cookies.find((c) => c.name === DEVICE_ID_COOKIE_NAME)?.value || null;
    const merged = {
      ...session,
      ...(sessionToken ? { sessionToken } : {}),
      ...(deviceId
        ? { statsigContext: { ...(session.statsigContext ?? {}), deviceId } }
        : {}),
    };
    exportedPayload = merged;
    exportOutput.value = JSON.stringify(merged, null, 2);
    copyExportBtn.disabled = false;
    downloadExportBtn.disabled = false;
    setAlert(
      exportAlert,
      "success",
      sessionToken
        ? `已读取 ${merged.user?.email || "当前账号"}（含 sessionToken，${formatCount(sessionToken.length)} 字符）`
        : "已读取 Session，但未找到 sessionToken Cookie",
    );
  } catch (err) {
    setAlert(exportAlert, "error", err instanceof Error ? err.message : String(err));
  }
}

tabImport.addEventListener("click", () => switchTab("import"));
tabExport.addEventListener("click", () => switchTab("export"));

// Move focus only. Opening the export panel reveals sensitive data.
for (const tab of [tabImport, tabExport]) {
  tab.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { key } = event;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
    event.preventDefault();
    const other = tab === tabImport ? tabExport : tabImport;
    const target = key === "Home" ? tabImport : key === "End" ? tabExport : other;
    target.focus();
  });
}

sessionInput.addEventListener("input", updateImportPreview);

clearInputBtn.addEventListener("click", () => {
  sessionInput.value = "";
  updateImportPreview();
});

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    sessionInput.value = await file.text();
    updateImportPreview();
  } catch (err) {
    setAlert(importAlert, "error", `读取文件失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

loginBtn.addEventListener("click", () => void applyLogin());
refreshBtn.addEventListener("click", () => void refreshStatus());

// Clearing cookies signs the browser out, so the first click only arms the button.
const LOGOUT_CONFIRM_MS = 4000;
const LOGOUT_LABEL = "清除 Cookie";
let logoutConfirmTimer = null;

function resetLogoutConfirm() {
  clearTimeout(logoutConfirmTimer);
  logoutConfirmTimer = null;
  delete logoutBtn.dataset.confirm;
  logoutBtn.textContent = LOGOUT_LABEL;
}

logoutBtn.addEventListener("blur", resetLogoutConfirm);
logoutBtn.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && logoutBtn.dataset.confirm) {
    event.preventDefault();
    resetLogoutConfirm();
  }
});

logoutBtn.addEventListener("click", async () => {
  if (!logoutBtn.dataset.confirm) {
    logoutBtn.dataset.confirm = "true";
    logoutBtn.textContent = "确认清除？";
    logoutConfirmTimer = setTimeout(resetLogoutConfirm, LOGOUT_CONFIRM_MS);
    return;
  }
  resetLogoutConfirm();
  const removed = await removeSessionCookies();
  setAlert(importAlert, "success", removed > 0 ? `已清除 ${removed} 个 Session Cookie` : "当前没有可清除的 Session Cookie");
  await refreshStatus();
});

fetchExportBtn.addEventListener("click", () => void loadCurrentSessionForExport());

copyExportBtn.addEventListener("click", async () => {
  if (!exportOutput.value) return;
  try {
    await navigator.clipboard.writeText(exportOutput.value);
    setAlert(exportAlert, "success", "已复制到剪贴板");
  } catch (err) {
    setAlert(exportAlert, "error", `复制失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

downloadExportBtn.addEventListener("click", () => {
  if (!exportedPayload) return;
  const emailPrefix = (exportedPayload.user?.email || "chatgpt-session").split("@")[0].replace(/[^a-zA-Z0-9._-]/g, "_");
  const blob = new Blob([JSON.stringify(exportedPayload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${emailPrefix}-session.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

const THEME_STORAGE_KEY = "chatgpt_session_helper_theme";
const MOON_SVG = '<path d="M15.4 11.7A6 6 0 0 1 8.3 4.6a6 6 0 1 0 7.1 7.1Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
const SUN_SVG = '<circle cx="10" cy="10" r="3.2" stroke="currentColor" stroke-width="1.6"/><path d="M10 2.5v1.8M10 15.7v1.8M2.5 10h1.8M15.7 10h1.8M4.7 4.7l1.3 1.3M14 14l1.3 1.3M15.3 4.7L14 6M6 14l-1.3 1.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>';

function applyTheme(theme) {
  const mode = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = mode;
  themeIcon.innerHTML = mode === "dark" ? SUN_SVG : MOON_SVG;
  themeBtn.title = mode === "dark" ? "切换为浅色模式" : "切换为深色模式";
  themeBtn.setAttribute("aria-label", themeBtn.title);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

themeBtn.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
});

applyTheme((() => {
  const systemTheme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) || systemTheme;
  } catch {
    return systemTheme;
  }
})());

void refreshStatus();
