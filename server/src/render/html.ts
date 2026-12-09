/**
 * SVG를 감싸는 독립 실행 HTML (외부 CDN·글꼴·스크립트 없음, 오프라인에서 열림).
 * 한국어 UI, 큰 글씨, 밝은 테마, 인쇄용 스타일, 핀 툴팁, 핀맵 필터 칩, 배선 순서 체크 표.
 */
import type { BoardPin, PinmapFile } from "../core/types.js";
import { FILTERS, FUNC_KO, STATUS_KO, esc, friendlyName, pinCats, pinPositions, type FilterKey } from "./board.js";
import type { WireStep, WiringWarning } from "./wiring.js";

const FONT_CSS = `"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","NanumGothic",system-ui,sans-serif`;

/** <script type="application/json"> 안에 안전하게 넣기 */
function jsonScript(id: string, data: unknown): string {
  const s = JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `<script type="application/json" id="${id}">${s}</script>`;
}

/** SVG 문자열에서 XML 선언 등을 정리해 HTML에 바로 넣을 수 있게 */
function inlineSvg(svg: string): string {
  return svg.replace(/^<\?xml[^>]*>\s*/, "");
}

export interface PinInfo {
  name: string;
  friendly: string;
  arduino: number | null;
  mcu: string | null;
  aliases: string[];
  functions: string[];
  status: string;
  statusKey: string;
  restrictions: string | null;
  onboard: string | null;
  analog: string | null;
  positions: string[];
  voltage: number | null;
  cats: FilterKey[];
}

export function pinInfoMap(pm: PinmapFile): Record<string, PinInfo> {
  const out: Record<string, PinInfo> = {};
  for (const p of pm.pins) {
    out[p.name] = {
      name: p.name,
      friendly: friendlyName(pm, p),
      arduino: p.arduino_pin ?? null,
      mcu: p.mcu_pin ?? null,
      aliases: p.aliases ?? [],
      functions: p.functions.map((f) => FUNC_KO[f] ?? f),
      status: STATUS_KO[p.status] ?? p.status,
      statusKey: p.status,
      restrictions: p.restrictions ?? null,
      onboard: p.onboard_use ?? null,
      analog: p.analog ?? null,
      positions: pinPositions(pm, p).map((x) => x.text),
      voltage: p.voltage_max ?? null,
      cats: pinCats(p),
    };
  }
  return out;
}

const BASE_CSS = `
:root{--ink:#0f172a;--sub:#334155;--mute:#64748b;--line:#e2e8f0;--bg:#f8fafc;--card:#ffffff;--accent:#2563eb;--warn:#b45309;--err:#b91c1c}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:${FONT_CSS};font-size:18px;line-height:1.6}
main{max-width:1500px;margin:0 auto;padding:24px 20px 60px}
h1{font-size:30px;margin:4px 0 4px;letter-spacing:-0.5px}
h2{font-size:23px;margin:34px 0 12px}
.sub{color:var(--sub);margin:0 0 18px}
.guide{background:#eff6ff;border:2px solid #bfdbfe;border-radius:14px;padding:14px 20px;margin:12px 0 18px}
.guide h2{margin:0 0 6px;font-size:20px;color:#1e40af}
.guide ol{margin:0;padding-left:24px}
.guide li{margin:3px 0}
.guide b{color:#1e3a8a}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;box-shadow:0 1px 3px rgba(15,23,42,.06)}
.diagram{overflow-x:auto;text-align:center}
.diagram svg,.diagram-official svg{max-width:100%;height:auto}
.diagram-official{margin-bottom:14px}
.chips{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0 16px}
.chip{font:inherit;font-size:17px;font-weight:700;border:2px solid #cbd5e1;background:#fff;color:var(--sub);border-radius:999px;padding:6px 18px;cursor:pointer}
.chip:hover{border-color:#94a3b8}
.chip.active{background:#1e293b;border-color:#1e293b;color:#fff}
.chip[data-filter=reserved].active{background:#b91c1c;border-color:#b91c1c}
.chip[data-filter=hl].active{background:#ca8a04;border-color:#ca8a04}
svg.filtering g.pin{opacity:.16;transition:opacity .15s}
svg.filtering g.pin.on{opacity:1}
g.pin{cursor:help}
svg.focus g.wire{opacity:.15}
svg.focus g.wire.hot{opacity:1}
svg.focus g.pill{opacity:.25}
svg.focus g.pill.hot{opacity:1}
.tip{position:fixed;z-index:10;pointer-events:none;display:none;max-width:360px;background:#0f172a;color:#f8fafc;border-radius:12px;padding:12px 14px;font-size:15px;line-height:1.5;box-shadow:0 8px 24px rgba(0,0,0,.25)}
.tip b{font-size:17px}
.tip .k{color:#93c5fd}
.tip .bad{color:#fca5a5;font-weight:700}
.tip .cau{color:#fcd34d}
table{border-collapse:collapse;width:100%;background:#fff;border-radius:12px;overflow:hidden;font-size:17px}
th{background:#1e293b;color:#fff;text-align:left;padding:10px 12px;font-size:16px}
td{padding:9px 12px;border-top:1px solid var(--line);vertical-align:middle}
tr:nth-child(even) td{background:#f8fafc}
tr.hot td{background:#fef9c3 !important}
tr.done td{color:#94a3b8;text-decoration:line-through}
tr.done td.chk{text-decoration:none}
td.num{font-weight:800;font-size:19px}
td.chk input{width:22px;height:22px;cursor:pointer}
.badge{display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:30px;border-radius:999px;color:#fff;font-weight:800;font-size:15px;border:2px solid #fff;box-shadow:0 0 0 1px #94a3b8}
.swatch{display:inline-block;width:28px;height:7px;border-radius:4px;vertical-align:middle;margin-right:8px;box-shadow:0 0 0 1px rgba(15,23,42,.35)}
.warns{list-style:none;padding:0;margin:0}
.warns li{border-radius:12px;padding:10px 14px 10px 46px;margin:8px 0;position:relative}
.warns li::before{position:absolute;left:14px;top:9px;font-size:20px}
.warns li.error{background:#fef2f2;border:2px solid #fca5a5;color:#7f1d1d;font-weight:700}
.warns li.error::before{content:"⛔"}
.warns li.warn{background:#fffbeb;border:2px solid #fcd34d}
.warns li.warn::before{content:"⚠️"}
.warns li.info{background:#eff6ff;border:1px solid #bfdbfe}
.warns li.info::before{content:"ℹ️"}
.banner{background:#fef2f2;border:2px solid #f87171;border-radius:14px;padding:12px 18px;color:#991b1b;font-weight:800;font-size:19px;margin:10px 0}
.legend{display:flex;flex-wrap:wrap;gap:8px 26px;margin:12px 4px}
.legend span{white-space:nowrap}
footer{color:var(--mute);font-size:14px;margin-top:40px}
@media (max-width:700px){body{font-size:16px}h1{font-size:24px}table{font-size:15px}}
@media print{
  body{background:#fff;font-size:12pt}
  main{max-width:none;padding:0}
  .chips,.tip,.noprint{display:none !important}
  .card{box-shadow:none;border:none;padding:0}
  .diagram{overflow:visible}
  .diagram svg,.diagram-official svg{width:100%;height:auto}
  h2{page-break-after:avoid}
  tr{page-break-inside:avoid}
  .guide{border:1px solid #93c5fd}
}
`;

const TOOLTIP_JS = `
(function(){
  var PINS = JSON.parse(document.getElementById('pin-data').textContent);
  var tip = document.getElementById('tip');
  function escH(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function html(g){
    var p = PINS[g.getAttribute('data-pin')];
    var pos = g.getAttribute('data-pos');
    if(!p) return '<b>'+escH(g.getAttribute('data-pin'))+'</b>' + (pos?'<br>'+escH(pos):'');
    var s = '<b>'+escH(p.friendly)+'</b>';
    s += '<br><span class="k">코드 번호</span> ' + (p.arduino==null?'없음 (전원/GND)':escH(p.arduino));
    if (pos) s += '<br><span class="k">위치</span> ' + escH(pos);
    if (p.functions.length) s += '<br><span class="k">기능</span> ' + escH(p.functions.join(', '));
    var cls = p.statusKey==='reserved'?'bad':(p.statusKey==='free'?'':'cau');
    s += '<br><span class="k">상태</span> <span class="'+cls+'">' + escH(p.status) + '</span>';
    if (p.onboard) s += '<br><span class="k">연결된 것</span> ' + escH(p.onboard);
    if (p.restrictions) s += '<br><span class="'+(p.statusKey==='reserved'?'bad':'cau')+'">' + escH(p.restrictions) + '</span>';
    if (p.aliases && p.aliases.length) s += '<br><span class="k">다른 이름</span> ' + escH(p.aliases.slice(0,6).join(', '));
    return s;
  }
  function place(x,y){
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var nx = x + 16, ny = y + 16;
    if (nx + w > window.innerWidth - 8) nx = x - w - 16;
    if (ny + h > window.innerHeight - 8) ny = y - h - 16;
    tip.style.left = Math.max(8,nx)+'px'; tip.style.top = Math.max(8,ny)+'px';
  }
  var groups = document.querySelectorAll('.diagram g.pin');
  for (var i=0;i<groups.length;i++){
    var t = groups[i].querySelector('title'); if (t) t.parentNode.removeChild(t);
    groups[i].addEventListener('mouseenter', function(e){ tip.innerHTML = html(this); tip.style.display='block'; place(e.clientX,e.clientY); });
    groups[i].addEventListener('mousemove', function(e){ place(e.clientX,e.clientY); });
    groups[i].addEventListener('mouseleave', function(){ tip.style.display='none'; });
    groups[i].addEventListener('click', function(e){ tip.innerHTML = html(this); tip.style.display='block'; place(e.clientX,e.clientY); e.stopPropagation(); });
  }
  document.addEventListener('click', function(){ tip.style.display='none'; });
})();
`;

function page(title: string, body: string, scripts: string): string {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${BASE_CSS}</style>
</head>
<body>
<main>
${body}
</main>
<div class="tip" id="tip" role="tooltip"></div>
${scripts}
</body>
</html>
`;
}

function footer(pm: PinmapFile): string {
  const now = new Date();
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return `<footer>${esc(pm.board)} 핀맵 v${esc(pm.version)} · 보드 설정(FQBN) ${esc(pm.fqbn)} · 만든 시각 ${d} · NU40 MCP</footer>`;
}

/* ------------------------------------------------------------------ */
/* 핀맵 페이지                                                         */
/* ------------------------------------------------------------------ */

export interface PinoutPageOpts {
  title: string;
  /** renderPinoutSvg(..., { interactive: true }) 결과 */
  svg: string;
  pm: PinmapFile;
  highlight: BoardPin[];
  filter?: FilterKey;
  /** 공식 보드 그림 SVG (renderOfficialSvg). 있으면 맨 위에 보여 준다 */
  officialSvg?: string;
}

export function pinoutHtml(o: PinoutPageOpts): string {
  const hlNames = o.highlight.map((p) => p.name);
  const initial = o.filter && o.filter !== "all" ? o.filter : hlNames.length ? "hl" : "all";
  const chips = [
    ...(hlNames.length ? [`<button class="chip" data-filter="hl">★ 선택한 핀</button>`] : []),
    ...FILTERS.map((f) => `<button class="chip" data-filter="${f.key}">${esc(f.label)}</button>`),
  ].join("");
  let hlTable = "";
  if (o.highlight.length) {
    const rows = o.highlight
      .map((p) => {
        const pos = pinPositions(o.pm, p).map((x) => x.text);
        return `<tr><td class="num">${p.arduino_pin ?? "-"}</td><td><b>${esc(friendlyName(o.pm, p))}</b></td><td>${esc(pos.join(" / ") || "-")}</td><td>${esc(
          p.functions.map((f) => FUNC_KO[f] ?? f).join(", "),
        )}</td><td>${esc(STATUS_KO[p.status] ?? p.status)}${p.restrictions ? `<br><small>${esc(p.restrictions)}</small>` : ""}</td></tr>`;
      })
      .join("");
    hlTable = `<h2>선택한 핀</h2><table><thead><tr><th>코드 번호</th><th>핀 이름</th><th>보드 위치</th><th>기능</th><th>상태·주의</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  const body = `
<h1>${esc(o.title)}</h1>
<p class="sub">${esc(o.pm.board)} 보드의 모든 핀을 한눈에 볼 수 있어요. 핀에 마우스를 올리면(또는 터치하면) 자세한 설명이 나와요.</p>
<section class="guide">
<h2>이렇게 보세요</h2>
<ol>
<li>보드를 <b>USB-C 커넥터가 위쪽</b>을 보게 놓으세요. 그림의 왼쪽·오른쪽 헤더가 실제와 같아져요.</li>
<li><b>검은 칸 숫자</b>가 코드에서 쓰는 번호예요. 예: <code>pinMode(42, OUTPUT);</code> &nbsp; 흰 칸(P1.10 등)은 칩 핀 이름이에요.</li>
<li>보드 안쪽의 <b>파란 작은 숫자</b>는 위에서 몇 번째 핀인지 알려 줘요. 실제 보드에서 손가락으로 세어 보세요.</li>
<li><b>색은 핀의 역할</b>이에요. 빨간 X 표시(사용 금지) 핀에는 아무것도 연결하지 마세요. 주황 점선 테두리는 주의할 핀이에요.</li>
<li>아래 버튼을 누르면 그 종류의 핀만 진하게 보여요. 예: <b>아날로그</b>를 누르면 analogRead 할 수 있는 핀만 보여요.</li>
</ol>
</section>
${o.officialSvg ? `<h2>공식 보드 그림 (NUCODE)</h2><div class="card diagram-official">${inlineSvg(o.officialSvg)}</div><h2>자세한 핀맵 — 핀에 마우스를 올려 보세요</h2>` : ""}
<div class="chips noprint" role="toolbar" aria-label="핀 종류 고르기">${chips}</div>
<div class="card diagram">${inlineSvg(o.svg)}</div>
${hlTable}
${footer(o.pm)}`;
  const script = `
<script>
(function(){
  var INIT = JSON.parse(document.getElementById('init-data').textContent);
  var svg = document.querySelector('.diagram svg');
  var groups = svg.querySelectorAll('g.pin');
  var chips = document.querySelectorAll('.chip');
  function apply(mode){
    for (var i=0;i<chips.length;i++) chips[i].classList.toggle('active', chips[i].getAttribute('data-filter')===mode);
    if (mode==='all'){ svg.classList.remove('filtering'); return; }
    svg.classList.add('filtering');
    for (var j=0;j<groups.length;j++){
      var g = groups[j];
      var on = mode==='hl' ? INIT.highlight.indexOf(g.getAttribute('data-pin'))>=0 : (' '+(g.getAttribute('data-cats')||'')+' ').indexOf(' '+mode+' ')>=0;
      g.classList.toggle('on', on);
    }
  }
  for (var k=0;k<chips.length;k++) chips[k].addEventListener('click', function(){ apply(this.getAttribute('data-filter')); });
  apply(INIT.mode);
})();
</script>`;
  return page(o.title, body, jsonScript("pin-data", pinInfoMap(o.pm)) + jsonScript("init-data", { mode: initial, highlight: hlNames }) + `<script>${TOOLTIP_JS}</script>` + script);
}

/* ------------------------------------------------------------------ */
/* 배선도 페이지                                                       */
/* ------------------------------------------------------------------ */

export interface WiringPageOpts {
  title: string;
  /** renderWiring().diagramSvg */
  svg: string;
  pm: PinmapFile;
  steps: WireStep[];
  warnings: WiringWarning[];
  notes?: string[];
  /** 공식 보드 그림에 꽂을 위치를 표시한 SVG (renderOfficialSvg) */
  officialSvg?: string;
}

function isLightHex(hex: string): boolean {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  let h = m[1];
  if (h.length === 3) h = h.replace(/(.)/g, "$1$1");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 165;
}

export function wiringHtml(o: WiringPageOpts): string {
  const errors = o.warnings.filter((w) => w.level === "error");
  const warnList = o.warnings.length
    ? `<h2>확인할 점</h2><ul class="warns">${o.warnings.map((w) => `<li class="${w.level}">${esc(w.text)}</li>`).join("")}</ul>`
    : `<h2>확인할 점</h2><ul class="warns"><li class="info">핀맵 기준으로 문제가 발견되지 않았어요. 그래도 연결 후 표를 보며 한 번 더 확인하세요.</li></ul>`;
  const rows = o.steps
    .map((s) => {
      const light = isLightHex(s.color);
      const badge = `<span class="badge" style="background:${esc(s.color)};color:${light ? "#1f2937" : "#fff"}">${s.step}</span>`;
      return `<tr data-step="${s.step}"><td class="chk"><input type="checkbox" aria-label="${s.step}번 연결 완료"></td><td>${badge}</td><td>${esc(s.moduleLabel)} · <b>${esc(s.modulePin)}</b></td><td><b>${esc(
        s.boardLabel,
      )}</b></td><td class="num">${s.arduino === null ? "-" : s.arduino}</td><td>${esc(s.position)}</td><td><span class="swatch" style="background:${esc(s.color)}"></span>${esc(s.colorName)}</td><td>${esc(s.note ?? "")}</td></tr>`;
    })
    .join("");
  const notes = o.notes?.length ? `<h2>메모</h2><ul>${o.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
  const body = `
<h1>${esc(o.title)}</h1>
<p class="sub">${esc(o.pm.board)} 배선도 · 선 ${o.steps.length}개</p>
${errors.length ? `<div class="banner">⛔ 빨간 경고가 ${errors.length}개 있어요! 아래 '확인할 점'을 먼저 읽고 고친 다음 연결하세요.</div>` : ""}
<section class="guide">
<h2>이렇게 보세요</h2>
<ol>
<li>먼저 <b>USB 케이블을 뽑으세요.</b> 전원이 꺼진 상태에서 선을 연결해야 안전해요.</li>
<li>그림의 <b>동그라미 번호</b>가 연결 순서예요. 선 양쪽 끝(보드 쪽, 모듈 쪽)에 같은 번호가 붙어 있어요.</li>
<li>보드 쪽 하얀 라벨(예: <b>P1.10 · 42</b>)이 꽂을 핀이에요. 핀이 몇 번째인지는 아래 표의 <b>헤더 위치</b>를 보세요.</li>
<li><b>빨강 = 전원, 검정 = GND</b>예요. 전원과 GND를 바꿔 꽂으면 부품이 망가질 수 있어요.</li>
<li>하나 연결할 때마다 표의 네모 칸에 체크하세요. 표의 줄에 마우스를 올리면 그림에서 그 선만 진하게 보여요.</li>
</ol>
</section>
<div class="card diagram">${inlineSvg(o.svg)}</div>
<div class="legend"><span><span class="swatch" style="background:#dc2626"></span>빨강 = 전원 (3V3·5V)</span><span><span class="swatch" style="background:#111827"></span>검정 = GND</span><span><span class="swatch" style="background:#2563eb"></span>파랑 = SDA</span><span><span class="swatch" style="background:#eab308"></span>노랑 = SCL</span><span><span class="swatch" style="background:#16a34a"></span>그 밖의 색 = 신호선</span></div>
${o.officialSvg ? `<h2>실제 보드에서 꽂을 위치 (NUCODE 공식 보드 그림)</h2><p class="sub">위 배선도와 같은 번호예요. 테두리 친 핀에 같은 번호의 선을 꽂으세요.</p><div class="card diagram-official">${inlineSvg(o.officialSvg)}</div>` : ""}
${warnList}
<h2>배선 순서</h2>
<table><thead><tr><th>✓</th><th>번호</th><th>모듈 핀</th><th>→ 보드 핀 이름</th><th>Arduino 번호</th><th>헤더 위치</th><th>선 색</th><th>메모</th></tr></thead><tbody>${rows}</tbody></table>
${notes}
${footer(o.pm)}`;
  const script = `
<script>
(function(){
  var svg = document.querySelector('.diagram svg');
  function focus(step){
    var on = step!=null;
    svg.classList.toggle('focus', on);
    var ws = svg.querySelectorAll('g.wire');
    for (var i=0;i<ws.length;i++) ws[i].classList.toggle('hot', on && ws[i].getAttribute('data-step')===String(step));
    var ps = svg.querySelectorAll('g.pill');
    for (var j=0;j<ps.length;j++) ps[j].classList.toggle('hot', on && (' '+ps[j].getAttribute('data-steps')+' ').indexOf(' '+step+' ')>=0);
    var rs = document.querySelectorAll('tbody tr');
    for (var k=0;k<rs.length;k++) rs[k].classList.toggle('hot', on && rs[k].getAttribute('data-step')===String(step));
  }
  var rows = document.querySelectorAll('tbody tr');
  for (var r=0;r<rows.length;r++){
    rows[r].addEventListener('mouseenter', function(){ focus(this.getAttribute('data-step')); });
    rows[r].addEventListener('mouseleave', function(){ focus(null); });
    var cb = rows[r].querySelector('input');
    cb.addEventListener('change', function(){ this.closest('tr').classList.toggle('done', this.checked); });
  }
  var wires = svg.querySelectorAll('g.wire');
  for (var w=0;w<wires.length;w++){
    wires[w].addEventListener('mouseenter', function(){ focus(this.getAttribute('data-step')); });
    wires[w].addEventListener('mouseleave', function(){ focus(null); });
  }
})();
</script>`;
  return page(o.title, body, jsonScript("pin-data", pinInfoMap(o.pm)) + `<script>${TOOLTIP_JS}</script>` + script);
}
