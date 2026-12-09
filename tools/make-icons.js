/**
 * 生成插件图标 —— 从用户提供的原始 Logo 图「裁剪 + 缩放」，不重绘任何像素。
 *
 * 源图：assets/logo-source.jpg（用户提供，1254x1254，含圆角方形图标 + 下方文字）
 * 产物：icons/icon{16,32,48,128,256}.png
 *
 * 依赖：本机 Chrome（用于 canvas 解码 JPEG 并高质量缩放），无第三方 npm 包。
 * 用法：
 *   node tools/make-icons.js --analyze   只分析源图，输出图标区域边界
 *   node tools/make-icons.js             按 CROP 裁剪并生成各尺寸 PNG
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "assets", "logo-source.jpg");
const ICONS = path.join(ROOT, "icons");
const CHROME = process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8731;
const ANALYZE = process.argv.includes("--analyze");
const SIZES = [16, 32, 48, 128, 256];

/* 裁剪框（相对源图的比例，正方形，绝不拉伸变形）
 * 实测：源图 1254x1254，圆角方块 bbox = (256,128) → (990,818)，即 734x690。
 * 取边长 756 的正方形、中心 (623,473) 对齐方块中心，四周外扩约 3% 保留原光晕：
 *   x = 245/1254 = 0.1954, y = 95/1254 = 0.0758, w = h = 756/1254 = 0.6029
 * 上下多出的约 22px 是原图自带的深蓝背景，与方块底色一致。 */
const CROP = { x: 0.1954, y: 0.0758, w: 0.6029, h: 0.6029 };

if (!fs.existsSync(SRC)) {
  console.error("缺少源图 assets/logo-source.jpg");
  process.exit(1);
}
const jpg = fs.readFileSync(SRC);

const PAGE = `<!doctype html><meta charset="utf-8"><title>icon crop</title>
<script>
const SIZES = ${JSON.stringify(SIZES)};
const CROP = ${JSON.stringify(CROP)};
const ANALYZE = ${ANALYZE};
const img = new Image();
img.onload = function () {
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;

  // 背景基准色：左上角纯背景区
  let br = 0, bg = 0, bb = 0, n = 0;
  for (let y = 4; y < 24; y++) for (let x = 4; x < 24; x++) {
    const i = (y * w + x) * 4; br += d[i]; bg += d[i + 1]; bb += d[i + 2]; n++;
  }
  br /= n; bg /= n; bb /= n;

  // 背景有渐变光晕，简单「与角落背景色差异」会把整片背景算进去。
  // 改用语义颜色检测：亮蓝描边/渐变、白色车身、橙色弧线，才能锁定真正的圆角方块。
  const boxes = {};
  function scan(name, pred, yLimit) {
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < h * yLimit; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
        if (!pred(r, g, b)) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    boxes[name] = { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0,
      rx: x0 / w, ry: y0 / h, rw: (x1 - x0) / w, rh: (y1 - y0) / h };
  }
  scan('blueGlow', (r, g, b) => b > 115 && b > r * 1.55 && g > r * 1.2, 0.70);
  scan('blueEdge', (r, g, b) => b > 165 && b > r * 1.9 && g > r * 1.3, 0.70);
  scan('bright', (r, g, b) => (r + g + b) / 3 > 120, 0.70);
  scan('white', (r, g, b) => r > 175 && g > 175 && b > 175, 0.70);
  scan('orange', (r, g, b) => r > 175 && g > 95 && g < 205 && b < 105, 0.70);

  const out = { w, h, bg: [br | 0, bg | 0, bb | 0], boxes, files: {} };
  if (!ANALYZE) {
    const cx = CROP.x * w, cy = CROP.y * h, cw = CROP.w * w, ch = CROP.h * h;
    out.crop = { cx, cy, cw, ch };
    for (const s of SIZES) {
      const t = document.createElement('canvas'); t.width = s; t.height = s;
      const tc = t.getContext('2d');
      tc.imageSmoothingEnabled = true; tc.imageSmoothingQuality = 'high';
      tc.drawImage(img, cx, cy, cw, ch, 0, 0, s, s);
      out.files['icon' + s + '.png'] = t.toDataURL('image/png').split(',')[1];
    }
  }
  fetch('/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(out) })
    .then(function () { document.title = 'DONE'; })
    .catch(function (e) { document.title = 'ERR ' + e.message; });
};
img.onerror = function () { document.title = 'IMG_FAIL'; };
img.src = '/logo.jpg';
</script><body>icon crop</body>`;

let chrome = null;
const server = http.createServer((req, res) => {
  if (req.url === "/logo.jpg") {
    res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": jpg.length });
    res.end(jpg);
    return;
  }
  if (req.url === "/" || req.url.startsWith("/crop")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(PAGE);
    return;
  }
  if (req.url === "/result" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(200); res.end("ok");
      let out;
      try { out = JSON.parse(body); } catch (e) { console.error("解析结果失败", e.message); finish(1); return; }
      console.log("源图尺寸:", out.w + "x" + out.h, "| 背景基准色 RGB:", out.bg.join(","));
      for (const [k, b] of Object.entries(out.boxes)) {
        console.log("  " + k.padEnd(9) + " bbox = (" + b.x0 + "," + b.y0 + ") → (" + b.x1 + "," + b.y1 + ")  " +
          String(b.w).padStart(4) + "x" + String(b.h).padEnd(4) +
          " | 相对: x=" + b.rx.toFixed(4) + " y=" + b.ry.toFixed(4) +
          " w=" + b.rw.toFixed(4) + " h=" + b.rh.toFixed(4));
      }
      if (ANALYZE) { finish(0); return; }
      console.log("裁剪框(px):", JSON.stringify(out.crop));
      fs.mkdirSync(ICONS, { recursive: true });
      for (const [name, b64] of Object.entries(out.files)) {
        const buf = Buffer.from(b64, "base64");
        fs.writeFileSync(path.join(ICONS, name), buf);
        console.log("  写入 icons/" + name, buf.length + " bytes");
      }
      finish(0);
    });
    return;
  }
  res.writeHead(404); res.end("not found");
});

function finish(code) {
  try { if (chrome) chrome.kill(); } catch (e) {}
  server.close(() => process.exit(code));
  setTimeout(() => process.exit(code), 1500);
}

server.listen(PORT, "127.0.0.1", () => {
  const profile = path.join(require("os").tmpdir(), "vf-icon-crop-" + Date.now());
  chrome = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage",
    "--no-first-run", "--no-default-browser-check",
    "--user-data-dir=" + profile,
    "--virtual-time-budget=12000",
    "http://127.0.0.1:" + PORT + "/",
  ], { stdio: "ignore", windowsHide: true });
  chrome.on("error", (e) => { console.error("启动 Chrome 失败:", e.message); finish(1); });
  setTimeout(() => { console.error("超时：未收到裁剪结果"); finish(1); }, 30000);
});
