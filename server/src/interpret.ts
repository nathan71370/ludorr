// Phrase libre → filtres de pioche. Deux interprètes : un petit LLM (API « compatible OpenAI »),
// et un analyseur par mots-clés qui prend le relais sans clé, en cas de panne ou de quota dépassé.
// Aucun des deux ne voit la liste des jeux : ils ne font que traduire la phrase.
import { isPlatform, type PlatformId } from './platforms.ts';
import { PROGRESS, type Interpreter, type PickFilters, type Progress, type Vocabulary } from './types.ts';

/** Minuscules, sans accents, apostrophes droites, espaces réduits. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
}

/** Les modes de jeu d'IGDB : toujours reconnus, même si la bibliothèque n'en contient pas encore d'exemple. */
export const ALL_MODES = ['Single player', 'Multiplayer', 'Co-operative', 'Split screen', 'Massively Multiplayer Online (MMO)', 'Battle Royale'];

/** « Récent » : sorti depuis moins de trois ans. */
export const RECENT_YEARS = 3;
const OLD_YEARS = 10;
export function yearsBefore(today: string, years: number): string {
  return `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
}

const validDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** Ne garde d'une réponse (du LLM ou du client) que ce qui est valide et connu. Ne lève jamais. */
export function sanitizeFilters(raw: unknown, vocab: Vocabulary): PickFilters {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: PickFilters = {};
  const known = (value: unknown, allowed: string[]): string[] => {
    if (!Array.isArray(value)) return [];
    const byFold = new Map(allowed.map((a) => [fold(a), a]));
    return [...new Set(value.flatMap((v) => (typeof v === 'string' && byFold.has(fold(v)) ? [byFold.get(fold(v))!] : [])))];
  };
  const genres = known(r.genres, vocab.genres);
  const themes = known(r.themes, vocab.themes);
  const modes = known(r.modes, [...ALL_MODES, ...vocab.modes]);
  if (genres.length) out.genres = genres;
  if (themes.length) out.themes = themes;
  if (modes.length) out.modes = modes;
  if (Array.isArray(r.platforms)) {
    const platforms = [...new Set(r.platforms.filter(isPlatform))];
    if (platforms.length) out.platforms = platforms;
  }
  if (r.played === 'never' || r.played === 'played') out.played = r.played;
  if (PROGRESS.includes(r.progress as Progress)) out.progress = r.progress as Progress;
  if (typeof r.rated === 'boolean') out.rated = r.rated;
  if (typeof r.minRating === 'number' && r.minRating >= 0 && r.minRating <= 10) out.minRating = r.minRating;
  if (validDate(r.releasedAfter)) out.releasedAfter = r.releasedAfter;
  if (validDate(r.releasedBefore)) out.releasedBefore = r.releasedBefore;
  if (typeof r.stillOwned === 'boolean') out.stillOwned = r.stillOwned;
  for (const k of ['maxTimeToBeatMinutes', 'minTimeToBeatMinutes'] as const) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.round(v);
  }
  if (typeof r.maxPlaytimeMinutes === 'number' && Number.isFinite(r.maxPlaytimeMinutes) && r.maxPlaytimeMinutes > 0) out.maxPlaytimeMinutes = Math.round(r.maxPlaytimeMinutes);
  if (typeof r.text === 'string' && r.text.trim()) out.text = r.text.trim().slice(0, 60);
  return out;
}

// ---- mots-clés ----
type Rule<T> = [RegExp, T];
const GENRES: Rule<string>[] = [
  [/\b(simu(lation|lateur|lator)?s?|gestion|management)\b/, 'Simulator'], [/\b(rpg|jeu de role|jdr|role-?playing)\b/, 'Role-playing (RPG)'], [/\b(strategie|strategy)\b/, 'Strategy'], [/\b(aventure|adventure)\b/, 'Adventure'],
  [/\b(inde|indie|independant)\b/, 'Indie'], [/\b(fps|shooter|jeu de tir|tir)\b/, 'Shooter'], [/\b(jeux? de plate-?formes?|platformers?|platform games?)\b/, 'Platform'],
  [/\b(reflexion|puzzle|enigmes?|casse-tete)\b/, 'Puzzle'], [/\b(course|voitures?|bagnoles?|racing|race|cars?)\b/, 'Racing'], [/\b(sports?|foot|football|basket|basketball|soccer)\b/, 'Sport'],
  [/\b(combat|baston|versus|fighting)\b/, 'Fighting'], [/\b(cartes?|deckbuilding|cards?|board games?)\b/, 'Card & Board Game'], [/\b(musique|musical|rythme|music|rhythm)\b/, 'Music'], [/\barcade\b/, 'Arcade'], [/\b(tactique|tactical)\b/, 'Tactical'],
];
const THEMES: Rule<string>[] = [
  [/\b(horreur|peur|flippant|effrayant|horror|scary|spooky)\b/, 'Horror'], [/\b(survie|survival)\b/, 'Survival'], [/\b(monde ouvert|open ?world)\b/, 'Open world'], [/\b(science-?fiction|sf|sci-?fi|espace|spatial|space)\b/, 'Science fiction'],
  [/\bfantasy\b/, 'Fantasy'], [/\b(infiltration|furtif|stealth)\b/, 'Stealth'], [/\b(drole|humour|marrant|rigolo|funny|comedy|humor)\b/, 'Comedy'], [/\b(bac a sable|sandbox)\b/, 'Sandbox'], [/\b(historique|historical)\b/, 'Historical'],
];
const MODES: Rule<string>[] = [
  [/\b(multi|multijoueurs?|multiplayer|a plusieurs|en ligne|online|together|avec (des|mes) (potes|amis|copains)|with (my |some )?friends)\b/, 'Multiplayer'], [/\b(coop|co-op|cooperation|cooperatif)\b/, 'Co-operative'],
  [/\b(ecran partage|split[ -]?screen|canape|couch|en local|local)\b/, 'Split screen'], [/\b(solo|tout seul|en solitaire|single[ -]?player|alone|on my own)\b/, 'Single player'],
];
const PLATFORMS: Rule<PlatformId[]>[] = [
  [/\bsteam\b/, ['steam']], [/\bepic\b/, ['epic']], [/\bbattle\.?net\b/, ['battlenet']],
  [/\bxbox\b/, ['xbox_pc', 'xbox_series', 'xbox_one', 'xbox_360', 'xbox']],
  [/\bps5\b/, ['ps5']], [/\bps4\b/, ['ps4']], [/\bps3\b/, ['ps3']], [/\bps2\b/, ['ps2']], [/\b(ps1|psx|psone)\b/, ['ps1']], [/\bvita\b/, ['ps_vita']],
  [/\bplaystation\b/, ['ps5', 'ps4', 'ps3', 'ps2', 'ps1']], [/\bpsp go\b/, ['psp_go']], [/\bpsp\b(?! go)/, ['psp']],
  [/\bswitch 2\b/, ['switch2']], [/\bswitch\b(?! 2)/, ['switch']], [/\bwii u\b/, ['wii_u']], [/\bwii\b(?! u)/, ['wii']], [/\bgamecube\b/, ['gamecube']],
  [/\b(n64|nintendo 64)\b/, ['n64']], [/\b(snes|super nintendo)\b/, ['snes']], [/\bnes\b/, ['nes']], [/\b3ds\b/, ['n3ds']], [/\bdsi\b/, ['dsi']], [/\bds\b/, ['ds', 'dsi']],
  [/\b(gba|game ?boy advance)\b/, ['gba']], [/\bgame ?boy\b(?! advance)/, ['gb', 'gbc']],
  [/\bnintendo\b(?! 64)/, ['switch2', 'switch', 'wii_u', 'wii', 'gamecube', 'n64', 'snes', 'nes', 'n3ds', 'dsi', 'ds', 'gba', 'gbc', 'gb']],
  [/\bdreamcast\b/, ['dreamcast']], [/\bsaturn\b/, ['saturn']], [/\b(mega ?drive|genesis)\b/, ['megadrive']], [/\bsega\b/, ['dreamcast', 'saturn', 'megadrive', 'master_system', 'game_gear']],
  [/\b(quest|vr|realite virtuelle|virtual reality)\b/, ['quest']], [/\b(ios|iphone|ipad)\b/, ['ios']], [/\bandroid\b/, ['android']], [/\b(mobile|telephone|smartphone|phone)\b/, ['ios', 'android']],
  [/\b(pc|ordi|ordinateur|computer)\b/, ['steam', 'epic', 'battlenet', 'xbox_pc', 'pc_other']],
];

/** Ce que les mots-clés savent nommer, que la bibliothèque en contienne ou non. */
export const KEYWORD_GENRES = GENRES.map(([, g]) => g);
export const KEYWORD_THEMES = THEMES.map(([, t]) => t);

/** « Court » : fini en dix heures. « Long » : trente heures ou plus. */
const SHORT_MINUTES = 600;
const LONG_MINUTES = 1800;

export const keywordInterpreter: Interpreter = {
  async interpret(sentence, _vocab, today) {
    const s = fold(sentence);
    const out: PickFilters = {};
    const hits = <T,>(rules: Rule<T>[]): T[] => rules.filter(([re]) => re.test(s)).map(([, v]) => v);
    const genres = hits(GENRES), themes = hits(THEMES), modes = hits(MODES), platforms = [...new Set(hits(PLATFORMS).flat())];
    if (genres.length) out.genres = genres;
    if (themes.length) out.themes = themes;
    if (modes.length) out.modes = modes;
    if (platforms.length) out.platforms = platforms;
    if (/\b(jamais|pas encore|pas) (joue|lance|teste|essaye|touche|commence)\b|\bnouveau pour moi\b|\b(never|not yet|not|haven't|n't) (played|tried|started|touched|launched)\b|\bnew to me\b/.test(s)) out.played = 'never';
    else if (/\b(deja joue|rejouer|refaire|already played|replay|play again)\b/.test(s)) out.played = 'played';
    if (out.played !== 'never') {
      if (/\b(commence|en cours|pas (fini|termine)|in progress|in the middle of|started|unfinished|not finished)\b/.test(s)) out.progress = 'playing';
      else if (/\b(a faire|backlog|pile de jeux|to[- ]do|to play)\b/.test(s)) out.progress = 'backlog';
      else if (/\b(range|ranges|retired|shelved)\b/.test(s)) out.progress = 'retired';
      else if (/\b(abandonne|lache|laisse tomber|dropped|gave up|abandoned)\b/.test(s)) out.progress = 'dropped';
      else if (/\b(deja (fini|termine)|que j'ai (fini|termine)|already (finished|beaten|completed)|i('ve| have) (finished|beaten|completed))\b/.test(s)) out.progress = 'finished';
    }
    if (/\b(courts?|courte|vite fini|rapide a (finir|terminer)|short|quick to (finish|beat))\b/.test(s)) out.maxTimeToBeatMinutes = SHORT_MINUTES;
    else if (/\b(longs?|longue|long game|lengthy|des dizaines d'heures)\b/.test(s)) out.minTimeToBeatMinutes = LONG_MINUTES;
    if (/\b(recents?|recente?s?|recemment|sorti il y a peu|recently|latest|new release)\b/.test(s)) out.releasedAfter = yearsBefore(today, RECENT_YEARS);
    else if (/\b(vieux|vieille|ancien|retro|old ?school|old|older|vintage)\b/.test(s)) out.releasedBefore = yearsBefore(today, OLD_YEARS);
    if (/\b(bien note|adore|kiffe|prefere|preferes|favoris?|coup de coeur|loved|favou?rites?|top[ -]rated|highly rated)\b/.test(s)) out.minRating = 8;
    else if (/\b(pas (encore )?note|sans note|(not|never|haven't|n't) rated|unrated|without a (score|rating))\b/.test(s)) out.rated = false;
    if (/\b(que je n'ai plus|plus possede|revendu|no longer own|don't own anymore|sold)\b/.test(s)) out.stillOwned = false;
    return out;
  },
};

// ---- LLM ----
export interface LlmOptions {
  /** ex. https://api.groq.com/openai/v1 */
  baseUrl: string;
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function systemPrompt(vocab: Vocabulary, today: string): string {
  return `Tu traduis la demande d'un joueur en filtres pour piocher un jeu dans sa bibliothèque. La demande peut être en français ou en anglais. Réponds uniquement par un objet JSON, sans texte autour.
Nous sommes le ${today}. N'invente aucune valeur : utilise exactement les valeurs listées. N'inclus que les clés que la demande justifie.

Clés possibles :
- "genres" : liste parmi ${JSON.stringify(vocab.genres)}
- "themes" : liste parmi ${JSON.stringify(vocab.themes)}
- "modes" : liste parmi ${JSON.stringify(ALL_MODES)} ("Multiplayer" pour multijoueur, "Co-operative" pour coop, "Split screen" pour écran partagé, "Single player" pour solo)
- "platforms" : liste parmi ${JSON.stringify(vocab.platforms)}
- "progress" : "playing" pour un jeu commencé et pas fini, "backlog" pour un jeu de sa liste « à faire », "dropped" pour un jeu abandonné, "retired" pour un jeu rangé (sans fin, auquel on ne joue plus), "finished" pour un jeu terminé
- "played" : "never" si le joueur veut un jeu auquel il n'a jamais joué, "played" s'il veut un jeu déjà joué
- "rated" : true ou false, selon qu'il veut un jeu qu'il a déjà noté ou non
- "minRating" : note minimale sur 10 (« que j'ai adoré » = 8)
- "releasedAfter", "releasedBefore" : dates "AAAA-MM-JJ" (« récent » = sorti après ${yearsBefore(today, RECENT_YEARS)})
- "stillOwned" : false seulement s'il accepte un jeu qu'il ne possède plus
- "maxTimeToBeatMinutes" : durée maximale pour finir le jeu, en minutes (« un jeu court » → 600) ; "minTimeToBeatMinutes" : durée minimale (« un long jeu » → 1800)
- "maxPlaytimeMinutes" : temps de jeu maximal déjà passé dessus, en minutes
- "text" : un mot à chercher dans le titre, seulement s'il cite un nom de jeu ou de série

Exemple : « un jeu de simulation récent que je n'ai jamais joué » → {"genres":["Simulator"],"releasedAfter":"${yearsBefore(today, RECENT_YEARS)}","played":"never"}`;
}

export function createLlmInterpreter({ baseUrl, apiKey, model, fetch: f = fetch, timeoutMs = 8000 }: LlmOptions): Interpreter {
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  return {
    async interpret(sentence, vocab, today) {
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('le LLM ne répond pas')); }, timeoutMs); });
      try {
        const res = await Promise.race([
          // Room for a reasoning model to think before it answers: with too little, Groq returns an empty, invalid JSON (400).
          f(url, {
            method: 'POST',
            signal: controller.signal,
            headers: { 'content-type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ model, temperature: 0, max_tokens: 2000, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: systemPrompt(vocab, today) }, { role: 'user', content: sentence }] }),
          }),
          timeout,
        ]);
        if (!res.ok) throw new Error(`le LLM a répondu ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        return JSON.parse(data.choices?.[0]?.message?.content ?? '') as PickFilters;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
