const API_BASE = "https://api.xiaoheihe.cn";
const DATA_BASE = "https://data.xiaoheihe.cn";
const HKEY_API = process.env.heybox_hkey_api || "https://hkey.qcciii.com/hkey";

// 超时与重试
//
// 原来固定 15 秒、不重试，遇到网络抖动就会整批任务失败
// （历史上出现过三个分享任务同时 Timeout awaiting 'request' for 15000ms）。
// 现在默认 25 秒，并允许用环境变量覆盖：
//   heybox_timeout_ms=30000
//   heybox_retries=3
function readPositiveInt(value, fallback) {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const DEFAULT_TIMEOUT_MS = readPositiveInt(process.env.heybox_timeout_ms, 25000);
// 只作用于幂等请求（GET/HEAD/OPTIONS），POST 上报不会重试，避免重复提交
const DEFAULT_RETRIES = readPositiveInt(process.env.heybox_retries, 2);

const APP_UA =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/41.0.2272.118 Safari/537.36 ApiMaxJia/1.0";
const APP_REFERER = "http://api.maxjia.com/";

const WEB_VERSION = "999.0.4";
const WEB_UA =
  "Mozilla/5.0 (Linux; Android 16; 23113RKC6C Build/BP2A.250605.031.A3; wv) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.7499.192 Mobile Safari/537.36";

const APP_PROFILE = Object.freeze({
  os_type: "Android",
  x_os_type: "Android",
  x_client_type: "mobile",
  x_app: "heybox",
  time_zone: "Asia/Shanghai",
});

const WEB_PROFILE = Object.freeze({
  app: "heybox",
  os_type: "web",
  x_app: "heybox",
  x_client_type: "web",
  x_os_type: "Android",
  x_client_version: "1.3.393",
});

module.exports = {
  API_BASE,
  DATA_BASE,
  HKEY_API,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_RETRIES,
  APP_UA,
  APP_REFERER,
  WEB_VERSION,
  WEB_UA,
  APP_PROFILE,
  WEB_PROFILE,
  DATA_NAME: "heybox_ck",
  OK_STATE: "ok",
};
