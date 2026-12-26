import { createCohere } from '@ai-sdk/cohere';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI, type OpenAIProviderSettings } from '@ai-sdk/openai';
import { getEncoding } from 'js-tiktoken';

import { RecursiveCharacterTextSplitter } from './text-splitter';

interface CustomOpenAIProviderSettings extends OpenAIProviderSettings {
  baseURL?: string;
}

// Providers
const openai = createOpenAI({
  apiKey: process.env.OPENAI_KEY!,
  baseURL: process.env.OPENAI_ENDPOINT || 'https://api.openai.com/v1',
} as CustomOpenAIProviderSettings);

// [Research Desk patch] Gemini is used when GEMINI_KEY is set
const useGemini = !!process.env.GEMINI_KEY;
const google = createGoogleGenerativeAI({ apiKey: process.env.GEMINI_KEY });
const mistral = createMistral({ apiKey: process.env.MISTRAL_KEY });
const isMistral = (name: string) =>
  !name.includes('/') && /^(mistral|magistral|ministral|open-mistral)/.test(name);
const cohere = createCohere({ apiKey: process.env.COHERE_KEY });
const isCohere = (name: string) => !name.includes('/') && /^(command|c4ai)/.test(name);
export const defaultModelName = useGemini
  ? process.env.GEMINI_MODEL || 'gemini-3.8-flash'
  : process.env.MISTRAL_KEY
    ? 'mistral-medium-latest'
    : process.env.COHERE_KEY
      ? 'command-a-03-2025'
      : process.env.OPENAI_MODEL || 'o3-mini';
const customModel = defaultModelName;

// Models

const buildModel = (name: string) =>
  isCohere(name)
    ? cohere(name)
    : isMistral(name)
    ? mistral(name)
    : name.startsWith('gemini')
      ? google(name, { structuredOutputs: true })
      : openai(name, {
    reasoningEffort: name.startsWith('o') ? 'medium' : undefined,
    structuredOutputs: true,
  });

// [Research Desk patch] allow switching the model per job
export let o3MiniModel = buildModel(customModel);
export function setModel(name: string) {
  o3MiniModel = buildModel(name);
}

const MinChunkSize = 140;
const encoder = getEncoding('o200k_base');

// trim prompt to maximum context size
export function trimPrompt(
  prompt: string,
  contextSize = Number(process.env.CONTEXT_SIZE) || 128_000,
) {
  if (!prompt) {
    return '';
  }

  const length = encoder.encode(prompt).length;
  if (length <= contextSize) {
    return prompt;
  }

  const overflowTokens = length - contextSize;
  // on average it's 3 characters per token, so multiply by 3 to get a rough estimate of the number of characters
  const chunkSize = prompt.length - overflowTokens * 3;
  if (chunkSize < MinChunkSize) {
    return prompt.slice(0, MinChunkSize);
  }

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize,
    chunkOverlap: 0,
  });
  const trimmedPrompt = splitter.splitText(prompt)[0] ?? '';

  // last catch, there's a chance that the trimmed prompt is same length as the original prompt, due to how tokens are split & innerworkings of the splitter, handle this case by just doing a hard cut
  if (trimmedPrompt.length === prompt.length) {
    return trimPrompt(prompt.slice(0, chunkSize), contextSize);
  }

  // recursively trim until the prompt is within the context size
  return trimPrompt(trimmedPrompt, contextSize);
}
