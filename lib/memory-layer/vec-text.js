/* 第一层（长期记忆）向量化口径——纯函数，零依赖。
 *
 * 为什么单独成文件（2026-12-09）：
 *   嵌入口径被两处使用——① 存量回填脚本 work/1/_memory-vec-backfill.mjs（离线批量）；
 *   ② memory.js 的写入/召回路径（在线增量）。放在 memory-layer/ 内、只做纯字符串处理，
 *   两边 import 同一份，避免口径漂移（口径一旦不一致，新旧向量就不可比）。
 *   本文件刻意不 import 任何宿主包：memory-layer/ 子目录拿不到 ESM 解析，
 *   只能引用 node 内建与同目录文件。
 *
 * 模型事实（2026-12-09 实测，勿凭直觉改预算）：
 *   bge-small-zh-v1.5-q8 · 512 token 窗口 · token/字符 比 p50=0.508、最坏 0.903。
 *   记忆正文 p50=1318 字、max=4208 字 → 单条塞进一段必然被静默截断（243/275 超限），
 *   所以改为一条记忆切多段、每段独立向量（multivector），召回时取最大相似度。
 */

/** 每段字符上限：512 token ÷ 0.9（最坏 token/字符比）≈ 568，取 550 留余量。 */
export const SEGMENT_CHAR_BUDGET = 550;
/** head（目录+标签+对象）字符上限：占首段预算，不单列向量。 */
const HEAD_CHAR_BUDGET = 120;
/** 单条记忆最多切几段（正文 max 4208 字 → 9 段；留到 10 封顶防异常值）。 */
export const MAX_SEGMENTS = 10;

const squeeze = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** 严格 JSON 结构化 body → { paths, symbols, content, pitfall, extra }；非结构体返回 undefined。
 *  与 memory.js 的 parseStructuredMemoryBody 同语义，但这里不依赖那 6000 行文件。 */
export function parseStructuredBody(text) {
  const raw = String(text ?? '').trim();
  if (!raw.startsWith('{')) return undefined;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return undefined; }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const pick = (...keys) => {
    for (const key of keys) {
      const value = parsed[key];
      if (typeof value === 'string' && value.trim() !== '') return value.trim();
      if (Array.isArray(value)) {
        const joined = value.filter((x) => typeof x === 'string' && x.trim() !== '').join(' ');
        if (joined !== '') return joined;
      }
    }
    return '';
  };
  const known = new Set(['位置', 'paths', '对象', 'symbols', '内容', 'content', '踩坑', 'pitfall']);
  const extra = Object.entries(parsed)
    .filter(([key, value]) => !known.has(key) && typeof value === 'string' && value.trim() !== '')
    .map(([, value]) => value.trim())
    .join(' ');
  return {
    paths: pick('位置', 'paths'),
    symbols: pick('对象', 'symbols'),
    content: pick('内容', 'content'),
    pitfall: pick('踩坑', 'pitfall'),
    extra
  };
}

/** 正文流：结构化体取「内容 + 踩坑 + 未知字段」，纯文本记忆取原文。
 *  「位置」（文件路径）刻意剔除——语义贡献低，且词法腿（memory_fts.tokens）已能精确命中路径。 */
function flowOf(body) {
  const structured = parseStructuredBody(body);
  if (structured === undefined) return squeeze(body);
  return squeeze([structured.content, structured.pitfall, structured.extra].filter(Boolean).join('\n'));
}

/** 语义锚点：目录名 + 标签 + 对象符号。放在首段前，提升「按标签/符号查」的命中率。 */
function headOf({ tag_names: tagNames, directory_name: directoryName, body }) {
  const structured = parseStructuredBody(body);
  const parts = [squeeze(directoryName), squeeze(tagNames), structured?.symbols ?? ''].filter(Boolean);
  const head = parts.join(' | ');
  return head.length > HEAD_CHAR_BUDGET ? head.slice(0, HEAD_CHAR_BUDGET) : head;
}

/** 从 rest 里切出不超过 size 的一段：优先在 [size*0.6, size] 内最靠后的句末标点断开。
 *  返回 [chunk, remaining]；rest 短于 size 时整段返回。 */
function cutOne(text, size) {
  const rest = String(text ?? '').trim();
  if (rest.length <= size) return [rest, ''];
  let cut = size;
  const from = Math.floor(size * 0.6);
  const window = rest.slice(from, size);
  const matches = [...window.matchAll(/[。；！？!?;\n]/g)];
  if (matches.length > 0) cut = from + matches[matches.length - 1].index + 1;
  return [rest.slice(0, cut).trim(), rest.slice(cut).trim()];
}

/**
 * 一条记忆 → 待向量化文本段数组（每条独立 embed）。
 * 入参：{ body, tag_names?, directory_name? }
 * 出参：string[]（至少 1 段；空正文返回 []）
 */
export function embedSegmentsOf(row) {
  const body = String(row?.body ?? '');
  const head = headOf({ body, tag_names: row?.tag_names, directory_name: row?.directory_name });
  const flow = flowOf(body);
  if (flow === '') return head === '' ? [] : [head];
  /* 首段吃掉 head（标签/符号密度最高），预算相应减少；之后每段用满预算。 */
  const segments = [];
  const firstBudget = Math.max(160, SEGMENT_CHAR_BUDGET - head.length);
  const [firstChunk, afterFirst] = cutOne(flow, firstBudget);
  segments.push(head === '' ? firstChunk : `${head} | ${firstChunk}`);
  let rest = afterFirst;
  while (rest !== '' && segments.length < MAX_SEGMENTS) {
    const [chunk, remaining] = cutOne(rest, SEGMENT_CHAR_BUDGET);
    if (chunk === '') break;
    segments.push(chunk);
    rest = remaining;
  }
  return segments.filter((s) => s !== '');
}
