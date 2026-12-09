/**
 * SVG → PNG (선택 기능). @resvg/resvg-js(optionalDependency)가 없으면 null을 돌려준다.
 * 한글이 네모(두부)로 깨지지 않도록 OS별 한글 글꼴 파일을 직접 지정한다.
 *
 * 속도: resvg는 글자 묶음마다 글꼴을 다시 읽어 모양을 잡는데, 맑은 고딕처럼 큰 CJK 글꼴은 영문·숫자에서 특히 느리다.
 * 그래서 PNG를 만들 때만 작은 영문 글꼴(Segoe UI/Arial/DejaVu)을 앞에 두고 한글은 한글 글꼴로 넘어가게 한다 (약 2~3배 빠름).
 * HTML/SVG 파일의 글꼴 지정은 그대로 둔다.
 */
import fs from "node:fs";
import path from "node:path";

interface RenderedImage {
  asPng(): Buffer;
}
type ResvgModule = {
  Resvg: new (svg: string | Buffer, opts?: Record<string, unknown>) => { render(): RenderedImage };
  renderAsync?: (svg: string | Buffer, opts?: Record<string, unknown>) => Promise<RenderedImage>;
};

let modPromise: Promise<ResvgModule | null> | undefined;

async function loadResvg(): Promise<ResvgModule | null> {
  if (!modPromise) {
    // 변수로 이름을 넘겨 TypeScript가 선택 의존성의 존재를 요구하지 않게 한다
    const name = "@resvg/resvg-js";
    modPromise = import(name)
      .then((m: any) => (m?.Resvg ? m : m?.default?.Resvg ? m.default : null) as ResvgModule | null)
      .catch((e) => {
        console.error("[nu40] PNG 변환 비활성화 (@resvg/resvg-js 없음):", e?.message ?? e);
        return null;
      });
  }
  return modPromise;
}

interface FontSet {
  family: string;
  files: string[];
}

export interface FontChoice {
  /** 한글 글꼴 */
  korean: FontSet;
  /** 영문·숫자용 작은 글꼴 (없으면 한글 글꼴이 모두 그림) */
  latin?: FontSet;
}

function existing(files: string[]): string[] {
  return files.filter((f) => {
    try {
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  });
}

function firstSet(cands: FontSet[]): FontSet | undefined {
  for (const c of cands) {
    const files = existing(c.files);
    if (files.length) return { family: c.family, files };
  }
  return undefined;
}

let fontCache: FontChoice | null | undefined;

/** 한글 글꼴 찾기: Windows 맑은 고딕 → macOS Apple SD Gothic Neo → 리눅스 Noto/나눔 */
export function koreanFonts(): FontChoice | null {
  if (fontCache !== undefined) return fontCache;
  const win = process.env.WINDIR || process.env.windir || "C:\\Windows";
  const wf = (n: string) => path.join(win, "Fonts", n);
  const korean = firstSet([
    { family: "Malgun Gothic", files: [wf("malgun.ttf"), wf("malgunbd.ttf")] },
    { family: "Apple SD Gothic Neo", files: ["/System/Library/Fonts/AppleSDGothicNeo.ttc", "/System/Library/Fonts/Supplemental/AppleSDGothicNeo.ttc"] },
    { family: "AppleGothic", files: ["/System/Library/Fonts/Supplemental/AppleGothic.ttf", "/Library/Fonts/AppleGothic.ttf"] },
    {
      family: "Noto Sans CJK KR",
      files: [
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc",
      ],
    },
    { family: "NanumGothic", files: ["/usr/share/fonts/truetype/nanum/NanumGothic.ttf", "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf"] },
  ]);
  if (!korean) {
    fontCache = null;
    return null;
  }
  const latin = firstSet([
    { family: "Segoe UI", files: [wf("segoeui.ttf"), wf("segoeuib.ttf")] },
    { family: "Arial", files: [wf("arial.ttf"), wf("arialbd.ttf")] },
    { family: "Arial", files: ["/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/Library/Fonts/Arial.ttf"] },
    { family: "DejaVu Sans", files: ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"] },
  ]);
  fontCache = { korean, latin };
  return fontCache;
}

export async function pngAvailable(): Promise<boolean> {
  return (await loadResvg()) !== null;
}

/**
 * SVG 문자열을 PNG로. 너비는 maxWidth(기본 1600px)를 넘지 않게 맞춘다.
 * resvg가 없거나 변환에 실패하면 null.
 */
export async function svgToPng(svg: string, opts: { maxWidth?: number; scale?: number } = {}): Promise<Buffer | null> {
  const mod = await loadResvg();
  if (!mod) return null;
  try {
    const m = /<svg[^>]*\bwidth="([\d.]+)"/.exec(svg);
    const srcW = m ? Number(m[1]) : 1200;
    const target = Math.round(Math.min(opts.maxWidth ?? 1600, srcW * (opts.scale ?? 1.25)));
    const fonts = koreanFonts();
    let input = svg;
    let font: Record<string, unknown> = { loadSystemFonts: true };
    if (fonts) {
      const files = [...(fonts.latin?.files ?? []), ...fonts.korean.files];
      font = { loadSystemFonts: false, fontFiles: files, defaultFontFamily: fonts.korean.family, sansSerifFamily: fonts.korean.family };
      if (fonts.latin) {
        // 영문·숫자만 있는 글자는 작은 영문 글꼴로(빠름), 한글이 섞인 글자는 한글 글꼴로 직접 (굵기가 유지됨)
        const fam = `'${fonts.latin.family}','${fonts.korean.family}',sans-serif`;
        const kfam = `'${fonts.korean.family}',sans-serif`;
        input = svg
          .replace(/(<svg\b[^>]*?\bfont-family=")[^"]*(")/, `$1${fam}$2`)
          .replace(/<text\b([^>]*)>([\s\S]*?)<\/text>/g, (all, attrs: string, body: string) =>
            /[ᄀ-ᇿ㄰-㆏가-힣①-⓿]/.test(body) && !/font-family=/.test(attrs) ? `<text${attrs} font-family="${kfam}">${body}</text>` : all,
          );
      }
    }
    const options = { font, fitTo: { mode: "width", value: target }, background: "#ffffff", shapeRendering: 2, textRendering: 1, logLevel: "off" };
    // 가능하면 작업 스레드에서 변환 (MCP 서버가 멈추지 않도록)
    const img = mod.renderAsync ? await mod.renderAsync(input, options) : new mod.Resvg(input, options).render();
    return img.asPng();
  } catch (e: any) {
    console.error("[nu40] PNG 변환 실패:", e?.message ?? e);
    return null;
  }
}
