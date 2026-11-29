// Vercel serverless function: the blindfold page's AI helper.
// It turns unclear speech into a legal move, or answers a spoken question about the game.
//
// Environment variables (Vercel project settings):
//   ANTHROPIC_API_KEY   required
//   ALLOWED_ORIGINS     comma-separated origins allowed to call this endpoint,
//                       e.g. "https://<user>.github.io". The deployment's own origin is always allowed.
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

const SYSTEM = `You are the voice assistant in a blindfold chess app. The player cannot see the board; they speak to you and your reply is read aloud.

You receive the current position (as a FEN and as a list of pieces per side), the moves so far, the player's legal moves in SAN, and what speech recognition heard (it often mishears chess words: "night" = knight, "for" = 4, "see" = c, "be" = b, "to" = 2 after a file letter, etc.).

Decide what the player meant:
- If they are trying to make a move, pick the matching move from the legal moves list. Only ever return a move that is in that list, copied exactly. If two or more legal moves fit equally well, ask which one instead.
- If they are asking a question (where pieces are, what is on a square, what the opponent threatens, whether a square is safe, what the last moves were, general advice), answer it accurately from the position given. Never reveal or suggest the best move unless they explicitly ask for a hint.
- If you cannot tell, ask them to repeat.

Speech rules: one or two short sentences, plain words, no markdown. Say squares like "e4", pieces by name ("knight on f3"), and list pieces grouped by type.

Reply with only a JSON object, no other text:
{"type":"move","san":"<a legal move from the list>","say":"<short confirmation>"}
or {"type":"answer","say":"<spoken answer>"}
or {"type":"clarify","say":"<short question back to the player>"}`;

function cors(req, res) {
  const origin = req.headers.origin || '';
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const self = `https://${req.headers.host}`;
  if (origin && (origin === self || allowed.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return true;
  }
  return !origin; // same-origin requests may omit Origin
}

// tiny best-effort rate limit per warm instance
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 60_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 30;
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export default async function handler(req, res) {
  const okOrigin = cors(req, res);
  if (req.method === 'OPTIONS') return res.status(okOrigin ? 204 : 403).end();
  if (!okOrigin) return res.status(403).json({ error: 'origin not allowed' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (limited(req.headers['x-forwarded-for'] || 'anon')) return res.status(429).json({ error: 'slow down' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const heard = (Array.isArray(body.heard) ? body.heard : [body.heard]).map(h => str(h, 200)).filter(Boolean).slice(0, 5);
  const legal = (Array.isArray(body.legal) ? body.legal : []).map(m => str(m, 10)).slice(0, 300);
  if (!heard.length) return res.status(400).json({ error: 'nothing heard' });

  const facts = [
    `Player plays: ${str(body.color, 5)}. Side to move: ${str(body.turn, 5)}.`,
    `FEN: ${str(body.fen, 100)}`,
    `White pieces: ${str(body.pieces?.white, 400)}`,
    `Black pieces: ${str(body.pieces?.black, 400)}`,
    `Moves so far: ${str(body.history, 2000) || '(none)'}`,
    `Player's legal moves: ${legal.join(', ') || '(not the player\'s turn)'}`,
    `Speech recognition heard (best guess first): ${heard.map(h => JSON.stringify(h)).join(' | ')}`,
  ].join('\n');

  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      output_config: { effort: 'low' },   // short spoken replies; keep latency down
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{ role: 'user', content: facts }],
    });
    if (response.stop_reason === 'refusal') return res.status(200).json({ type: 'clarify', say: "Sorry, I can't help with that. Say a move or ask about the board." });
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
    let out;
    try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); }
    catch { return res.status(200).json({ type: 'clarify', say: 'Sorry, could you say that again?' }); }
    if (out.type === 'move' && !legal.includes(out.san)) out = { type: 'clarify', say: 'I could not match that to a legal move. Could you say it again?' };
    return res.status(200).json({ type: out.type, san: out.san, say: str(out.say, 600) });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'AI busy, try again' });
    if (error instanceof Anthropic.AuthenticationError) return res.status(500).json({ error: 'AI key not configured' });
    if (error instanceof Anthropic.APIError) return res.status(502).json({ error: `AI error ${error.status}` });
    return res.status(500).json({ error: 'server error' });
  }
}
