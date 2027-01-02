// 雅迪智行自动签到（Loon）
// capture: 打开雅迪智行签到页时保存登录凭证到本机持久存储
// signin:  定时调用签到接口并通知结果
// 凭证只保存在手机 Loon 的 $persistentStore 中，不会上传到任何第三方。

const STORE_KEY = "yadea_signin_auth_v1";
const HOST = "https://tspapph5.yadeaiot.com.cn";
const SIGN_PATH = "/prod-wg/api/app/userappruleinfo/addsigninbyuseridNew";
const INFO_PATH = "/prod-wg/api/app/userappruleinfo/queryuserappruleinfobyuserid";
// 以下为雅迪 H5 页面公开 JS 中内置的网关参数（非个人凭证）
const GATEWAY_APP_ID = "cfb00038ddac4c9ebc85821694bbd3fa";
const GATEWAY_KEY = "RFC1J02e116b45a0";

function utf8Bytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(bytes);
}

function utf8String(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    if (b < 0x80) out += String.fromCharCode(b);
    else if ((b & 0xe0) === 0xc0) out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else if ((b & 0xf0) === 0xe0) out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else {
      const cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
      out += String.fromCharCode(0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff));
    }
  }
  return out;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64Encode(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : "=";
    out += i + 2 < bytes.length ? B64[c & 63] : "=";
  }
  return out;
}
function base64Decode(str) {
  const clean = str.replace(/[^A-Za-z0-9+/=]/g, "");
  const bytes = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]), b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === "=" ? 0 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === "=" ? 0 : B64.indexOf(clean[i + 3]);
    bytes.push((a << 2) | (b >> 4));
    if (clean[i + 2] !== "=") bytes.push(((b & 15) << 4) | (c >> 2));
    if (clean[i + 3] !== "=") bytes.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(bytes);
}

function aesEncryptText(text) {
  const r = $crypto.aes.encrypt(utf8Bytes(text), {
    mode: "ecb",
    key: utf8Bytes(GATEWAY_KEY),
    padding: "pkcs7"
  });
  return base64Encode(r.ciphertext);
}
function aesDecryptText(b64) {
  const plain = $crypto.aes.decrypt(base64Decode(b64), {
    mode: "ecb",
    key: utf8Bytes(GATEWAY_KEY),
    padding: "pkcs7"
  });
  return utf8String(plain);
}

function headerValue(headers, name) {
  if (!headers) return "";
  const lower = name.toLowerCase();
  for (const k in headers) if (k.toLowerCase() === lower) return headers[k] || "";
  return "";
}

function capture() {
  try {
    const auth = headerValue($request.headers, "authorization");
    const cookie = headerValue($request.headers, "cookie");
    const ua = headerValue($request.headers, "user-agent");
    let token = "";
    if (/^Bearer\s+/i.test(auth)) token = auth.replace(/^Bearer\s+/i, "").trim();
    if (!token && cookie) {
      const m = cookie.match(/(?:^|;\s*)H5-Token=([^;]+)/);
      if (m) token = decodeURIComponent(m[1]);
    }
    if (token && token.length > 10) {
      let old = null;
      try { old = JSON.parse($persistentStore.read(STORE_KEY) || "null"); } catch (e) {}
      const changed = !old || old.token !== token;
      $persistentStore.write(JSON.stringify({
        token: token,
        cookie: cookie || (old && old.cookie) || "",
        ua: ua || (old && old.ua) || "",
        updatedAt: Date.now()
      }), STORE_KEY);
      if (changed) $notification.post("雅迪智行自动签到", "凭证已保存", "之后每天会自动签到，无需再手动打开签到页");
    }
  } catch (e) {
    console.log("yadea capture error: " + e);
  }
  $done({});
}

function buildHeaders(auth, timestamp) {
  const sign = aesEncryptText("gatewayTimestamp=" + timestamp + "&json={}");
  const headers = {
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh-Hans;q=0.9",
    "Authorization": "Bearer " + auth.token,
    "Content-Type": "x-www-form-urlencoded;charset=utf-8",
    "gatewayAppId": GATEWAY_APP_ID,
    "gatewaySign": sign,
    "gatewayTimestamp": String(timestamp),
    "Origin": HOST,
    "Referer": HOST + "/",
    "User-Agent": auth.ua || "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
  };
  if (auth.cookie) headers["Cookie"] = auth.cookie;
  return headers;
}

function requestApi(auth, method, path, timestampOffset, callback) {
  const ts = Date.now() + (timestampOffset || 0);
  const options = {
    url: HOST + path,
    timeout: 15000,
    headers: buildHeaders(auth, ts),
    node: "DIRECT",
    "auto-cookie": false
  };
  const handler = function (error, response, data) {
    if (error) return callback("网络错误：" + error);
    try {
      const text = aesDecryptText(decodeURIComponent(String(data || "").trim()));
      callback(null, JSON.parse(text));
    } catch (e) {
      callback("响应解析失败（HTTP " + (response && response.status) + "）");
    }
  };
  if (method === "POST") $httpClient.post(options, handler);
  else $httpClient.get(options, handler);
}

function writeResult(status, points, streak, message) {
  try {
    const r = { v: 1, platform: "yadea", status: status, message: String(message || "").slice(0, 200), time: new Date().toISOString() };
    if (points !== undefined && points !== null && !isNaN(Number(points))) r.points = Number(points);
    if (streak !== undefined && streak !== null && !isNaN(Number(streak))) r.streak = Number(streak);
    $persistentStore.write(JSON.stringify(r), "signin_result_yadea");
  } catch (e) {}
}

function signin() {
  let auth = null;
  try { auth = JSON.parse($persistentStore.read(STORE_KEY) || "null"); } catch (e) {}
  if (!auth || !auth.token) {
    writeResult("failed", null, null, "还没有凭证，请打开雅迪智行进一次签到页");
    $notification.post("雅迪智行自动签到", "还没有凭证", "请先打开雅迪智行 App 进入每日签到页一次，插件会自动保存凭证");
    return $done();
  }
  const attempt = function (offset, retried) {
    requestApi(auth, "GET", SIGN_PATH, offset, function (err, result) {
      if (err) {
        writeResult("failed", null, null, err);
        $notification.post("雅迪智行自动签到", "签到失败", err);
        return $done();
      }
      // 服务器时间校准：code 405 时按返回的 timestamp 重试一次
      if (String(result.code) === "405" && result.timestamp && !retried) {
        return attempt(Number(result.timestamp) - Date.now(), true);
      }
      const ok = String(result.code) === "000000" && result.success;
      const finish = function (extra, points, streak) {
        const content = (result.msg || (ok ? "请求成功" : "未知结果")) + (extra ? "，" + extra : "");
        console.log("雅迪签到结果：" + content);
        writeResult(ok ? "success" : (/已签|重复/.test(content) ? "already" : "failed"), points, streak, content);
        $notification.post(
          "雅迪智行自动签到",
          ok ? "签到成功" : "签到结果",
          content
        );
        $done();
      };
      // 无论签到成功还是今天已签过，都再查一次积分信息，通知里带上当前积分
      requestApi(auth, "POST", INFO_PATH, offset, function (err2, info) {
        let extra = "";
        if (!err2 && info && info.data) {
          if (info.data.integral !== undefined) extra = "当前积分 " + info.data.integral;
          if (info.data.signinDay !== undefined) extra += (extra ? "，" : "") + "已连续签到 " + info.data.signinDay + " 天";
        }
        finish(extra, info && info.data ? info.data.integral : null, info && info.data ? info.data.signinDay : null);
      });
    });
  };
  attempt(0, false);
}

const mode = typeof $argument === "string" ? $argument : "";
if (mode === "capture" || (typeof $request !== "undefined" && $request && $request.url)) capture();
else signin();
