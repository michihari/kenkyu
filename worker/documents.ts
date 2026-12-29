// アップロードされた文献を読み、知見を抽出する。抽出結果は documents.learnings に保存し、次回以降は再利用する。
import { generateObject } from 'ai';
import mammoth from 'mammoth';
import pLimit from 'p-limit';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { o3MiniModel } from '../engine/ai/providers';
import { RecursiveCharacterTextSplitter } from '../engine/ai/text-splitter';
import { systemPrompt } from '../engine/prompt';

const CHUNK_CHARS = 30_000; // 1チャンクの文字数
const MAX_CHUNKS = 20; // 1文献あたりの上限（超えた分は読み飛ばす）

export async function readFileText(name: string, buf: Buffer): Promise<string> {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    return (await extractText(pdf, { mergePages: true })).text;
  }
  if (ext === 'docx') return (await mammoth.extractRawText({ buffer: buf })).value;
  return buf.toString('utf8');
}

async function extractLearnings(name: string, text: string): Promise<string[]> {
  const chunks = new RecursiveCharacterTextSplitter({ chunkSize: CHUNK_CHARS, chunkOverlap: 0 })
    .splitText(text).slice(0, MAX_CHUNKS);
  const out: string[] = [];
  for (const [i, c] of chunks.entries()) {
    console.log(`  ${name}: ${i + 1}/${chunks.length} 区分を分析中（${c.length}文字）`);
    const res = await generateObject({
      model: o3MiniModel,
      maxRetries: 6, // 回数制限(429)は待って再試行
      abortSignal: AbortSignal.timeout(600_000),
      system: systemPrompt(),
      prompt: `次の文献「${name}」の本文から、主張・根拠・手法・結論・数値・固有名詞・日付を、情報密度が高く簡潔な知見として最大8件、日本語で抽出してください。本文にないことは書かないこと。\n\n<content>\n${c}\n</content>`,
      schema: z.object({ learnings: z.array(z.string()).describe('max 8 learnings') }),
    });
    out.push(...res.object.learnings);
  }
  return out.map(l => `[${name}] ${l}`);
}

// 知見はAIごとに別々に保存し、他のAIの抽出結果は使わない
const cacheOf = (d: any): Record<string, string[]> =>
  d.learnings && !Array.isArray(d.learnings) ? d.learnings : {};

export async function analyzeDocuments(sb: SupabaseClient, job: any, model: string) {
  const { data: docs } = await sb.from('documents').select('*').in('id', job.doc_ids ?? []);
  if (!docs?.length) throw new Error('分析する文献がありません');
  const todo = docs.filter(d => !cacheOf(d)[model]);
  console.log(`文献 ${docs.length}件（新規に分析: ${todo.length}件）`);
  const limit = pLimit(1); // 無料枠の回数制限に当たらないよう、1件ずつ処理する
  let n = 0;
  await Promise.all(todo.map(d => limit(async () => {
    try {
      const { data, error } = await sb.storage.from('documents').download(d.path);
      if (error || !data) throw new Error(error?.message ?? 'ダウンロードに失敗しました');
      const text = (await readFileText(d.name, Buffer.from(await data.arrayBuffer()))).trim();
      if (text.length < 200) throw new Error('テキストを取得できません（スキャンPDFの可能性）');
      d.learnings = { ...cacheOf(d), [model]: await extractLearnings(d.name, text) };
      d.status = 'done';
      await sb.from('documents').update({ status: 'done', learnings: d.learnings, error: null }).eq('id', d.id);
    } catch (e: any) {
      d.status = 'failed';
      const reason = [e?.name, e?.message ?? String(e), e?.lastError?.statusCode, e?.lastError?.message].filter(Boolean).join(' / ');
      console.log(`  ${d.name} の失敗理由: ${reason.slice(0, 250)}`);
      await sb.from('documents').update({ status: 'failed', error: reason.slice(0, 300) }).eq('id', d.id);
    }
    console.log(`${++n}/${todo.length} ${d.name} → ${d.status}`);
  })));
  const ok = docs.filter(d => cacheOf(d)[model]);
  if (!ok.length) throw new Error('分析できた文献がありません');
  return { learnings: ok.flatMap(d => cacheOf(d)[model]), visitedUrls: ok.map(d => d.name) };
}
