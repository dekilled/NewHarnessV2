# Here are your Instructions

> **Mapa do projeto:** [Como o LUMNA é feito de verdade](docs/COMO-O-LUMNA-E-FEITO.md): o que roda onde e com que tecnologia.

## Rodando offline (localhost)

Pré-requisitos: Python 3.11+ e Node 18+. O banco é SQLite (arquivo local, nada para instalar).

### Jeito rápido: um comando só

```
./start.sh            # backend + frontend (Ctrl+C encerra os dois)
./start.sh backend    # só o backend
```

Na primeira vez ele cria `backend/.env` (com segredos aleatórios e mostra a senha do admin),
o venv do Python e instala as dependências — precisa de internet só nessa vez.

**Sandbox do terminal:** rodando como root de verdade, os comandos rodam como o usuário `nobody`
(uid 65534). Como usuário comum, no Termux ou no PRoot isso não é possível, então os comandos
rodam como o próprio usuário, mantendo os limites de CPU/memória/escrita (o log avisa).
`SANDBOX_DROP_PRIVILEGES=true|false` força um dos modos.

### Jeito manual

**Backend** (`backend/.env` ou variáveis de ambiente):

```
SQLITE_PATH=/caminho/para/harness.db   # opcional; padrão backend/data/harness.db
JWT_SECRET=<string aleatória longa>
SECRETS_KEY=<string aleatória longa>
ADMIN_EMAIL=admin@harness.app
ADMIN_PASSWORD=<sua senha>
WORKSPACE_ROOT=/caminho/para/workspace_root
CORS_ORIGINS=http://localhost:3000
```

```
cd backend
pip install -r requirements.txt          # só o necessário para rodar
# pip install -r requirements-dev.txt    # + testes e lint (pytest, black, flake8, mypy)
uvicorn server:app --host 0.0.0.0 --port 8001
```

**Frontend** (`frontend/.env`): `REACT_APP_BACKEND_URL=http://localhost:8001`. Sem essa variável o
frontend usa `http://<host atual>:8001`. Ela é lida no `yarn start`, então reinicie após mudar.

```
cd frontend
yarn install
yarn start
```

**Migrando dados de um MongoDB antigo** (uma vez só; precisa do mesmo `SECRETS_KEY`):

```
cd backend
MONGO_URL=mongodb://localhost:27017 DB_NAME=test_database python migrate_mongo_to_sqlite.py
```

Login: `ADMIN_EMAIL` / `ADMIN_PASSWORD` (a senha do `.env` é reaplicada a cada startup).
5 tentativas erradas bloqueiam o login por 15 min.
