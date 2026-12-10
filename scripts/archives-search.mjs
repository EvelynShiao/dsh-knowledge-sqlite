/**
 * 档案深搜脚本（第三层·对话档案的向量+词法混合检索）。
 *
 * 历史：原版 2026-10-06 随 archives_search 工具（commit 221d4d2）落地于
 * .dsh/archives-search/search.mjs，但该目录不随 dsh-sync 备份组走，机器上丢失后
 * 检索静默降级纯词法（2026-11-10 由会话 transcript + lib/vec.js 嵌入口径 + lib/tools.js
 * 输出契约重建）。权威副本存本仓 scripts/archives-search.mjs，装机位置
 * $DSH_HOME/archives-search/search.mjs（lib/tools.js spawn 调用）。
 *
 * 用法: node search.mjs <query>
 *   env: ARCH_TOPK      返回条数（默认 5，1-20）
 *        ARCH_BRIEF     1=只回坐标+120字预览（省上下文）
 *        ARCH_VARIANTS  2026-12-11 新增：JSON 数组，查询扩展器产出的同义变体。
 *                       给了就把「原文 + 各变体」全部纳入词法榜与向量榜，一起 RRF 融合。
 *                       第一层/第二层都有查询扩展，第三层此前独缺——用户问「上次怎么说的」
 *                       只要字面对不上就查不到，这是三层里最后一块缺口。
 * 输出: stdout 单个 JSON：
 *   { query, mode:'hybrid'|'lexical-fallback', hits, variants, results:[{score,semantic,conv,file,
 *     path,title,part,msgs,lines,speakers,text}], degraded? }
 * 口径（与插件 lib/vec.js、arch_meta 完全一致）：
 *   bge-small-zh-v1.5-q8 · 512 维 · pooling=mean · normalize=true · RRF K=60
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DSH = process.env.DSH_HOME || 'C:/Users/Evelyn/AppData/Local/DeepSeekHarness/.dsh';
const DB = join(DSH, 'knowledge.sqlite');
const VEC = join(DSH, 'work', 'Evelyn', '_vector');
const q = String(process.argv[2] ?? '').trim();
const topk = Math.min(Math.max(Number(process.env.ARCH_TOPK) || 5, 1), 20);
const brief = process.env.ARCH_BRIEF === '1';

/* 查询变体（可选）：解析失败就当没给，绝不影响主查询。 */
let variants = [];
try {
  const raw = process.env.ARCH_VARIANTS;
  if (raw) {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      variants = parsed
        .filter((v) => typeof v === 'string' && v.trim().length >= 2)
        .map((v) => v.trim())
        .slice(0, 4);
    }
  }
} catch { /* 变体坏了不影响主查询 */ }
/* 全部待检索文本：原文永远在第一位。 */
const texts = q ? [q, ...variants] : [];

const db = new DatabaseSync(DB, { readOnly: true });

/* —— 词法榜：FTS5 trigram（先精确短语，再分词 AND，最后 LIKE 兜底）—— */
function lexicalOne(text) {
  let rows = [];
  try {
    rows = db.prepare('SELECT rowid AS id FROM arch_fts WHERE arch_fts MATCH ? LIMIT ?')
      .all(`"${text.replaceAll('"', ' ')}"`, topk * 4);
  } catch { /* 查询不合 FTS 语法 → 走 LIKE */ }
  if (!rows.length) {
    try {
      rows = db.prepare('SELECT rowid AS id FROM arch_fts WHERE arch_fts MATCH ? LIMIT ?')
        .all(text.replaceAll('"', ' '), topk * 4);
    } catch { /* 仍不合语法 → LIKE */ }
  }
  if (!rows.length) {
    rows = db.prepare('SELECT id FROM arch_chunks WHERE text LIKE ? LIMIT ?').all(`%${text}%`, topk * 4);
  }
  return rows.map((r, i) => ({ id: r.id, rank: i + 1 }));
}

/* 每个文本一个词法榜（各取 topk*4，融合时看名次不看条数）。 */
function lexicalAll(list) {
  return list.map((text) => lexicalOne(text));
}

/* —— 向量榜：查询向量 × arch_vec 全表余弦（向量已归一化，点积即余弦）——
   2026-12-11 改批量：模型只加载一次、全表只读一次，对每个文本各算一个榜。
   原来每个 query 都要重新加载 pipeline（~400ms），多变体下会拖成几秒。 */
async function vectorAll(list) {
  if (list.length === 0) return [];
  const mod = await import(pathToFileURL(join(VEC, 'node_modules', '@huggingface', 'transformers', 'dist', 'transformers.node.mjs')).href);
  mod.env.allowRemoteModels = false;
  mod.env.localModelPath = VEC;
  const pipe = await mod.pipeline('feature-extraction', 'model', { dtype: 'q8', device: 'cpu' });
  const queryVecs = [];
  for (const text of list) {
    const out = await pipe(text, { pooling: 'mean', normalize: true });
    queryVecs.push(Float32Array.from(out.data));
  }
  const rows = db.prepare('SELECT id, vec FROM arch_vec').all();
  const chunkVecs = rows.map((r) => ({
    id: r.id,
    v: new Float32Array(r.vec.buffer.slice(r.vec.byteOffset, r.vec.byteOffset + r.vec.byteLength)),
  }));
  return queryVecs.map((qv) => {
    const scored = [];
    for (const c of chunkVecs) {
      let s = 0;
      const n = Math.min(qv.length, c.v.length);
      for (let i = 0; i < n; i++) s += qv[i] * c.v[i];
      scored.push({ id: c.id, score: s });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topk * 4).map((r, i) => ({ id: r.id, rank: i + 1, score: r.score }));
  });
}

/* —— RRF 融合（K=60，与 lib/vec.js rrfFuse 同参）—— */
function rrfFuse(lists) {
  const agg = new Map();
  for (const list of lists) {
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const { id } = list[i];
      agg.set(id, (agg.get(id) || 0) + 1 / (60 + i + 1));
    }
  }
  return [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, topk).map(([id, score]) => ({ id, score }));
}

const sel = db.prepare('SELECT conv, file, title, partner, part, msg_from, msg_to, line_from, line_to, speakers, text FROM arch_chunks WHERE id = ?');
function hydrate(id, score, semantic) {
  const c = sel.get(id);
  if (!c) return null;
  return {
    score: Number(score.toFixed(5)),
    semantic: Number((semantic ?? 0).toFixed(4)),
    conv: c.conv,
    file: c.file,
    path: '聊天记录/' + c.file,
    title: c.title,
    part: c.part,
    msgs: `${c.msg_from}-${c.msg_to}`,
    lines: `${c.line_from}-${c.line_to}`,
    speakers: c.speakers,
    text: brief ? c.text.slice(0, 120) + '…' : (c.text.length > 900 ? c.text.slice(0, 900) + '…' : c.text),
  };
}

let mode = 'hybrid';
let degraded;
try {
  const lexLists = texts.length > 0 ? lexicalAll(texts) : [];
  const vecLists = texts.length > 0 ? await vectorAll(texts) : [];
  const fused = rrfFuse([...lexLists, ...vecLists]);
  /* semantic 字段取「原文那个榜」的分数，保持与单查询版语义一致（变体分数不冒充原文分数）。 */
  const semById = new Map((vecLists[0] ?? []).map((v) => [v.id, v.score]));
  const results = fused.map((r) => hydrate(r.id, r.score, semById.get(r.id) ?? 0)).filter(Boolean);
  console.log(JSON.stringify({ query: q, mode, variants: variants.length, hits: results.length, results }));
} catch (error) {
  /* 向量侧任何失败（运行时缺失/加载失败/手机端）→ 静默退纯词法，degraded 注明原因 */
  mode = 'lexical-fallback';
  degraded = String(error?.message ?? error).slice(0, 200);
  const lexLists = texts.length > 0 ? lexicalAll(texts) : [];
  const results = rrfFuse(lexLists).map((r) => hydrate(r.id, r.score, 0)).filter(Boolean);
  console.log(JSON.stringify({ query: q, mode, variants: variants.length, hits: results.length, results, degraded }));
}
