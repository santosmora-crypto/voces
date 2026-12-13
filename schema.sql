CREATE TABLE IF NOT EXISTS players(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname varchar(40) NOT NULL CHECK (length(btrim(nickname)) > 0),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS missions(
  id smallint PRIMARY KEY, country varchar(30) NOT NULL, title varchar(80) NOT NULL);
CREATE TABLE IF NOT EXISTS challenges(
  id smallint PRIMARY KEY,
  mission_id smallint NOT NULL REFERENCES missions(id),
  position smallint NOT NULL,
  type varchar(10) NOT NULL CHECK (type IN ('CHOICE','TIMELINE','MATCH')),
  doc text NOT NULL DEFAULT '', prompt text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]', options jsonb NOT NULL DEFAULT '[]',
  answer_key varchar(30) NOT NULL, explanation text NOT NULL, vocab text NOT NULL,
  UNIQUE (mission_id, position));
CREATE TABLE IF NOT EXISTS games(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES players(id),
  token_hash char(64) NOT NULL UNIQUE,
  status varchar(12) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','FINISHED')),
  reflection_choice char(1),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz);
CREATE INDEX IF NOT EXISTS games_player_idx ON games(player_id);
CREATE TABLE IF NOT EXISTS answers(
  id bigserial PRIMARY KEY,
  game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  challenge_id smallint NOT NULL REFERENCES challenges(id),
  response varchar(30) NOT NULL, is_correct boolean NOT NULL,
  points smallint NOT NULL CHECK (points IN (0,100)),
  answered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (game_id, challenge_id));
CREATE TABLE IF NOT EXISTS game_results(
  game_id uuid PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players(id),
  total_score smallint NOT NULL, correct_count smallint NOT NULL, duration_ms bigint NOT NULL,
  m1_score smallint NOT NULL, m2_score smallint NOT NULL, m3_score smallint NOT NULL,
  m1_ms bigint NOT NULL, m2_ms bigint NOT NULL, m3_ms bigint NOT NULL,
  rank_title varchar(40) NOT NULL, finished_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS rank_general_idx ON game_results(total_score DESC, duration_ms ASC, finished_at ASC);
CREATE INDEX IF NOT EXISTS rank_m1_idx ON game_results(m1_score DESC, m1_ms ASC, finished_at ASC);
CREATE INDEX IF NOT EXISTS rank_m2_idx ON game_results(m2_score DESC, m2_ms ASC, finished_at ASC);
CREATE INDEX IF NOT EXISTS rank_m3_idx ON game_results(m3_score DESC, m3_ms ASC, finished_at ASC);
