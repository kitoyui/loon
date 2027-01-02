// 签到结果上报：把手机本地保存的签到结果同步到主人自己的秘密 Gist。
// 令牌只保存在手机 Loon 本地（插件设置），不进仓库、不发给第三方。
// 签到脚本只写本地结果（signin_result_*），本脚本负责同步，失败不影响签到。

const TOKEN_KEY = "signin_report_token";
const GIST_ID_KEY = "signin_report_gist_id";
const PLATFORMS = ["yadea", "aliyun1", "aliyun2", "cfmoto"];

function notify(title, body) {
  $notification.post("签到上报", title, body);
}

function readJSON(key) {
  try {
    const raw = $persistentStore.read(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function getToken() {
  let token = "";
  if (typeof $argument === "object" && $argument !== null && $argument.githubToken) {
    token = String($argument.githubToken).trim();
    if (token) $persistentStore.write(token, TOKEN_KEY);
  }
  if (!token) token = ($persistentStore.read(TOKEN_KEY) || "").trim();
  return token;
}

function request(method, url, token, body, callback) {
  const options = {
    url: url,
    headers: {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Loon-Signin-Report",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body),
    timeout: 30000
  };
  const handler = (error, response, data) => {
    let json = null;
    try { json = data ? JSON.parse(data) : null; } catch (e) {}
    callback(error, response ? response.status : 0, json);
  };
  const fn = $httpClient[method.toLowerCase()];
  if (typeof fn === "function") {
    fn(options, handler);
  } else {
    options.headers["X-HTTP-Method-Override"] = method;
    $httpClient.post(options, handler);
  }
}

function main() {
  const token = getToken();
  if (!token) {
    let debug = "参数类型 " + typeof $argument;
    if (typeof $argument === "object" && $argument !== null) {
      debug += "，参数名 " + (Object.keys($argument).join("/") || "无");
    } else if (typeof $argument === "string") {
      debug += "，长度 " + $argument.length;
    }
    notify("还没填令牌", "请在「签到上报」插件设置里粘贴 GitHub gist 专用令牌（" + debug + "）");
    $done();
    return;
  }

  const reports = {};
  for (const p of PLATFORMS) {
    const r = readJSON("signin_result_" + p);
    if (r) reports[p] = r;
  }
  const payload = {
    v: 1,
    updated_at: new Date().toISOString(),
    reports: reports
  };
  const files = {
    "signin-report.json": { content: JSON.stringify(payload, null, 2) }
  };
  const gistId = ($persistentStore.read(GIST_ID_KEY) || "").trim();

  const create = () => {
    request("POST", "https://api.github.com/gists", token, {
      description: "蓝莓签到积分上报（秘密）",
      public: false,
      files: files
    }, (error, status, json) => {
      if (!error && (status === 200 || status === 201) && json && json.id) {
        console.log("签到上报通道已建好，Gist " + json.id);
        $persistentStore.write(json.id, GIST_ID_KEY);
        notify("上报通道已建好", "Gist 编号：" + json.id + "，把这个编号告诉蓝莓");
      } else {
        notify("创建 Gist 失败", "状态 " + status + (error ? "，" + error : "") + "，请检查令牌是否只有 gist 权限且未过期");
      }
      $done();
    });
  };

  if (!gistId) {
    create();
    return;
  }
  request("PATCH", "https://api.github.com/gists/" + gistId, token, { files: files },
    (error, status, json) => {
      if (!error && status === 200) {
        console.log("签到上报同步成功，Gist " + gistId + "，平台：" + (Object.keys(reports).join(",") || "暂无"));
        if (!$persistentStore.read("signin_report_id_notified")) {
          $persistentStore.write("1", "signin_report_id_notified");
          notify("上报通道已建好", "Gist 编号：" + gistId + "，把这个编号告诉蓝莓");
        }
      } else if (status === 404) {
        create();
        return;
      } else {
        console.log("签到上报同步失败，状态 " + status + (error ? "，" + error : ""));
        notify("上报同步失败", "状态 " + status + (error ? "，" + error : "") + "，下次定时会自动重试，签到不受影响");
      }
      $done();
    });
}

main();
