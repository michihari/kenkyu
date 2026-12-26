// Runs queued jobs with the vendored deep-research engine (MIT, David Zhang) and saves reports to Supabase.
import { createClient } from '@supabase/supabase-js';
import { deepResearch, writeFinalReport } from '../engine/deep-research';
import { analyzeDocuments } from './documents';
import { refineReport } from './refine';
import { defaultModelName, setModel } from '../engine/ai/providers';

const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!);
const lines: string[] = [];
const origLog = console.log;
console.log = (...a: unknown[]) => {
  const s = a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  lines.push(`${new Date().toISOString().slice(11, 19)} ${s.slice(0, 300)}`);
  origLog(...a);
};

async function runJob(job: any) {
  lines.length = 0;
  const flush = async (status?: string) => {
    const { error } = await sb.from('jobs').update({ log: lines.slice(-150).join('\n'), ...(status ? { status, finished_at: new Date().toISOString() } : {}) }).eq('id', job.id);
    if (error) origLog(`ログを保存できません: ${error.message}`);
  };
  console.log(`開始しました（${job.mode === 'documents' ? '文献分析' : 'ウェブ調査'}）`);
  const started = await sb.from('jobs').update({ status: 'running' }).eq('id', job.id);
  if (started.error) throw new Error(`依頼を更新できません: ${started.error.message}`);
  await flush();
  const timer = setInterval(() => flush(), 10_000);
  try {
    const model = job.model || defaultModelName;
    setModel(model);
    const { learnings, visitedUrls } = job.mode === 'documents'
      ? await analyzeDocuments(sb, job, model)
      : await deepResearch({ query: job.query, breadth: job.breadth, depth: job.depth });
    console.log('Writing final report...');
    // Command A は出力の上限が小さいので、長さを指定する
    const prompt = model.startsWith('command') ? `${job.query}\n\nKeep the report within 6000 Japanese characters.` : job.query;
    const draft = await writeFinalReport({ prompt, learnings, visitedUrls });
    const body = await refineReport(prompt, learnings, draft, job.rounds ?? 2);
    await sb.from('reports').insert({ job_id: job.id, owner: job.owner, title: job.title, body_md: body, model });
    clearInterval(timer);
    await flush('done');
  } catch (e: any) {
    console.log('FAILED:', e?.message ?? e);
    clearInterval(timer);
    await flush('failed');
  }
}

(async () => {
  const all = await sb.from('jobs').select('status');
  if (all.error) throw new Error(`Supabaseから依頼を読めません: ${all.error.message}`);
  origLog('依頼の状態:', all.data.map(j => j.status).join(', ') || '依頼なし');
  while (true) {
    const { data, error } = await sb.from('jobs').select('*').eq('status', 'queued').order('created_at').limit(1);
    if (error) throw new Error(`Supabaseから依頼を読めません: ${error.message}`);
    if (!data.length) break;
    await runJob(data[0]);
  }
  origLog('ワーカーを終了します');
})().catch(e => {
  console.error(e.message ?? e);
  process.exit(1);
});
