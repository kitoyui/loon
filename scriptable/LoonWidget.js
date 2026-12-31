// Loon 实时小组件 for Scriptable
// 使用前：把下面 KEY 换成你 Loon MCP 设置里的授权 Key（只存在你手机本地）
// Loon 需开启本机 MCP（端口 9270），允许局域网访问可不开，本机 127.0.0.1 直连
const KEY = "在这里粘贴你的Loon MCP Key";
const ENDPOINT = "http://127.0.0.1:9270/mcp";

let sessionId = null;
let seq = 0;

async function rpc(method, params, notification = false) {
  seq++;
  const body = { jsonrpc: "2.0", method, params };
  if (!notification) body.id = seq;
  const req = new Request(ENDPOINT);
  req.method = "POST";
  req.headers = {
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-06-18",
    "Authorization": "Bearer " + KEY,
    ...(sessionId ? { "Mcp-Session-Id": sessionId } : {})
  };
  req.body = JSON.stringify(body);
  req.timeoutInterval = 10;
  const text = await req.loadString();
  const sid = req.response.headers["Mcp-Session-Id"] || req.response.headers["mcp-session-id"];
  if (sid) sessionId = sid;
  if (notification) return null;
  // 兼容 JSON 与 SSE 两种返回
  let payload = text.trim();
  if (payload.startsWith("event:") || payload.includes("\ndata:")) {
    const lines = payload.split("\n").filter(l => l.startsWith("data:"));
    payload = lines[lines.length - 1].slice(5).trim();
  }
  const msg = JSON.parse(payload);
  if (msg.error) throw new Error(msg.error.message || "MCP error");
  return msg.result;
}

async function loonStatus() {
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "scriptable-loon-widget", version: "1.0" }
  });
  await rpc("notifications/initialized", {}, true);
  const result = await rpc("tools/call", { name: "loon_status", arguments: {} });
  return JSON.parse(result.content[0].text);
}

function fmtBytes(n) {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + " " + u[i];
}
function fmtRate(n) { return fmtBytes(n) + "/s"; }
function fmtUptime(s) {
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return (d ? d + "天" : "") + h + "小时" + m + "分";
}

async function build() {
  const w = new ListWidget();
  const grad = new LinearGradient();
  grad.colors = [new Color("#1d4ed8"), new Color("#38bdf8")];
  grad.locations = [0, 1];
  w.backgroundGradient = grad;
  w.setPadding(14, 16, 14, 16);
  w.refreshAfterDate = new Date(Date.now() + 60 * 1000);

  const title = w.addText("🫐 Loon");
  title.font = Font.boldSystemFont(15);
  title.textColor = Color.white();
  w.addSpacer(6);

  try {
    const a = await loonStatus();
    const t0 = Date.now();
    await new Promise(r => Timer.schedule(3000, false, r));
    const b = await loonStatus();
    const dt = (Date.now() - t0) / 1000;
    const rate = Math.max(0, (b.traffic.totalBytes - a.traffic.totalBytes) / dt);
    const proxyRate = Math.max(0, (b.traffic.proxyBytes - a.traffic.proxyBytes) / dt);
    const directRate = Math.max(0, (b.traffic.directBytes - a.traffic.directBytes) / dt);

    const big = w.addText(fmtRate(rate));
    big.font = Font.boldSystemFont(28);
    big.textColor = Color.white();
    const sub = w.addText(`代理 ${fmtRate(proxyRate)} · 直连 ${fmtRate(directRate)}`);
    sub.font = Font.systemFont(12);
    sub.textColor = new Color("#e0f2fe");
    w.addSpacer(8);
    const lines = [
      `总流量 ${fmtBytes(b.traffic.totalBytes)}（代理 ${fmtBytes(b.traffic.proxyBytes)}）`,
      `连接 代理 ${b.connections.proxy} · 直连 ${b.connections.direct} · 拦截 ${b.connections.reject}`,
      `${b.flowMode === "rule" ? "规则模式" : b.flowMode} · ${b.activeProfile} · 已运行 ${fmtUptime(b.uptimeSeconds)}`
    ];
    for (const line of lines) {
      const t = w.addText(line);
      t.font = Font.systemFont(12);
      t.textColor = Color.white();
    }
  } catch (e) {
    const t = w.addText("连不上 Loon\n检查 MCP 是否开启、Key 是否填对");
    t.font = Font.systemFont(13);
    t.textColor = Color.white();
  }
  const time = w.addText(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
  time.font = Font.systemFont(10);
  time.textColor = new Color("#bae6fd");
  return w;
}

const widget = await build();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
