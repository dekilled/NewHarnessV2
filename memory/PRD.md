# AI Harness — PRD

## Original problem statement
Web app pessoal com chat livre + Workspace controlado para planejar, gerar e iterar apps, histórias e projetos usando RAG, memória por projeto, skills e sandbox com editor, terminal e preview. Modos Chat/Plan/Build/Workspace; providers compatíveis OpenAI com presets e roteamento por tarefa (chat/planner/rag/coder); aprovação humana para editar/deletar/executar; perfis de sandbox safe/build/full; auditoria. Stack: React + TypeScript, FastAPI, MongoDB.

## User choices
- LLM: Ollama Cloud (OpenAI-compatible, https://ollama.com/v1), model gemma4:31b-cloud
- Auth: not needed for now
- Embeddings: Google Gemini free (gemini-embedding-001 via OpenAI-compatible endpoint) — key pending; BM25 fallback
- First delivery focus: chat, skills, work-type differentiation (modes)
- Terminal: start with safe profile

## Architecture
- Agent Runtime (routes_chat.py, prompts.py, llm.py): decides/proposes; actions parsed from `<<<HARNESS:EDIT|DELETE|COMMAND>>>` text blocks (no tool-calling dependency)
- Workspace Runtime (workspace_runtime.py): root-confined file ops, policy-checked command exec (allowlist/denylist, no shell metachars, rlimits, timeout)
- RAG (rag.py): chunking, binary/large-file skip, suspicious-content (prompt injection) flag, embeddings optional else BM25; URL ingestion
- Mongo collections: providers, settings, projects, sessions, messages, memories, skills, actions, rag_chunks, audit_logs
- Frontend: TS IDE shell — TopBar+ModeSwitcher, LeftSidebar (projects/sessions/memory/skills), center Chat or Workspace (file tree + Monaco + preview + compact chat), RightPanel (RAG context/citations/sources), BottomPanel (terminal/approvals/audit), /config page

## Implemented (2026-06)
- Providers CRUD + presets (Ollama, OpenAI, Gemini, Claude, custom), capability test (chat/streaming/JSON), /models fetch, masked keys
- Task routing chat/planner/rag/coder; global personality + system prompt; per-project and per-session prompts
- SSE streaming chat with non-stream fallback; 4 modes with distinct prompts, colors, capabilities, suggestions
- Sessions per project/free chat; project memory (pref/decision/fact), "Registrar decisão" from Plan, LLM memory extraction with approval
- Skills with {{variables}}, mode binding, 6 builtins, run dialog, composer quick picker
- Approval queue with diff viewer, approve/reject, conflict detection by hash, optional "registrar na memória"
- Workspace: file tree, Monaco editor, diff-before-save, static preview iframe (sandboxed)
- Safe terminal; build/full profiles shown as "em breve"
- Audit logs for chat, commands, actions, files, config

## Iteration 2 (2026-06)
- Gemini embeddings (gemini-embedding-001, 3072d) configured; vector RAG active, BM25 fallback
- Sandbox Build profile enabled: node/npm/yarn/pnpm/python/pip (.venv only), install scripts off, pip wheels only, isolated HOME, 500MB file limit
- Process manager (processes.py): ports 4100-4199, max 3 apps, 1h lifetime, logs ring buffer with error detection, health check, stop/restart; `{PORT}` placeholder
- Live preview via backend proxy /api/projects/{pid}/proxy/ (HTML absolute URL rewriting); Preview "Estático | App ao vivo"; bottom "Processos" tab
- New action type RUN (AI proposes app start → approval starts process)
- Skill chaining: next_skill_id + `{{saida_anterior}}`; "Encadear →" button after skill output; builtins "Implementar spec", "Rodar app no preview"

## Iteration 3 — Security hardening (2026-06)
- Security audit FAIL → fixed: auth gate on all /api (JWT email/password admin from .env + Emergent Google login allowlisted), brute-force lockout, Origin/CSRF check, explicit CORS
- SSRF guard (netguard.py) on URL ingest (manual redirect checks), provider/embedding base_url
- Sandbox drops to uid nobody, inline eval flags & npx/npm exec denied, .env 0600
- API keys Fernet-encrypted at rest; tokenized preview/proxy URLs (/api/pv, /api/px) with CSP sandbox
- Re-audit: CONDITIONAL PASS (remaining: DNS-rebinding TOCTOU in SSRF guard [authenticated only], refresh-token revocation, secrets in .env)

## Iteration 5 — Offline-first auth (2026-06)
- Requisito do usuário: a ferramenta roda OFFLINE na máquina (http://localhost) e só fala com providers na nuvem → auth não pode depender de nuvem
- Google OAuth REMOVIDO por completo (backend: rota /auth/google/session, EMERGENT_SESSION_URL, google_allowlist, path session_token em current_user, índices user_sessions; frontend: botão Google, AuthCallback, rota de hash session_id)
- Auth agora é local JWT email/senha, TOKEN-BASED via header `Authorization: Bearer` (tokens no localStorage: harness_access/harness_refresh) — funciona em http/https, online ou offline
- login retorna access_token+refresh_token no corpo; refresh aceita {refresh_token} no corpo; api.ts anexa Bearer via request interceptor; streamChat usa authHeader()
- Cookies ainda são setados no login (compat HTTPS) mas não são necessários; em http://localhost o browser os descarta e o Bearer assume
- Acesso restrito só ao admin do .env (sem cadastro, sem allowlist de emails)
- Testado (iteration_5): backend 9/9, frontend 8/8 incl. persistência em 4 reloads

## Iteration 7 — Personalização Visual / Aparência (2026-06)
- Nova aba "Aparência" em /config (primeira aba, aberta por padrão) com PRÉVIA AO VIVO
- Background: upload desktop + mobile (comprimidos via canvas p/ caber no localStorage), overlay escuro com opacidade ajustável, camada #harness-bg fixa
- Superfícies translúcidas: opacidade + blur para header, sidebar esquerda, painel direito e painel inferior; toggle "transparência sem blur" no header. Aplicado via <style id=harness-theme> sobre os data-testids das superfícies
- 6 papéis de cor (primária, secundária, terciária, highlight, título, subtítulo) via CSS vars + override curado de utilitárias indigo/cyan/fuchsia/slate
- Fontes: família (lista curada offline) + escala da interface (zoom no cockpit-root)
- Temas nomeados: salvar/alternar/editar/excluir + 6 presets de fábrica (Padrão, Escuro Roxo, Meia-noite, Vidro, Âmbar Terminal, Neon) + restaurar padrão
- Armazenamento 100% local (localStorage: harness_themes, harness_active_theme), escopo global, offline. Fases 2/3 (temas por projeto, export/import, sync servidor, light mode) ficam para depois
- Arquivos: lib/theme.ts, context/ThemeContext.tsx, components/settings/AppearanceSection.tsx; App.tsx (ThemeProvider), SettingsPage.tsx (aba)
- Testado (iteration_7): 12/12 itens de aceitação, 100% frontend, persistência em reload OK, sem regressão no cockpit

## Backlog
- P2: Pin resolved IP in SSRF guard (DNS rebinding); server-side refresh-token revocation
- P1: Full profile in real isolated containers with network policy (namespace isolation unavailable on this host)
- P1: HMR/websocket proxying for dev servers (Vite/Next) 
- P1: Git-native commits per approved change + rollback
- P2: log/memory retention policy, multi-root workspaces, advanced agent observability
