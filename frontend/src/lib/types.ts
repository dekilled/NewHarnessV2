export type Mode = "chat" | "plan" | "build" | "workspace";
/** A card of questions she ends an answer with (backend modes.extract_questions). */
export type AskOption = { label: string; description?: string };
export type AskQuestion = { question: string; context?: string; options: AskOption[]; multiple?: boolean };
export type AskAnswer = { question: string; choices: string[]; other: string };
export type MemoryKind = "preference" | "decision" | "fact";

export interface Project {
  id: string;
  name: string;
  folder: string;
  description: string;
  system_prompt: string;
  personality: string;
  index_status: string;
  index_error: string;
  indexed_at: string | null;
  chunk_count: number;
  embedded: boolean;
  mode?: string | null;
  allowed_commands?: string[];
  /** "Não sai daqui": its memories don't go to other conversations (backend/memories.py). */
  keep_here?: boolean;
  /** Who leads the story (backend/story.py); empty: the type's default (História: autor). */
  rein?: "" | "autor" | "parceria" | "livre";
}

/** An action: one thing the Lumna does (Chat, Planner, Build, or one derived from them; backend modes.py). */
export interface ModeRecipe {
  key: string;
  name: string;
  tagline: string;
  icon: string;
  color: string;
  engine: "chat" | "plan" | "build";
  instructions: string;
  files: boolean;
  terminal: boolean;
  context: boolean;
  ask: boolean;
  approval: "plan" | "file";
  builtin: boolean;
  template: string;
  /** In the listing: the modes that use it. */
  modes?: string[];
}
export type ActionDef = ModeRecipe;
/** A mode: a set of actions with a focus, its tools and look. Each project uses one. */
export interface ModeSet {
  key: string;
  name: string;
  tagline: string;
  icon: string;
  color: string;
  focus: string;
  actions: string[];
  tools: string[];
  /** She may pass the turn between actions by herself (Chat → Planner). */
  auto_switch: boolean;
  builtin: boolean;
  template: string;
  /** In the listing: the projects that use it. */
  projects?: string[];
}
export interface ModeSetTemplate { key: string; name: string; tagline: string; icon: string; color: string; actions: string[]; needs: string; added: boolean }
export interface ActionTemplate { key: string; name: string; tagline: string; icon: string; color: string; engine: ModeRecipe["engine"]; added: boolean }
export type PlanFile = { path: string; op: "create" | "edit" | "delete"; why?: string };
export type PlanDoc = { title: string; summary: string; steps: string[]; files: PlanFile[] };
export type BuildInfo = { plan_id: string; title: string; applied: string[]; outside: string[]; missing: string[] };

export interface Session {
  id: string;
  project_id: string | null;
  title: string;
  pinned?: boolean;
  mode: Mode;
  mode_id?: string | null;
  system_prompt: string;
  updated_at: string;
}

export interface Citation {
  source: string;
  source_type: string;
  idx: number;
  score: number;
  suspicious: boolean;
  method: string;
  snippet?: string;
  text?: string;
}

/** Something she made that opens by itself: a file of a project, or (from the Chat) an attachment. */
export type Artifact = { title: string; about: string; kind: "page" | "doc" | "image"; project_id?: string | null; path?: string; attachment_id?: string; text?: string };

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode: Mode;
  mode_id?: string | null;
  plan?: boolean;
  plan_status?: string;
  plan_doc?: PlanDoc | null;
  plan_doc_status?: "" | "proposed" | "approved" | "superseded" | "rejected";
  /** The Chat passed the turn to this action (the Planner): the page switches and asks for the plan. */
  handoff?: string | null;
  /** Sent by the app for the user (asking the plan, building it): drawn as a step marker. "pen": his own words, with the pen armed. */
  marker?: "plan" | "build" | "continue" | "offer" | "pen" | null;
  /** Fluid conversation: the action she offered to do; "vai" (or "Fazer") builds it (backend intent.py). */
  offer?: string;
  plan_done?: string[];
  build?: BuildInfo | null;
  questions?: AskQuestion[];
  answers?: AskAnswer[] | null;
  model?: string;
  provider?: string;
  task?: string;
  citations?: Citation[];
  action_ids?: string[];
  attachments?: string[];
  interrupted?: boolean;
  skill_id?: string | null;
  created_at?: string;
  streaming?: boolean;
  /** The report of an agent that ended (lib/agents.ts). */
  agent?: { id: string; n: number; title: string; status: "done" | "failed"; closing: boolean } | null;
  ended_now?: boolean; // only on this page: the answer ended while he watched
  /** While streaming: how long the text was when her last tool started or ended (she is still working if it didn't grow). */
  calling?: { name: string; path: string };  // the call she is writing now (a long file takes a while)
  paused_at?: number;
  error?: string;
  tools?: ToolUse[];
  tools_offered?: string[];
  /** What she claimed and the receipt of each thing (backend truth.ledger). */
  proofs?: {
    claims: { said: string; kind: string; tools: string[]; files: string[] }[];
    open: string[];
    caught: string[];
    spent?: { usd: number; tokens: number; guessed: boolean };
  } | null;
  /** The app she opened in this answer and that worked: "Abrir o app". */
  app?: { id: string; project_id: string; command: string; folder: string } | null;
  /** The APK a GitHub build of hers made: "Instalar o APK" (backend git_tools.py). */
  apk?: { repo: string; name: string; size_mb: number; asset_id?: number; artifact_id?: number; url: string } | null;
  /** The screens of this answer: opened, used and downloaded from the conversation (backend artifacts.py). */
  artifacts?: Artifact[];
  /** The conversation became this project's in this answer; `after`: the end of what she had written by then. */
  moved?: { project_id: string; name: string; after: string } | null;
  /** An answer made by two models (backend duo.py); `fallback`: the talker that didn't answer. */
  duo?: { talker?: string; worker?: string; task?: string; adult?: boolean; swapped?: string; result?: string; fallback?: string } | null;
  /** Who said no to the request, and why (backend refusals.py). */
  refused?: { who: "emma" | "provider" | "image" | "app"; name: string; why: string } | null;
  check?: string[]; // what the app itself says under the answer (backend/truth.py)
}

/** A tool the Lumna used while answering (Modo Full). "confirm" waits for the user's OK. */
export interface ToolUse {
  id: string;
  name: string;
  args: Record<string, any>;
  status: "running" | "confirm" | "ok" | "error" | "denied";
  summary: string;
  sources?: { title: string; url: string }[];
  confirm?: { label: string; reason: string; always?: boolean; danger?: boolean; shown?: string };
  line?: string; // a command running now: the last line it printed
  /** A command's receipt (backend shell_tools.py). */
  run?: { command: string; kinds: string[]; ok: boolean; exit: number | null; ms: number; changed: boolean; output: string };
  /** Something she kept about him (backend memories.py); gone: he deleted it. */
  memory?: { id: string; text: string; project: string; gone?: boolean };
  check?: boolean; // only confirm it can run now (the page runs it after the answer)
  /** He answered this call himself: what it showed him. */
  asked?: { shown: string; label: string };
  deferred?: boolean; // confirmed; runs right after the answer
}

export interface Action {
  id: string;
  project_id: string;
  type: "edit" | "delete" | "command" | "run" | "git_push" | "move";
  path: string;
  /** The command; for a move, where the file was. */
  command: string;
  old_content?: string | null;
  new_content?: string | null;
  status: string;
  result: string;
  origin: string;
  created_at: string;
  /** Ran without asking: a file of the approved plan, a command allowed for good, or a harmless one. */
  auto?: "plan" | "always" | "free" | "";
  session_id?: string | null;
  message_id?: string | null;
  /** Commands and deletes (backend/destructive.py): runs by itself, waits for approval, or always waits. */
  level?: "free" | "ask" | "danger" | "";
  /** Why a "danger" one needs a careful look. */
  danger?: string;
}

export interface Memory {
  id: string;
  project_id: string;
  kind: MemoryKind;
  content: string;
  source: string;
  created_at: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  mode: Mode;
  template: string;
  icon: string;
  tags: string[];
  builtin: boolean;
  next_skill_id?: string | null;
}

export interface AppProcess {
  id: string;
  project_id: string;
  command: string;
  port: number;
  status: "starting" | "running" | "exited" | "crashed" | "stopped";
  exit_code: number | null;
  started_at: string;
  errors: number;
  profile: string;
  uptime_s: number | null;
  kind?: "app" | "api" | "task";
  folder?: string;
  /** The app's door, which hears what breaks in its page (backend preview_tap.py). */
  view_port?: number | null;
  page_errors?: string[];
  page_total?: number;
}

export interface Provider {
  id: string;
  name: string;
  preset: string;
  base_url: string;
  models: string[];
  has_key: boolean;
  api_key_masked: string;
  /** venice, gemini, groq, openrouter, openai, claude, ollama or custom (backend provider_options.py) */
  kind?: string;
  /** model -> sampling parameters it refuses, which the app never sends (backend llm.py) */
  refused_params?: Record<string, string[]>;
  options?: Record<string, string | number | boolean>;
  extra_json?: string;
}

export interface RouteTarget {
  provider_id: string;
  model: string;
}

/** A model's sampling (Ajustes → Roteamento); null/absent = the provider's default. */
export interface Sampling {
  temperature?: number | null;
  top_p?: number | null;
  frequency_penalty?: number | null;
  presence_penalty?: number | null;
  /** How this model uses tools (backend tool_modes.py): auto (what was detected), native or text. */
  tools_mode?: "auto" | "native" | "text" | null;
}

/** What was found about a model (backend Settings.model_caps). */
export interface ModelCaps {
  native_tools: boolean;
  source: string;
  at: string;
}

export interface Settings {
  routing: Record<string, RouteTarget>;
  /** "provider_id::model" -> Sampling */
  model_params?: Record<string, Sampling>;
  /** "provider_id::model" -> what was detected */
  model_caps?: Record<string, ModelCaps>;
  embedding: { enabled: boolean; base_url: string; model: string; has_key: boolean; api_key_masked: string };
  image_gen: { enabled: boolean; base_url: string; model: string; size: string; has_key: boolean; api_key_masked: string };
  voice: { voice_id: string; tts_model: string; asr_model: string; language: string; auto_read: boolean; has_key: boolean; api_key_masked: string;
    tts_engine: "fish" | "local"; stt_engine: "fish" | "local"; whisper_model: string; local_voice: string;
    /** the server can speak / hear: Fish with its key, or the PC's local engines */ server_tts: boolean; server_stt: boolean };
  /** The NSFW profile's (empty while in SFW: the server never sends it then). */
  personality: string;
  system_prompt: string;
  /** The SFW profile's (empty while in NSFW). */
  personality_sfw: string;
  system_prompt_sfw: string;
  /** The profile these settings were read in (its texts are the ones filled in). */
  profile_nsfw: boolean;
  /** "Abrir sempre no perfil privado". */
  nsfw_on_start: boolean;
  /** Emma's photo (data URL); empty: the app's own. */
  emma_photo?: string;
  sandbox_profile: string;
  /** One model talks, another works (backend duo.py). */
  duo?: boolean;
  /** On test (Developer): agents work at the same time inside a project (backend agents.py). */
  agents?: boolean;
  /** On test: a small sign in the place of their block. */
  agents_quiet?: boolean;
  tools: { protocol: "auto" | "native" | "text"; max_steps: number; max_cost?: number; app_hours?: number; permissions: Record<string, "auto" | "ask" | "off"> };
}

export interface LastRun {
  citations: Citation[];
  model: string;
  provider: string;
  task: string;
  mode: Mode;
  memories_used: number;
  summary?: boolean;
}

export interface QueuedPrompt {
  content: string;
  mode: Mode;
  skill_id?: string;
}

export interface Attachment {
  id: string;
  mime: string;
  name: string;
  size: number;
  kind: "upload" | "generated";
}

/** What the sandbox profiles are called on screen (backend workspace_runtime.PROFILES). */
export const PROFILE_NAMES: Record<string, string> = { safe: "Observar", build: "Dupla", full: "Full" };
