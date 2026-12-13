const { Pool } = require('pg');
const fs = require('fs'), path = require('path');
if (!process.env.DATABASE_URL) { console.error('Defina a variável de ambiente DATABASE_URL.'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL }); // Neon: a URL já traz sslmode=require

/** Cria o esquema e sincroniza missões/desafios a partir de content.json (upsert idempotente). */
async function init() {
  const content = JSON.parse(fs.readFileSync(path.join(__dirname, 'content.json'), 'utf8'));
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    for (const m of content.missions)
      await c.query(`INSERT INTO missions(id,country,title) VALUES($1,$2,$3)
        ON CONFLICT (id) DO UPDATE SET country=$2,title=$3`, [m.id, m.country, m.title]);
    const pos = {};
    for (const q of content.challenges) {
      pos[q.mission] = (pos[q.mission] || 0) + 1;
      await c.query(`INSERT INTO challenges(id,mission_id,position,type,doc,prompt,items,options,answer_key,explanation,vocab)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO UPDATE SET mission_id=$2,position=$3,type=$4,doc=$5,prompt=$6,items=$7,options=$8,answer_key=$9,explanation=$10,vocab=$11`,
        [q.id, q.mission, pos[q.mission], q.type, q.doc, q.prompt, JSON.stringify(q.items), JSON.stringify(q.options), q.key, q.explanation, q.vocab]);
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
module.exports = { pool, init };
