// Teste de integração: node test/smoke.js  (com o servidor rodando; BASE_URL opcional)
const assert = require('assert'), content = require('../content.json');
const B = process.env.BASE_URL || 'http://localhost:3000';
const call = async (m, p, body, tok) => { const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok && { Authorization: 'Bearer ' + tok }) }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json() }; };
(async () => {
  const p = (await call('POST', '/api/players', { nickname: 'Teste' })).j;
  const p2 = (await call('POST', '/api/players', { nickname: 'Teste' })).j; assert.notEqual(p.playerId, p2.playerId, 'apelidos repetidos permitidos');
  const g = (await call('POST', '/api/games/start', { playerId: p.playerId })).j, A = `/api/games/${g.gameId}`;
  assert.equal((await call('GET', A)).s, 401, 'sem token');
  assert.equal((await call('GET', A, null, 'errado')).s, 401, 'token errado');
  const ms = (await call('GET', A + '/missions', null, g.token)).j;
  assert(!JSON.stringify(ms).includes('"key"'), 'gabarito não pode vir antes da resposta');
  assert.equal(ms[1].status, 'LOCKED'); assert.equal(ms[1].challenges.length, 0);
  assert.equal((await call('POST', A + '/answer', { challengeId: 6, response: 'B' }, g.token)).s, 403, 'missão bloqueada');
  assert.equal((await call('POST', A + '/finish', {}, g.token)).s, 409, 'finalizar antes do fim');
  const first = content.challenges[0];
  const r1 = await call('POST', A + '/answer', { challengeId: 1, response: 'A' }, g.token); assert.equal(r1.j.points, 0);
  const r2 = await call('POST', A + '/answer', { challengeId: 1, response: first.key }, g.token); assert.equal(r2.j.points, 0, 'resposta não pode ser alterada');
  await Promise.all([1, 2, 3].map(() => call('POST', A + '/answer', { challengeId: 2, response: 'B' }, g.token)));
  for (const c of content.challenges) await call('POST', A + '/answer', { challengeId: c.id, response: c.key }, g.token);
  const st = (await call('GET', A, null, g.token)).j; assert.equal(st.answered, 15); assert.equal(st.score, 1400, '14 acertos (desafio 1 errado), sem duplicar');
  assert.equal((await call('POST', A + '/finish', { reflection: 'B' }, g.token)).j.reflectionCorrect, true);
  assert.equal((await call('POST', A + '/finish', { reflection: 'B' }, g.token)).s, 200, 'finish idempotente');
  assert.equal((await call('POST', A + '/answer', { challengeId: 1, response: 'A' }, g.token)).s, 409, 'partida finalizada');
  const res = (await call('GET', A + '/result', null, g.token)).j; assert.equal(res.score, 1400); assert(res.position >= 1);
  const rk = (await call('GET', '/api/ranking')).j.rows; assert(rk.length >= 1);
  assert.equal((await call('GET', '/api/ranking/missions/2')).s, 200); assert.equal((await call('GET', '/api/ranking/missions/9')).s, 404);
  console.log('OK: todos os testes passaram. Posição no ranking:', res.position);
})().catch(e => { console.error('FALHOU:', e.message); process.exit(1); });
