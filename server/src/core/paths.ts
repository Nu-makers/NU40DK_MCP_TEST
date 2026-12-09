import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)); // .../server/dist/core

function firstExisting(cands: (string | undefined)[]): string | undefined {
  for (const c of cands) {
    if (c && fs.existsSync(c)) return path.resolve(c);
  }
  return undefined;
}

/** 지식 베이스 루트 (knowledge/). 환경변수 NU40_KNOWLEDGE_DIR로 덮어쓸 수 있음 */
export function knowledgeDir(): string {
  const found = firstExisting([
    process.env.NU40_KNOWLEDGE_DIR,
    path.resolve(here, "../../../knowledge"), // repo: server/dist/core -> knowledge
    path.resolve(here, "../../knowledge"), // bundle: dist/core -> ../knowledge
    path.resolve(here, "../knowledge"),
  ]);
  if (!found) throw new Error("knowledge 폴더를 찾지 못했습니다. NU40_KNOWLEDGE_DIR 환경변수로 경로를 지정하세요.");
  return found;
}

/**
 * 추가 지식 폴더 (확장용). 사용자가 직접 센서·예제를 추가할 수 있다.
 *  - NU40_EXTRA_KNOWLEDGE (여러 개는 OS 경로 구분자로)
 *  - <프로젝트 폴더>/.nu40/knowledge
 * 각 폴더는 knowledge/와 같은 구조(sensors/catalog/*.json, examples/<name>/ 등)를 따른다.
 */
export function extraKnowledgeDirs(): string[] {
  const dirs: string[] = [];
  const env = process.env.NU40_EXTRA_KNOWLEDGE;
  if (env) dirs.push(...env.split(path.delimiter).filter(Boolean));
  dirs.push(path.join(projectsDir(), ".nu40", "knowledge"));
  return dirs.filter((d) => fs.existsSync(d)).map((d) => path.resolve(d));
}

let cachedProjects: string | undefined;

/** 학생 스케치 폴더 루트. 기본: <문서>/NU40-Projects */
export function projectsDir(): string {
  if (cachedProjects) return cachedProjects;
  if (process.env.NU40_PROJECTS_DIR) {
    cachedProjects = path.resolve(process.env.NU40_PROJECTS_DIR);
    return cachedProjects;
  }
  // Arduino IDE 설정의 sketchbook(directories.user)이 있으면 같은 '문서' 폴더를 사용 (OneDrive 문서 폴더 대응)
  const ideCfg = path.join(os.homedir(), ".arduinoIDE", "arduino-cli.yaml");
  try {
    const txt = fs.readFileSync(ideCfg, "utf8");
    const m = txt.match(/^\s*user:\s*(.+)$/m);
    if (m) {
      const user = m[1].trim().replace(/^["']|["']$/g, "");
      const docs = path.dirname(user);
      if (fs.existsSync(docs)) {
        cachedProjects = path.join(docs, "NU40-Projects");
        return cachedProjects;
      }
    }
  } catch {
    /* ignore */
  }
  const docs = firstExisting([path.join(os.homedir(), "Documents"), path.join(os.homedir(), "OneDrive", "Documents")]);
  cachedProjects = path.join(docs ?? os.homedir(), "NU40-Projects");
  return cachedProjects;
}

export function ensureDir(p: string): string {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

/** target이 root 안에 있는지 (스케치 폴더 밖 쓰기 금지용) */
export function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** 스케치 이름 정규화: 영문/숫자/_/- 만 허용 (Arduino 규칙) */
export function safeSketchName(name: string): string {
  const spaced = name.trim().replace(/\s+/g, "_");
  const bad = spaced.match(/[^A-Za-z0-9_\-]/g);
  if (bad) {
    // 조용히 글자를 지우면 학생이 자기 스케치를 못 알아본다 → 영어 이름으로 다시 정하게 안내
    throw new Error(
      `스케치 이름에는 영어, 숫자, _, - 만 쓸 수 있어요 (사용할 수 없는 글자: ${[...new Set(bad)].join(" ")}). ` +
        `Arduino는 한글 폴더 이름을 쓸 수 없어요. 영어로 다시 지어 주세요. 예: "내 첫 LED" → my_first_led`,
    );
  }
  const cleaned = spaced;
  if (!cleaned) throw new Error("스케치 이름은 영문, 숫자, _, - 만 사용할 수 있습니다. 예: my_first_led");
  return /^[0-9]/.test(cleaned) ? `S_${cleaned}` : cleaned;
}
