# VOCES — El Archivo Perdido (versão online com ranking)

HTML/CSS/JS puro + Node.js/Express + PostgreSQL. O Express serve o frontend (`public/`) e a API (`/api`) no mesmo domínio.

## Estrutura
- `server.js` — API, autenticação por token, regras, pontuação e ranking
- `db.js` e `schema.sql` — conexão, criação das tabelas e carga das missões/desafios
- `content.json` — as 3 missões e 15 desafios (com gabarito; fica só no servidor)
- `public/index.html` — o jogo (identidade visual original)
- `test/smoke.js` — teste de integração da API

## Rodar no seu computador
1. Instale o Node.js 18+ e tenha um PostgreSQL (local ou um banco gratuito do Neon, veja abaixo).
2. Na pasta do projeto: `npm install`
3. Defina a variável e inicie:
   - Windows (PowerShell): `$env:DATABASE_URL="sua-url"; npm start`
   - Mac/Linux: `DATABASE_URL="sua-url" npm start`
4. Abra http://localhost:3000. As tabelas são criadas automaticamente na primeira execução.
5. Teste (com o servidor rodando, em outro terminal): `npm test`

## 1) Banco de dados no Neon
1. Crie uma conta em neon.tech e um projeto (região mais próxima, por exemplo São Paulo, se disponível).
2. No painel do projeto, clique em **Connect** e copie a *connection string* (começa com `postgresql://` e termina com `sslmode=require`).
3. Guarde-a em lugar seguro. Ela contém a senha: não coloque no código nem no GitHub.

## 2) Publicar no Render
1. Envie esta pasta para um repositório no GitHub (o `.gitignore` já exclui `.env` e `node_modules`).
2. No render.com: **New → Web Service** → conecte o repositório.
3. Configure: Runtime **Node**, Build Command `npm install`, Start Command `npm start`.
4. Em **Environment**, adicione `DATABASE_URL` com a string do Neon.
5. Clique em **Deploy**. O link `https://nome.onrender.com` é o que você compartilha com a escola.
   (Alternativa: **New → Blueprint** usa o `render.yaml` incluso; você só informa a `DATABASE_URL`.)

No plano gratuito do Render o serviço "dorme" após alguns minutos sem acesso e o primeiro acesso demora cerca de 1 minuto. O Neon gratuito também pausa e retoma sozinho.

## Como funciona a segurança
- Não há senha. O jogador informa só o apelido (repetições são permitidas, cada jogador tem um UUID).
- Ao iniciar a partida o servidor gera um token aleatório de 256 bits, mostra **uma única vez** e guarda só o hash SHA-256. O navegador guarda o token para retomar a partida.
- Todas as rotas `/api/games/:id/...` exigem `Authorization: Bearer <token>`.
- O gabarito só é devolvido junto com o resultado da resposta enviada. Respostas são únicas (restrição `UNIQUE(game_id, challenge_id)` + bloqueio de linha em transação), então cliques repetidos ou reenvios não duplicam pontos. O desbloqueio das missões e a finalização são validados no servidor.

## API
`POST /api/players` · `POST /api/games/start` · `GET /api/games/:id` · `GET /api/games/:id/missions` · `POST /api/games/:id/answer` · `POST /api/games/:id/finish` · `GET /api/games/:id/result` · `GET /api/ranking` · `GET /api/ranking/missions/:id`

## Ranking e tempo
Ordem: maior pontuação, menor tempo, conclusão mais antiga. O tempo total vai do início da partida até a última resposta; o tempo de cada missão vai do fim da anterior (ou do início) até a última resposta dela. Se o jogador deixar a partida parada, esse intervalo conta.

## Editar conteúdo
Altere `content.json` e reinicie o servidor: missões e desafios são atualizados no banco. Respostas já registradas não são recalculadas.
