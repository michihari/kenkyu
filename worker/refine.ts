// 下書きを「査読 → 書き直し」で繰り返し磨く（同じAIが担当するので、AIごとに独立した報告書になる）
import { generateObject } from 'ai';
import { z } from 'zod';
import { o3MiniModel, trimPrompt } from '../engine/ai/providers';
import { systemPrompt } from '../engine/prompt';

export async function refineReport(prompt: string, learnings: string[], draft: string, rounds: number) {
  const cut = draft.lastIndexOf('\n\n## Sources');
  const sources = cut >= 0 ? draft.slice(cut) : '';
  let body = cut >= 0 ? draft.slice(0, cut) : draft;
  const material = trimPrompt(learnings.map(l => `- ${l}`).join('\n'), 80_000);
  const common = () => ({ model: o3MiniModel, system: systemPrompt(), maxRetries: 6, abortSignal: AbortSignal.timeout(300_000) });

  for (let i = 1; i <= rounds; i++) {
    try {
      const base = `依頼:\n${prompt}\n\n根拠となる知見:\n${material}\n\n現在の報告書:\n${body}`;
      const review = await generateObject({
        ...common(),
        prompt: `${base}\n\nあなたは厳しい査読者です。知見にない記述、抜けている重要な論点、矛盾、論理の弱さ、読みにくさを、具体的な改善点として日本語で最大8件挙げてください。`,
        schema: z.object({ issues: z.array(z.string()) }),
      });
      const revised = await generateObject({
        ...common(),
        prompt: `${base}\n\n査読の指摘:\n${review.object.issues.join('\n')}\n\n指摘を反映して、報告書全体を日本語のMarkdownで書き直してください。知見にない事実は加えないこと。`,
        schema: z.object({ reportMarkdown: z.string() }),
      });
      if (revised.object.reportMarkdown.length < body.length * 0.5) {
        console.log(`推敲 ${i}/${rounds}: 書き直しが短すぎるため、前の版を残します`);
        continue;
      }
      body = revised.object.reportMarkdown;
      console.log(`推敲 ${i}/${rounds} 完了（指摘 ${review.object.issues.length}件）`);
    } catch (e: any) {
      console.log(`推敲 ${i} に失敗したため、直前の版を使います: ${e?.message ?? e}`);
      break;
    }
  }
  return body + sources;
}
