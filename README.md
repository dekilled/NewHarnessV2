# Here are your Instructions

## Rodando offline (localhost)

Pré-requisitos: Python 3.11+ e Node 18+. O banco é SQLite (arquivo local, nada para instalar).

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
pip install -r requirements.txt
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
