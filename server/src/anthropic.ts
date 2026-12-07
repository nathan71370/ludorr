// « À quoi on joue ? » lu par Claude, quand LLM_API_KEY est une clé Anthropic.
// Même rôle que l'interprète « compatible OpenAI » : traduire la phrase en filtres, sans jamais voir la liste des jeux.
// Toute panne, tout refus ou toute réponse illisible lève une erreur : les mots-clés prennent alors le relais.
import Anthropic from '@anthropic-ai/sdk';
import { systemPrompt } from './interpret.ts';
import type { Interpreter, PickFilters } from './types.ts';

type Reply = { stop_reason: string | null; content: { type: string; text?: string }[] };
/** La seule partie du client dont on se sert : les tests en passent une fausse. */
type Client = { messages: { create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Reply> } };

export interface AnthropicOptions {
  apiKey?: string;
  model: string;
  client?: Client;
  timeoutMs?: number;
}

export function createAnthropicInterpreter({ apiKey, model, client, timeoutMs = 20_000 }: AnthropicOptions): Interpreter {
  // Pas de nouvelle tentative : la pioche ne doit pas faire attendre, et les mots-clés sont là en secours.
  const api: Client = client ?? new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 0 });
  return {
    async interpret(sentence, vocab, today) {
      const res = await api.messages.create({
        model,
        max_tokens: 4000,
        // Une phrase à traduire en quelques clés : inutile de réfléchir longtemps.
        output_config: { effort: 'low' },
        system: systemPrompt(vocab, today),
        messages: [{ role: 'user', content: sentence }],
      });
      if (res.stop_reason === 'refusal') throw new Error('Claude a refusé la demande');
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
      const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
      if (!json) throw new Error('Claude n’a pas répondu en JSON');
      return JSON.parse(json) as PickFilters;
    },
  };
}

export type LlmProvider = 'openai' | 'anthropic';
/** Le fournisseur demandé (LLM_PROVIDER), sinon deviné : une clé Anthropic commence par « sk-ant- ». */
export function providerOf(apiKey: string, asked?: string): LlmProvider {
  const a = asked?.trim().toLowerCase();
  if (a === 'anthropic' || a === 'claude') return 'anthropic';
  if (a) return 'openai';
  return apiKey.startsWith('sk-ant-') ? 'anthropic' : 'openai';
}
