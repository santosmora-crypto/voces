const express = require('express'), crypto = require('crypto'), path = require('path');
const { pool, init } = require('./db');

const app = express();
app.use(express.json({ limit: '10kb' }));
app.disable('x-powered-by');

const ah = f => (q, s, n) => f(q, s, n).catch(n);
const err = (status, message) => Object.assign(new Error(message), { status });
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const L = 'ABCDE';
const title = s => s <= 500 ? 'Investigador Iniciante' : s <= 1000 ? 'Investigador Experiente' : 'Guardião da Memória';
let CH = new Map(), MIS = [], PER = {};   // cache de conteúdo (inclui gabarito, só no servidor)

async function tx(f) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await f(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// ---- autenticação por token de sessão (só o hash fica no banco) ----
const auth = ah(async (q, s, n) => {
  if (!UUID.test(q.params.id)) throw err(404, 'Partida não encontrada.');
  const t = (q.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!t) throw err(401, 'Token de sessão ausente.');
  const { rows } = await pool.query(
    'SELECT g.*, p.nickname FROM games g JOIN players p ON p.id=g.player_id WHERE g.id=$1', [q.params.id]);
  const g = rows[0], h = sha(t);
  if (!g || !crypto.timingSafeEqual(Buffer.from(g.token_hash), Buffer.from(h))) throw err(401, 'Token de sessão inválido.');
  q.game = g; n();
});

// ---- estado por missão (desbloqueio calculado SEMPRE no servidor) ----
async function state(db, gid) {
  const { rows } = await db.query(
    `SELECT c.mission_id m, count(*)::int n, sum(a.points)::int pts, count(*) FILTER (WHERE a.is_correct)::int ok, max(a.answered_at) last
       FROM answers a JOIN challenges c ON c.id=a.challenge_id WHERE a.game_id=$1 GROUP BY 1`, [gid]);
  const by = Object.fromEntries(rows.map(r => [r.m, r]));
  let prevDone = true;
  return MIS.map(m => {
    const x = by[m.id] || { n: 0, pts: 0, ok: 0, last: null }, done = x.n === PER[m.id];
    const status = done ? 'COMPLETED' : prevDone ? 'AVAILABLE' : 'LOCKED'; prevDone = done;
    return { id: m.id, country: m.country, title: m.title, status, answered: x.n, total: PER[m.id], score: x.pts, correct: x.ok, last: x.last };
  });
}
const outcome = (c, a) => ({ response: a.response, correct: a.is_correct, points: a.points, key: c.answer_key, explanation: c.explanation, vocab: c.vocab });
const norm = s => String(s ?? '').replace(/\s/g, '').toUpperCase();
function valid(c, r) {
  const p = r.split(','), letter = x => /^[A-E]$/.test(x) && L.indexOf(x) < c.options.length;
  if (c.type === 'CHOICE') return p.length === 1 && letter(p[0]);
  if (c.type === 'TIMELINE') return p.length === c.items.length && [...p].sort().join() === c.items.map((_, i) => i + 1).join();
  return p.length === c.items.length && p.every(letter);
}

// ---- jogadores e partidas ----
app.get('/api/health', (q, s) => s.json({ ok: true }));

app.post('/api/players', ah(async (q, s) => {
  const nick = String(q.body.nickname ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
  if (!nick) throw err(400, 'Informe um nome ou apelido (até 40 caracteres).');
  const { rows } = await pool.query('INSERT INTO players(nickname) VALUES($1) RETURNING id, nickname', [nick]);
  s.status(201).json({ playerId: rows[0].id, nickname: rows[0].nickname });
}));

app.post('/api/games/start', ah(async (q, s) => {
  const pid = q.body.playerId;
  if (!UUID.test(String(pid))) throw err(400, 'playerId inválido.');
  const p = await pool.query('SELECT 1 FROM players WHERE id=$1', [pid]);
  if (!p.rowCount) throw err(404, 'Jogador não encontrado.');
  const token = crypto.randomBytes(32).toString('base64url');
  const { rows } = await pool.query('INSERT INTO games(player_id, token_hash) VALUES($1,$2) RETURNING id', [pid, sha(token)]);
  s.status(201).json({ gameId: rows[0].id, token });   // o token só é exibido aqui, uma única vez
}));

app.get('/api/games/:id', auth, ah(async (q, s) => {
  const ms = await state(pool, q.game.id), g = q.game;
  s.json({ id: g.id, nickname: g.nickname, status: g.status, startedAt: g.started_at,
    score: ms.reduce((t, m) => t + m.score, 0), answered: ms.reduce((t, m) => t + m.answered, 0),
    total: ms.reduce((t, m) => t + m.total, 0), missions: ms.map(({ last, ...m }) => m) });
}));

app.get('/api/games/:id/missions', auth, ah(async (q, s) => {
  const ms = await state(pool, q.game.id);
  const ans = new Map((await pool.query('SELECT * FROM answers WHERE game_id=$1', [q.game.id])).rows.map(a => [a.challenge_id, a]));
  s.json(ms.map(({ last, ...m }) => ({ ...m, challenges: m.status === 'LOCKED' ? [] :
    [...CH.values()].filter(c => c.mission_id === m.id).sort((a, b) => a.position - b.position).map(c => ({
      id: c.id, position: c.position, type: c.type, doc: c.doc, prompt: c.prompt, items: c.items, options: c.options,
      result: ans.has(c.id) ? outcome(c, ans.get(c.id)) : null })) })));
}));

app.post('/api/games/:id/answer', auth, ah(async (q, s) => {
  const c = CH.get(Number(q.body.challengeId)), resp = norm(q.body.response);
  if (!c) throw err(404, 'Desafio inexistente.');
  if (!valid(c, resp)) throw err(400, 'Resposta incompleta ou em formato inválido.');
  s.json(await tx(async cl => {
    const g = (await cl.query('SELECT status FROM games WHERE id=$1 FOR UPDATE', [q.game.id])).rows[0]; // serializa requisições concorrentes
    if (g.status !== 'IN_PROGRESS') throw err(409, 'Partida já finalizada.');
    const m = (await state(cl, q.game.id)).find(x => x.id === c.mission_id);
    if (m.status === 'LOCKED') throw err(403, 'Missão bloqueada. Conclua a anterior.');
    let a = (await cl.query('SELECT * FROM answers WHERE game_id=$1 AND challenge_id=$2', [q.game.id, c.id])).rows[0];
    if (!a) { const ok = resp === c.answer_key;   // resposta única e definitiva; reenvio devolve o registro original
      a = (await cl.query('INSERT INTO answers(game_id,challenge_id,response,is_correct,points) VALUES($1,$2,$3,$4,$5) RETURNING *',
        [q.game.id, c.id, resp, ok, ok ? 100 : 0])).rows[0]; }
    return outcome(c, a);
  }));
}));

app.post('/api/games/:id/finish', auth, ah(async (q, s) => {
  const refl = /^[A-D]$/.test(String(q.body.reflection)) ? q.body.reflection : null; // reflexão final: sem pontos
  s.json(await tx(async cl => {
    const g = (await cl.query('SELECT * FROM games WHERE id=$1 FOR UPDATE', [q.game.id])).rows[0];
    if (g.status === 'FINISHED') return { finished: true, reflectionCorrect: g.reflection_choice === 'B' };
    const ms = await state(cl, g.id);
    if (ms.some(m => m.status !== 'COMPLETED')) throw err(409, 'Conclua os 15 desafios antes de finalizar.');
    let prev = g.started_at;                       // tempo da missão = do fim da anterior (ou início da partida) até sua última resposta
    const t = ms.map(m => { const d = new Date(m.last) - new Date(prev); prev = m.last; return d; });
    const sc = ms.map(m => m.score), total = sc.reduce((a, b) => a + b, 0);
    await cl.query(`INSERT INTO game_results(game_id,player_id,total_score,correct_count,duration_ms,m1_score,m2_score,m3_score,m1_ms,m2_ms,m3_ms,rank_title,finished_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())`,
      [g.id, g.player_id, total, ms.reduce((a, m) => a + m.correct, 0), t.reduce((a, b) => a + b, 0), ...sc, ...t, title(total)]);
    await cl.query("UPDATE games SET status='FINISHED', finished_at=now(), reflection_choice=$2 WHERE id=$1", [g.id, refl]);
    return { finished: true, reflectionCorrect: refl === 'B' };
  }));
}));

app.get('/api/games/:id/result', auth, ah(async (q, s) => {
  const r = (await pool.query('SELECT * FROM game_results WHERE game_id=$1', [q.game.id])).rows[0];
  if (!r) throw err(409, 'Partida ainda não finalizada.');
  const pos = (await pool.query(`SELECT count(*)::int+1 AS p FROM game_results WHERE total_score>$1
    OR (total_score=$1 AND duration_ms<$2) OR (total_score=$1 AND duration_ms=$2 AND finished_at<$3)`,
    [r.total_score, r.duration_ms, r.finished_at])).rows[0].p;
  s.json({ nickname: q.game.nickname, score: r.total_score, maxScore: 1500, percent: Math.round(r.total_score / 15),
    correct: r.correct_count, errors: 15 - r.correct_count, durationMs: Number(r.duration_ms), title: r.rank_title,
    finishedAt: r.finished_at, position: pos,
    missions: [1, 2, 3].map(i => ({ id: i, score: r[`m${i}_score`], timeMs: Number(r[`m${i}_ms`]) })) });
}));

// ---- ranking: maior pontuação, menor tempo, conclusão mais antiga ----
const rk = (sc, ms) => `SELECT row_number() OVER (ORDER BY r.${sc} DESC, r.${ms} ASC, r.finished_at ASC)::int AS position,
  p.nickname, r.${sc} AS score, r.${ms}::float8 AS "durationMs", r.finished_at AS "finishedAt"
  FROM game_results r JOIN players p ON p.id=r.player_id ORDER BY position LIMIT $1`;
const lim = q => Math.min(Math.max(parseInt(q.query.limit) || 50, 1), 100);
app.get('/api/ranking', ah(async (q, s) => s.json({ rows: (await pool.query(rk('total_score', 'duration_ms'), [lim(q)])).rows })));
app.get('/api/ranking/missions/:id', ah(async (q, s) => {
  const n = Number(q.params.id);
  if (![1, 2, 3].includes(n)) throw err(404, 'Missão inexistente.');
  s.json({ rows: (await pool.query(rk(`m${n}_score`, `m${n}_ms`), [lim(q)])).rows });
}));

app.use('/api', (q, s) => s.status(404).json({ error: 'Rota inexistente.' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use((e, q, s, n) => { if (!e.status) console.error(e); s.status(e.status || 500).json({ error: e.status ? e.message : 'Erro interno.' }); });

init().then(async () => {
  const c = (await pool.query('SELECT * FROM challenges')).rows;
  CH = new Map(c.map(r => [r.id, r])); MIS = (await pool.query('SELECT * FROM missions ORDER BY id')).rows;
  PER = {}; c.forEach(r => PER[r.mission_id] = (PER[r.mission_id] || 0) + 1);
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`VOCES no ar: http://localhost:${port}`));
}).catch(e => { console.error('Falha ao iniciar:', e.message); process.exit(1); });
