import { GoogleGenAI } from '@google/genai';
import { functionDeclarations, executeTool } from './tools';
import { SYSTEM_INSTRUCTION } from './systemInstruction';
import { loadEnv } from './env';

export interface TraceStep {
  step: number;
  type: 'model_text' | 'tool_call' | 'tool_result' | 'model_switch';
  name?: string;
  args?: unknown;
  result?: unknown;
  error?: string | null;
  text?: string;
}

export interface AgentRun {
  text: string;
  trace: TraceStep[];
  steps: number;
  model: string;
}

/** Models tried in order when the first one is unavailable or out of quota. */
// Gemini 3.x models accept the function-response shape this SDK sends.
// Gemini 4 models expect a different tool-response schema, so they are not in
// the default chain until that migration is done.
const DEFAULT_CHAIN = [
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
];

function isTransient(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err);
  return (
    msg.includes('UNAVAILABLE') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('Deadline expired') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timeout')
  );
}

function isUnavailable(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err);
  return (
    isTransient(err) ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('404') ||
    msg.includes('not found for API version') ||
    msg.includes('is not supported')
  );
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function attempt(ai: GoogleGenAI, model: string, userMessage: string, maxSteps: number, trace: TraceStep[]): Promise<AgentRun> {
  const contents: any[] = [{ role: 'user', parts: [{ text: userMessage }] }];

  for (let step = 1; step <= maxSteps; step++) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations }],
        temperature: 0.2,
      },
    });

    const content = response.candidates?.[0]?.content;
    if (content) contents.push(content);

    const text = response.text;
    if (text) trace.push({ step, type: 'model_text', text });

    const calls = response.functionCalls ?? [];
    if (calls.length === 0) {
      return { text: text ?? '', trace, steps: step, model };
    }

    const responseParts: any[] = [];
    for (const call of calls) {
      const name = call.name ?? '';
      const args = (call.args ?? {}) as Record<string, unknown>;
      trace.push({ step, type: 'tool_call', name, args });
      let result: unknown;
      let error: string | null = null;
      try {
        result = executeTool(name, args);
      } catch (e) {
        error = (e as Error).message;
        result = { error, action_taken: false };
      }
      trace.push({ step, type: 'tool_result', name, result, error });
      responseParts.push({ functionResponse: { id: call.id, name, response: result } });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return { text: 'Stopped: step limit reached without a final answer.', trace, steps: maxSteps, model };
}

export async function runAgent(userMessage: string, opts: { model?: string; maxSteps?: number } = {}): Promise<AgentRun> {
  loadEnv();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set. Put your key in the .env file in this folder (GEMINI_API_KEY=...), then run again.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 60000, retryOptions: { attempts: 1 } },
  });
  const maxSteps = opts.maxSteps ?? 8;

  const preferred = opts.model ?? process.env.GEMINI_MODEL;
  const chain = Array.from(new Set([preferred, ...DEFAULT_CHAIN].filter(Boolean) as string[]));

  const trace: TraceStep[] = [];
  let lastError: unknown = null;

  for (let i = 0; i < chain.length; i++) {
    const model = chain[i];
    for (let tryNo = 1; tryNo <= 2; tryNo++) {
      try {
        if (i > 0 || tryNo > 1) trace.push({ step: 0, type: 'model_switch', text: 'Trying ' + model + ' (attempt ' + tryNo + ')' });
        console.log('  ... calling ' + model + (tryNo > 1 ? ' (retry)' : ''));
        return await attempt(ai, model, userMessage, maxSteps, trace);
      } catch (err) {
        lastError = err;
        if (!isUnavailable(err)) throw err;
        console.log('  ... ' + model + ' unavailable: ' + String((err as Error).message).slice(0, 90));
        if (isTransient(err) && tryNo === 1) {
          await sleep(2500);
          continue;
        }
        break; // move to the next model
      }
    }
  }
  throw lastError ?? new Error('No Gemini model was reachable.');
}
