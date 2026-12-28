/**
 * desktop-view.mjs - 桌面端会话列表视图偏好（排序）的 Host 侧缓存。
 *
 * 桌面端的「手动排序」只存在渲染器的 localStorage（`dsh.workspace.view.v5`），
 * Host 接口拿不到。插件的客户端模块在 DSH 页面里轮询这个 key，通过同源
 * `POST /dsh-remote/view` 把它送到这里；手机端 `GET /v1/sessions` 再读走，
 * 于是 App 能按电脑端的手动顺序显示。
 *
 * 只保存排序需要的字段（orderBy + sessionOrderByAccount）。数据来自本机
 * 受信任的 DSH 页面，但仍然做形状/大小校验，避免坏数据或异常大的对象
 * 被写进插件目录、也避免原型污染。
 */
import { readJson, writeJsonAtomic } from "./atomic.mjs";

/** 最多保留多少个 account（工作区 / 未分组 / 单列表）。 */
const MAX_ACCOUNTS = 2048;
/** 一个 account 最多保留多少个会话 id。 */
const MAX_IDS_PER_ACCOUNT = 5000;
/** 所有 account 加起来最多保留多少个 id。 */
const MAX_TOTAL_IDS = 50000;
/** 单个 id / key 的最大长度。 */
const MAX_TEXT = 256;

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * @param {unknown} raw
 * @returns {{orderBy: "manual" | "updated", sessionOrderByAccount: Record<string, string[]>} | null}
 */
export function normalizeDesktopView(raw) {
  if (!isRecord(raw)) return null;
  const orderBy = raw.orderBy === "manual" ? "manual" : "updated";
  const source = isRecord(raw.sessionOrderByAccount) ? raw.sessionOrderByAccount : {};
  /** @type {Record<string, string[]>} */
  const sessionOrderByAccount = {};
  let accounts = 0;
  let total = 0;
  for (const [key, value] of Object.entries(source)) {
    if (accounts >= MAX_ACCOUNTS || total >= MAX_TOTAL_IDS) break;
    if (typeof key !== "string" || key.length > MAX_TEXT || UNSAFE_KEYS.has(key)) continue;
    if (!Array.isArray(value)) continue;
    const ids = [];
    const seen = new Set();
    for (const id of value) {
      if (typeof id !== "string" || id.length === 0 || id.length > MAX_TEXT || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
      if (ids.length >= MAX_IDS_PER_ACCOUNT || total + ids.length >= MAX_TOTAL_IDS) break;
    }
    sessionOrderByAccount[key] = ids;
    accounts += 1;
    total += ids.length;
  }
  return { orderBy, sessionOrderByAccount };
}

/**
 * @param {{filePath: string, logger?: {warn?: Function}, now?: () => number}} options
 */
export function createDesktopViewStore(options) {
  const { filePath, logger } = options;
  const now = options.now ?? Date.now;
  /** @type {{orderBy: "manual" | "updated", sessionOrderByAccount: Record<string, string[]>, updatedAt: number} | null} */
  let current = null;
  let writeChain = Promise.resolve();

  return {
    async load() {
      try {
        const { value } = await readJson(filePath, null, { now });
        const normalized = normalizeDesktopView(value);
        if (normalized !== null) {
          current = {
            ...normalized,
            updatedAt: isRecord(value) && typeof value.updatedAt === "number" ? value.updatedAt : 0,
          };
        }
      } catch (error) {
        logger?.warn?.("dsh remote: could not read the desktop view: " + (error?.message ?? error));
      }
      return current;
    },

    /** @param {unknown} raw */
    set(raw) {
      const normalized = normalizeDesktopView(raw);
      if (normalized === null) return null;
      const snapshot = { ...normalized, updatedAt: now() };
      current = snapshot;
      writeChain = writeChain
        .then(() => writeJsonAtomic(filePath, snapshot))
        .catch((error) => {
          logger?.warn?.("dsh remote: could not persist the desktop view: " + (error?.message ?? error));
        });
      return snapshot;
    },

    snapshot() {
      return current;
    }
  };
}
