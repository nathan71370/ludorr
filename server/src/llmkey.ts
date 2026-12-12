// The key of the model that reads "What are we playing?" belongs to each member: they paste their own
// (a free Groq key is enough), it is stored encrypted with SECRET_KEY and only ever serves their own requests.
import type { Hono } from 'hono';
import { body, fail, type Ctx } from './app.ts';
import { createAnthropicInterpreter, providerOf } from './anthropic.ts';
import { viewerOf, type Viewer } from './auth.ts';
import { decrypt, encrypt } from './crypto.ts';
import { m } from './i18n.ts';
import { createLlmInterpreter } from './interpret.ts';
import type { Interpreter } from './types.ts';

export const LLM_PROVIDERS = ['groq', 'anthropic', 'custom'] as const;
export type LlmKeyProvider = (typeof LLM_PROVIDERS)[number];
export type LlmConfig = { provider: LlmKeyProvider; apiKey: string; model: string | null; baseUrl: string | null };
/** What the settings page is told: never the key itself, only its last characters. */
export type LlmKeyState = { available: boolean; exists: boolean; provider: LlmKeyProvider | null; model: string | null; baseUrl: string | null; hint: string | null };
/** The instance-wide key of earlier versions (LLM_API_KEY…), kept only to be handed over once. */
export type LegacyLlm = { apiKey: string; provider?: string; baseUrl?: string; model?: string };

export const GROQ_URL = 'https://api.groq.com/openai/v1';
export const DEFAULT_MODELS = { groq: 'openai/gpt-oss-20b', anthropic: 'claude-opus-5-5' } as const;

export function buildInterpreter(cfg: LlmConfig): Interpreter {
  if (cfg.provider === 'anthropic') return createAnthropicInterpreter({ apiKey: cfg.apiKey, model: cfg.model ?? DEFAULT_MODELS.anthropic });
  return createLlmInterpreter({ baseUrl: cfg.provider === 'groq' ? GROQ_URL : cfg.baseUrl!, apiKey: cfg.apiKey, model: cfg.model ?? DEFAULT_MODELS.groq });
}

/** A key says where it comes from: `gsk_…` is Groq, `sk-ant-…` is Anthropic. */
export function guessProvider(apiKey: string): LlmKeyProvider | null {
  return apiKey.startsWith('sk-ant-') ? 'anthropic' : apiKey.startsWith('gsk_') ? 'groq' : null;
}

/** A member-chosen address is fetched by the server: only public https hosts, never the server's own network. */
export function publicHttpsUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (!host.includes('.') || host.includes(':') || host.startsWith('[') || /^[\d.]+$/.test(host)) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid)$/.test(host)) return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

type Row = { provider: string; secret: string; model: string | null; base_url: string | null; updated_at: number };
const rowOf = (ctx: Ctx, userId: number) => ctx.db.prepare('SELECT provider, secret, model, base_url, updated_at FROM llm_keys WHERE user_id = ?').get(userId) as Row | undefined;

const cache = new WeakMap<object, Map<number, { at: number; interpreter: Interpreter }>>();
const cacheOf = (ctx: Ctx) => cache.get(ctx.db) ?? cache.set(ctx.db, new Map()).get(ctx.db)!;

/** Keeps (or replaces) the key of a member. */
export function saveLlmKey(ctx: Ctx, userId: number, cfg: LlmConfig): void {
  ctx.db.prepare('INSERT INTO llm_keys (user_id, provider, secret, model, base_url, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET provider = excluded.provider, secret = excluded.secret, model = excluded.model, base_url = excluded.base_url, updated_at = excluded.updated_at')
    .run(userId, cfg.provider, encrypt(cfg.apiKey, ctx.secretKey!), cfg.model, cfg.baseUrl, ctx.now());
  cacheOf(ctx).delete(userId);
}

/** The member's own interpreter, or nothing when they have no key (or it can no longer be read). */
export function interpreterOf(ctx: Ctx, userId: number): Interpreter | undefined {
  if (!ctx.secretKey) return undefined;
  const row = rowOf(ctx, userId);
  if (!row) return undefined;
  const known = cacheOf(ctx).get(userId);
  if (known?.at === row.updated_at) return known.interpreter;
  try {
    const interpreter = (ctx.llmFactory ?? buildInterpreter)({ provider: row.provider as LlmKeyProvider, apiKey: decrypt(row.secret, ctx.secretKey), model: row.model, baseUrl: row.base_url });
    cacheOf(ctx).set(userId, { at: row.updated_at, interpreter });
    return interpreter;
  } catch (err) {
    console.warn(`[ludorr] LLM key of member ${userId} cannot be read:`, err instanceof Error ? err.message : err);
    return undefined;
  }
}

export const hasLlmKey = (ctx: Ctx, userId: number): boolean => !!ctx.secretKey && !!rowOf(ctx, userId);

function stateOf(ctx: Ctx, userId: number): LlmKeyState {
  const row = ctx.secretKey ? rowOf(ctx, userId) : undefined;
  let hint: string | null = null;
  if (row) {
    try { hint = `…${decrypt(row.secret, ctx.secretKey!).slice(-4)}`; } catch { hint = null; }
  }
  return { available: !!ctx.secretKey, exists: !!row, provider: (row?.provider as LlmKeyProvider) ?? null, model: row?.model ?? null, baseUrl: row?.base_url ?? null, hint };
}

/**
 * Earlier versions had one key for the whole instance, paid by whoever runs it. It now belongs to an account:
 * the first administrator seen after the upgrade inherits it, once. Nobody else ever uses it.
 */
export function adoptInstanceKey(ctx: Ctx, viewer: Viewer): void {
  const legacy = ctx.legacyLlm;
  if (!legacy || !ctx.secretKey || !viewer.isAdmin) return;
  if (ctx.db.prepare("SELECT 1 FROM meta WHERE key = 'llm_key_adopted'").get()) return;
  if (!rowOf(ctx, viewer.userId)) {
    const baseUrl = legacy.baseUrl?.replace(/\/+$/, '') || GROQ_URL;
    const provider: LlmKeyProvider = providerOf(legacy.apiKey, legacy.provider) === 'anthropic' ? 'anthropic' : baseUrl === GROQ_URL ? 'groq' : 'custom';
    saveLlmKey(ctx, viewer.userId, { provider, apiKey: legacy.apiKey, model: legacy.model || (provider === 'custom' ? DEFAULT_MODELS.groq : null), baseUrl: provider === 'custom' ? baseUrl : null });
    console.log(`[ludorr] The instance key (LLM_API_KEY) now belongs to the account of ${viewer.pseudo}. Remove LLM_API_KEY, LLM_PROVIDER, LLM_BASE_URL and LLM_MODEL from the environment.`);
  }
  ctx.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('llm_key_adopted', ?)").run(String(viewer.userId));
}

export function registerLlmKey(app: Hono, ctx: Ctx): void {
  app.get('/api/llm-key', (c) => c.json(stateOf(ctx, viewerOf(c).userId)));

  app.put('/api/llm-key', async (c) => {
    if (!ctx.secretKey) return fail(c, 503, 'cle_indisponible', m('Ce serveur ne peut pas garder de clé : il lui manque SECRET_KEY.', 'This server cannot keep a key: SECRET_KEY is missing.'));
    const b = await body(c);
    let apiKey = typeof b.key === 'string' ? b.key.trim() : '';
    // No key given: keep the one in place, to change only the model (or the address). Never across services.
    const kept = apiKey ? undefined : rowOf(ctx, viewerOf(c).userId);
    if (kept && (b.provider === undefined || b.provider === kept.provider)) {
      try { apiKey = decrypt(kept.secret, ctx.secretKey); } catch { /* unreadable: ask for it again */ }
    }
    if (apiKey.length < 8 || apiKey.length > 400 || /\s/.test(apiKey)) return fail(c, 400, 'cle_invalide', m('Colle la clé entière, sans espace.', 'Paste the whole key, with no spaces.'));
    const provider = LLM_PROVIDERS.includes(b.provider as LlmKeyProvider) ? (b.provider as LlmKeyProvider) : kept ? (kept.provider as LlmKeyProvider) : guessProvider(apiKey);
    if (!provider) return fail(c, 400, 'fournisseur_inconnu', m('Choisis le service d’où vient cette clé.', 'Choose the service this key comes from.'));
    const model = typeof b.model === 'string' && b.model.trim() ? b.model.trim().slice(0, 120) : null;
    let baseUrl: string | null = null;
    if (provider === 'custom') {
      baseUrl = typeof b.baseUrl === 'string' ? publicHttpsUrl(b.baseUrl.trim()) : null;
      if (!baseUrl) return fail(c, 400, 'adresse_invalide', m('Donne l’adresse https du service (par exemple https://api.openai.com/v1).', 'Give the https address of the service (for example https://api.openai.com/v1).'));
      if (!model) return fail(c, 400, 'modele_requis', m('Donne le nom du modèle à utiliser.', 'Give the name of the model to use.'));
    }
    const cfg: LlmConfig = { provider, apiKey, model, baseUrl };
    // Try the key for real before keeping it: a refused key would silently fall back to keywords forever.
    try {
      await (ctx.llmFactory ?? buildInterpreter)(cfg).interpret('a recent racing game', { genres: ['Racing', 'Adventure'], themes: [], modes: [], platforms: [] }, new Date(ctx.now()).toISOString().slice(0, 10));
    } catch (err) {
      console.warn('[ludorr] LLM key refused:', err instanceof Error ? err.message : err);
      return fail(c, 400, 'cle_refusee', m('Le service n’a pas accepté cette clé (ou ce modèle). Vérifie-la et réessaie.', 'The service did not accept this key (or this model). Check it and try again.'));
    }
    saveLlmKey(ctx, viewerOf(c).userId, cfg);
    return c.json(stateOf(ctx, viewerOf(c).userId));
  });

  app.delete('/api/llm-key', (c) => {
    ctx.db.prepare('DELETE FROM llm_keys WHERE user_id = ?').run(viewerOf(c).userId);
    cacheOf(ctx).delete(viewerOf(c).userId);
    return c.json(stateOf(ctx, viewerOf(c).userId));
  });
}
