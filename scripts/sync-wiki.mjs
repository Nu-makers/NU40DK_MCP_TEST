#!/usr/bin/env node
/**
 * NUCODE WIKI(GitBook) 스냅샷 갱신 스크립트.
 *
 *   node scripts/sync-wiki.mjs              index.json의 모든 페이지를 다시 받아 knowledge/wiki/<slug>.md 갱신
 *   node scripts/sync-wiki.mjs --discover   llms.txt에서 "40"이 들어간 새 페이지를 찾아 index.json에 추가 후 갱신
 *   node scripts/sync-wiki.mjs --dry-run    파일을 쓰지 않고 무엇이 바뀌는지만 출력
 *   node scripts/sync-wiki.mjs --only dks__nu-40-dk,downloads__nu-40-dk
 *
 * Node 20 이상, 외부 의존성 없음 (전역 fetch 사용).
 * 받아 온 페이지 내용은 데이터로만 다룬다 (실행하지 않음).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIKI_DIR = path.join(ROOT, "knowledge", "wiki");
const INDEX_FILE = path.join(WIKI_DIR, "index.json");
const BASE = "https://nucode.gitbook.io/nuseries/";
const LLMS_URL = BASE + "llms.txt";
const UA = "nu40-mcp-sync-wiki/1.0 (+knowledge snapshot)";

/* ---------------- CLI ---------------- */

const HELP = `사용법: node scripts/sync-wiki.mjs [옵션]

NUCODE WIKI(${BASE}) 페이지를 다시 받아 knowledge/wiki/ 스냅샷을 갱신합니다.

옵션:
  --discover        llms.txt에서 제목·주소·설명에 "40"이 들어간 새 페이지를 찾아 index.json에 추가
  --dry-run         파일을 쓰지 않고 결과만 출력
  --only a,b        지정한 slug만 갱신 (쉼표로 구분)
  --date YYYY-MM-DD fetched 날짜를 직접 지정 (기본: 오늘)
  -h, --help        이 도움말

예:
  node scripts/sync-wiki.mjs --dry-run
  node scripts/sync-wiki.mjs --discover
`;

function parseArgs(argv) {
  const o = { discover: false, dryRun: false, only: null, date: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") o.help = true;
    else if (a === "--discover") o.discover = true;
    else if (a === "--dry-run") o.dryRun = true;
    else if (a === "--only") o.only = (argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith("--only=")) o.only = a.slice(7).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--date") o.date = argv[++i];
    else if (a.startsWith("--date=")) o.date = a.slice(7);
    else {
      console.error(`알 수 없는 옵션: ${a}\n`);
      o.help = true;
      o.bad = true;
    }
  }
  return o;
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ---------------- 네트워크 ---------------- */

async function get(url, tries = 2) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`${url} 받기 실패: ${lastErr?.message ?? lastErr}`);
}

/** 페이지 주소(.md 없음)와 마크다운 주소(.md)를 함께 만든다 */
function urls(u) {
  const page = u.replace(/\.md(#.*)?$/, "").replace(/\/$/, "");
  return { page, md: page + ".md" };
}

export function slugFromUrl(u) {
  return urls(u).page.replace(BASE, "").replace(/\//g, "__");
}

/* ---------------- GitBook 마크다운 정리 ---------------- */

function decodeEntities(s) {
  return s
    .replace(/&#x20;/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function absUrl(u) {
  u = decodeEntities(u.trim()).replace(/^<|>$/g, "");
  if (u.startsWith("/")) return "https://nucode.gitbook.io" + u;
  return u;
}

/** GitBook 내부 링크의 .md를 떼어 사람이 여는 주소로 */
function humanLink(u) {
  return u.replace(/^(https:\/\/nucode\.gitbook\.io\/nuseries\/[^)#\s]*?)\.md(?=#|$)/, "$1");
}

/** 표 셀/인라인 HTML → 마크다운 */
function inlineHtmlToMd(html) {
  let s = html;
  s = s.replace(/<img\s[^>]*?src="([^"]+)"[^>]*?(?:alt="([^"]*)")?[^>]*>/gi, (_m, src, alt) => `![${alt || "image"}](${absUrl(src)})`);
  s = s.replace(/<a\s[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href, txt) => {
    const t = inlineHtmlToMd(txt).trim();
    const h = humanLink(absUrl(href));
    return t ? `[${t}](${h})` : h;
  });
  s = s.replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, (_m, _t, x) => (x.trim() ? `**${x.trim()}**` : ""));
  s = s.replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, (_m, _t, x) => (x.trim() ? `*${x.trim()}*` : ""));
  s = s.replace(/<code>([\s\S]*?)<\/code>/gi, (_m, x) => "`" + x + "`");
  s = s.replace(/<br\s*\/?>/gi, " / ");
  s = s.replace(/<\/p>\s*<p>/gi, " / ");
  s = s.replace(/<\/?(p|mark|span|sup|sub|div|u)\b[^>]*>/gi, "");
  s = s.replace(/<[^>]+>/g, "");
  return decodeEntities(s).replace(/\s+/g, " ").trim();
}

function cellsOf(rowHtml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, "gi");
  let m;
  while ((m = re.exec(rowHtml))) out.push({ attrs: m[1], html: m[2] });
  return out;
}

function rowsOf(html) {
  const out = [];
  const re = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

/** <table> → 마크다운 표 (카드형 표는 목록으로) */
function tableToMd(tableHtml) {
  const isCards = /data-view="cards"/.test(tableHtml);
  const thead = (tableHtml.match(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i) || [])[1] ?? "";
  const tbody = (tableHtml.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i) || [])[1] ?? tableHtml;
  const headCells = thead ? cellsOf(rowsOf(thead)[0] ?? "", "th") : [];
  const rows = rowsOf(tbody).map((r) => cellsOf(r, "td"));

  if (isCards) {
    const role = headCells.map((c) =>
      /data-card-cover/.test(c.attrs) ? "cover" : /data-card-target/.test(c.attrs) ? "target" : "text",
    );
    const lines = rows.map((cells) => {
      const texts = [];
      let target = "";
      cells.forEach((c, i) => {
        const r = role[i] ?? "text";
        const md = inlineHtmlToMd(c.html);
        if (!md || r === "cover") return;
        if (r === "target") target = md;
        else texts.push(md.replace(/^➔\s*/, ""));
      });
      return `- ${texts.join(" — ")}${target ? (texts.length ? " → " : "") + target : ""}`;
    });
    return lines.filter((l) => l.trim() !== "-").join("\n");
  }

  const esc = (x) => x.replace(/\|/g, "\\|");
  let header = headCells.map((c) => esc(inlineHtmlToMd(c.html)));
  let body = rows.map((cells) => cells.map((c) => esc(inlineHtmlToMd(c.html))));
  const width = Math.max(header.length, ...body.map((r) => r.length), 1);
  if (!header.length || header.every((h) => !h)) {
    // 머리글이 없으면 첫 줄을 머리글로
    header = body.shift() ?? [];
  }
  const pad = (r) => [...r, ...Array(Math.max(0, width - r.length)).fill("")];
  const line = (r) => `| ${pad(r).join(" | ")} |`;
  return [line(header), line(Array(width).fill("---")), ...body.map(line)].join("\n");
}

const HINT_LABEL = { info: "Note", warning: "Warning", danger: "Danger", success: "Tip" };

/**
 * GitBook 마크다운(+HTML, liquid 태그) → 일반 마크다운.
 * @param {string} raw     .md 원문
 * @param {Map<string,{name:string,url:string,size?:string}>} files  첨부 파일 id → 정보
 */
export function cleanGitbook(raw, files = new Map()) {
  let s = raw.replace(/\r\n/g, "\n");

  // 0) 코드 블록은 그대로 보존
  const code = [];
  s = s.replace(/^```[\s\S]*?^```[ \t]*$/gm, (blk) => `\u0000CODE${code.push(blk) - 1}\u0000`);

  // 1) 머리 안내문(llms.txt 안내 blockquote) 제거
  s = s.replace(/^> For the complete documentation index[^\n]*\n+/m, "");

  // 2) 표
  s = s.replace(/<table\b[\s\S]*?<\/table>/gi, (t) => "\n" + tableToMd(t) + "\n");

  // 3) 그림
  s = s.replace(/<figure>\s*<img\s([^>]*)>\s*(?:<figcaption>([\s\S]*?)<\/figcaption>)?\s*<\/figure>/gi, (_m, attrs, cap) => {
    const src = (attrs.match(/src="([^"]+)"/) || [])[1] ?? "";
    const alt = decodeEntities((attrs.match(/alt="([^"]*)"/) || [])[1] ?? "");
    const caption = cap ? inlineHtmlToMd(cap) : "";
    const label = alt || caption || "image";
    return `\n![${label}](${absUrl(src)})${caption && caption !== label ? `\n*${caption}*` : ""}\n`;
  });
  s = s.replace(/<img\s([^>]*)>/gi, (_m, attrs) => {
    const src = (attrs.match(/src="([^"]+)"/) || [])[1] ?? "";
    const alt = decodeEntities((attrs.match(/alt="([^"]*)"/) || [])[1] ?? "");
    return `![${alt || "image"}](${absUrl(src)})`;
  });
  s = s.replace(/<\/?div\b[^>]*>/gi, "\n");

  // 4) details/summary
  s = s.replace(/<details>\s*<summary>([\s\S]*?)<\/summary>/gi, (_m, x) => `\n**${inlineHtmlToMd(x)}**\n`);
  s = s.replace(/<\/details>/gi, "\n");

  // 5) liquid 태그
  s = s.replace(/\{%\s*hint\s+style="(\w+)"\s*%\}([\s\S]*?)\{%\s*endhint\s*%\}/g, (_m, style, body) => {
    const label = HINT_LABEL[style] ?? "Note";
    const lines = body.trim().split("\n");
    return "\n" + [`> **${label}**`, ...lines.map((l) => (l.trim() ? `> ${l}` : ">"))].join("\n") + "\n";
  });
  s = s.replace(/\{%\s*embed\s+url="<?([^">]+)>?".*?%\}/g, (_m, u) => {
    const kind = /youtu\.?be/.test(u) ? "영상" : "링크";
    return `- ${kind}: <${humanLink(absUrl(u))}>`;
  });
  s = s.replace(/\{%\s*file\s+src="([^"]+)"(?:\s+caption="([^"]*)")?\s*%\}/g, (_m, src, cap) => {
    const id = (src.match(/\/files\/([A-Za-z0-9]+)/) || [])[1];
    const f = id ? files.get(id) : undefined;
    if (f) return `- 첨부 파일: [${f.name}](${f.url})${f.size ? ` (${f.size})` : ""}${cap ? ` — ${cap}` : ""}`;
    return `- 첨부 파일: \`${src}\`${cap ? ` — ${cap}` : ""} (원본 페이지에서 내려받기)`;
  });
  s = s.replace(/\{%\s*content-ref\s+url="([^"]+)"\s*%\}([\s\S]*?)\{%\s*endcontent-ref\s*%\}/g, (_m, _u, inner) => inner.trim());
  s = s.replace(/\{%\s*tab\s+title="([^"]*)"\s*%\}/g, (_m, t) => `\n**${t}**\n`);
  s = s.replace(/\{%\s*(?:end)?(?:stepper|step|columns|column|tabs|tab|code|swagger)\b.*?%\}/g, "");
  s = s.replace(/\{%.*?%\}/g, ""); // 남은 태그 (width="33%"처럼 %가 들어 있어도 %}까지)

  // 6) 인라인 HTML
  // 마크다운 표 한 줄 안의 HTML은 줄바꿈 없이 바꾸고, 칸 채움 공백을 줄인다
  s = s.replace(/^\|.*\|[ \t]*$/gm, (row) =>
    row
      .replace(/<br\s*\/?>/gi, " / ")
      .replace(/<\/?p\b[^>]*>/gi, "")
      .replace(/^\|(\s*:?-{3,}:?\s*\|)+$/, (sep) => sep.replace(/-{3,}/g, "---").replace(/[ \t]+/g, " "))
      .replace(/[ \t]{2,}/g, " "),
  );
  s = s.replace(/<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, "$1");
  s = s.replace(/<a\s[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, h, t) => `[${inlineHtmlToMd(t)}](${humanLink(absUrl(h))})`);
  s = s.replace(/<\/?(sup|sub|span|u|p)\b[^>]*>/gi, "");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = decodeEntities(s);

  // 7) 마크다운 링크의 .md 제거 (사람이 여는 주소), 주소 안의 \& 정리, [주소](주소) → <주소>
  s = s.replace(/\\&/g, "&");
  s = s.replace(/\]\((https:\/\/nucode\.gitbook\.io\/nuseries\/[^)\s]+)\)/g, (_m, u) => `](${humanLink(u)})`);
  s = s.replace(/\[(https?:\/\/[^\]\s]+)\]\(\1\)/g, "<$1>");

  // 8) 목차(CONTENTS) 줄, 앵커만 있는 탐색 줄 제거
  s = s.replace(/^\s*\*\*CONTENTS\*\*\s*/gim, "");
  s = s.replace(/^\s*\*\*Contents\*\*\\?\s*$/gim, "");
  s = s.replace(/^\s*(?:\[[^\]]+\]\(#[^)]*\)\s*\|?\s*)+$/gm, "");

  // 9) 제목 정리: 굵게 표시 제거, 목록 안 제목을 줄머리로
  s = s.replace(/^\s*[*-]\s+(#{1,6}\s)/gm, "$1");
  s = s.replace(/^(#{1,6})\s+(.*)$/gm, (_m, h, t) => `\n${h} ${t.replace(/\*\*/g, "").replace(/\s+/g, " ").trim()}\n`);

  // 10) 공백 정리
  s = s
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  s = s.replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => code[Number(i)]);
  return s + "\n";
}

/** 페이지 HTML에서 첨부 파일 id → 이름/주소/크기 */
export function resolveFiles(html) {
  const map = new Map();
  const s = html.replace(/\\"/g, '"').replace(/\\u0026/g, "&").replace(/\\\//g, "/");
  const re = /"kind":"file","file":"([A-Za-z0-9]+)"/g;
  let m;
  while ((m = re.exec(s))) {
    const id = m[1];
    if (map.has(id)) continue;
    const before = s.slice(Math.max(0, m.index - 1500), m.index);
    const after = s.slice(m.index, m.index + 1200);
    const hrefs = [...before.matchAll(/"href":"(https?:\/\/[^"]+)"/g)];
    const href = hrefs.length ? hrefs[hrefs.length - 1][1] : undefined;
    const kids = [...after.matchAll(/"children":"([^"]+)"/g)].map((x) => x[1]);
    const name = kids[0];
    const size = kids.find((k) => /·/.test(k));
    if (href && name) map.set(id, { name, url: href, size });
  }
  return map;
}

/* ---------------- 스냅샷 쓰기 ---------------- */

function yamlStr(v) {
  return JSON.stringify(String(v));
}

function buildSnapshot(entry, body, fetched) {
  const { page } = urls(entry.url);
  let text = body;
  const h1 = text.match(/^#\s+(.+)$/m);
  const title = entry.title || (h1 ? h1[1].trim() : entry.slug);
  if (h1) text = text.replace(/^#\s+.+$/m, `# ${title}`);
  else text = `# ${title}\n\n${text}`;
  const fm = ["---", `title: ${yamlStr(title)}`, `source: ${page}`, `fetched: ${fetched}`, "---", ""].join("\n");
  const note = `> NUCODE WIKI 스냅샷 (원문 영어). 원본: ${page} · 수집일: ${fetched}\n`;
  // 첫 제목 바로 아래에 출처 줄을 넣는다
  text = text.replace(/^(#\s+.+\n)/m, `$1\n${note}`);
  return fm + text;
}

function stripVolatile(s) {
  return s.replace(/^fetched: .*$/m, "").replace(/수집일: \d{4}-\d{2}-\d{2}/, "");
}

/* ---------------- llms.txt 탐색 ---------------- */

async function discover(index) {
  const txt = await get(LLMS_URL);
  const known = new Set(index.map((e) => urls(e.url).page));
  const found = [];
  for (const m of txt.matchAll(/^- \[([^\]]+)\]\((https:\/\/nucode\.gitbook\.io\/nuseries\/[^)]+)\)(?::\s*(.*))?$/gm)) {
    const [, title, url, desc = ""] = m;
    const { page } = urls(url);
    if (known.has(page)) continue;
    if (!`${title} ${page} ${desc}`.includes("40")) continue;
    known.add(page);
    found.push({ slug: slugFromUrl(page), url: page, title: title.replace(/\\_/g, "_") });
  }
  return found;
}

/* ---------------- main ---------------- */

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (opt.help) {
    console.log(HELP);
    process.exit(opt.bad ? 2 : 0);
  }
  if (typeof fetch !== "function") {
    console.error("Node 20 이상이 필요합니다 (전역 fetch 없음).");
    process.exit(2);
  }
  const fetched = opt.date ?? today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fetched)) {
    console.error(`--date 형식이 잘못되었습니다: ${fetched}`);
    process.exit(2);
  }

  let index = [];
  if (fs.existsSync(INDEX_FILE)) index = JSON.parse(fs.readFileSync(INDEX_FILE, "utf8"));
  if (!Array.isArray(index)) throw new Error("index.json은 [{slug,url,title}] 배열이어야 합니다");

  if (opt.discover) {
    const found = await discover(index);
    if (found.length) {
      console.log(`새 페이지 ${found.length}개 발견:`);
      for (const f of found) console.log(`  + ${f.slug}  ${f.url}`);
      index.push(...found);
      if (!opt.dryRun) fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2) + "\n", "utf8");
    } else console.log("llms.txt에서 새 페이지를 찾지 못했습니다.");
  }

  const targets = opt.only ? index.filter((e) => opt.only.includes(e.slug)) : index;
  if (opt.only) {
    const missing = opt.only.filter((s) => !index.some((e) => e.slug === s));
    if (missing.length) console.error(`index.json에 없는 slug: ${missing.join(", ")}`);
  }
  if (!targets.length) {
    console.log("갱신할 페이지가 없습니다.");
    return;
  }

  let ok = 0;
  let changed = 0;
  const failed = [];
  for (const e of targets) {
    try {
      const { page, md } = urls(e.url);
      const raw = await get(md);
      let files = new Map();
      if (/\{%\s*file\s/.test(raw)) {
        try {
          files = resolveFiles(await get(page));
        } catch (err) {
          console.error(`  (첨부 파일 이름 확인 실패: ${err.message})`);
        }
      }
      const snap = buildSnapshot(e, cleanGitbook(raw, files), fetched);
      const out = path.join(WIKI_DIR, `${e.slug}.md`);
      const prev = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : null;
      const diff = prev === null ? "새 파일" : stripVolatile(prev) === stripVolatile(snap) ? "내용 같음" : "변경됨";
      if (diff !== "내용 같음") changed++;
      if (!opt.dryRun) {
        fs.mkdirSync(WIKI_DIR, { recursive: true });
        fs.writeFileSync(out, snap, "utf8");
      }
      ok++;
      console.log(`${opt.dryRun ? "[dry-run] " : ""}${e.slug}.md  ${diff}`);
    } catch (err) {
      failed.push(e.slug);
      console.error(`실패: ${e.slug} — ${err.message} (기존 스냅샷 유지)`);
    }
  }
  console.log(`\n완료: ${ok}/${targets.length}개 처리, 내용 변경 ${changed}개, 실패 ${failed.length}개${opt.dryRun ? " (dry-run: 파일 쓰기 안 함)" : ""}`);
  if (failed.length) process.exit(1);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err?.stack ?? String(err));
    process.exit(1);
  });
}
