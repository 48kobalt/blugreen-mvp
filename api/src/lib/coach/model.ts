import { DefaultAzureCredential, getBearerTokenProvider } from '@azure/identity';
import { AzureOpenAI } from 'openai';
import { HttpError } from '../errors.js';

// The chat model behind the coach: the environment's gpt-4.1-mini deployment in Foundry, reached
// with the API's managed identity (key access is off). Tests swap in a scripted model.

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolDef {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ModelRequest {
  messages: ChatMessage[];
  tools: ToolDef[];
  /** JSON schema the final answer must follow. */
  answerSchema: Record<string, unknown>;
  /** Aborted when the question's time budget runs out (REL-01). */
  signal?: AbortSignal;
}

/** Either the model wants tools run, or it has answered (JSON text matching answerSchema). */
export type ModelTurn = { toolCalls: ToolCall[]; content?: undefined } | { content: string; toolCalls?: undefined };

export interface ChatModel {
  complete(req: ModelRequest): Promise<ModelTurn>;
}

let client: AzureOpenAI | undefined;

function azure(): AzureOpenAI {
  if (client) return client;
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
  if (!endpoint || !process.env.CHAT_DEPLOYMENT) {
    throw new HttpError(503, 'coach_not_configured', 'The coach is not set up yet (AZURE_OPENAI_ENDPOINT, CHAT_DEPLOYMENT)');
  }
  const credential = new DefaultAzureCredential({ managedIdentityClientId: process.env.AZURE_CLIENT_ID });
  client = new AzureOpenAI({
    endpoint,
    azureADTokenProvider: getBearerTokenProvider(credential, 'https://cognitiveservices.azure.com/.default'),
    apiVersion: '2024-10-21',
    // REL-01: the SDK defaults (10 minutes, 2 retries) far exceed Static Web Apps' 45 s limit on
    // /api calls. ask() also passes an abort signal for its whole budget.
    timeout: 25_000,
    maxRetries: 1,
  });
  return client;
}

const azureModel: ChatModel = {
  async complete({ messages, tools, answerSchema, signal }) {
    const r = await azure().chat.completions.create(
      {
      model: process.env.CHAT_DEPLOYMENT!,
      // The SDK's message and tool types match these shapes.
      messages: messages as never,
      tools: tools as never,
      tool_choice: 'auto',
      parallel_tool_calls: true,
      response_format: { type: 'json_schema', json_schema: { name: 'coach_answer', strict: true, schema: answerSchema } },
      temperature: 0.2,
      max_tokens: 700,
      },
      { signal },
    );
    const m = r.choices[0]?.message;
    if (m?.tool_calls?.length) return { toolCalls: m.tool_calls as ToolCall[] };
    return { content: m?.content ?? '' };
  },
};

let current: ChatModel | undefined;

export function model(): ChatModel {
  return current ?? azureModel;
}

export function setModelForTests(m: ChatModel | undefined): void {
  current = m;
}
