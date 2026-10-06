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
  modes?: string[] | null;
}

/** A mode: how the Lumna works in a conversation (backend modes.py). */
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
  tools: string[];
  approval: "plan" | "file";
  requires: string[];
  builtin: boolean;
  template: string;
  active: boolean;
  enabled?: boolean;
  blocked?: string[];
}
export interface ModeTemplate { key: string; name: string; tagline: string; icon: string; color: string; engine: ModeRecipe["engine"]; requires: string[]; needs: string; added: boolean }

export interface Session {
  id: string;
  project_id: string | null;
  title: string;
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

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode: Mode;
  mode_id?: string | null;
  plan?: boolean;
  plan_status?: string;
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
  error?: string;
  tools?: ToolUse[];
  tools_offered?: string[];
}

/** A tool the Lumna used while answering (Modo Full). "confirm" waits for the user's OK. */
export interface ToolUse {
  id: string;
  name: string;
  args: Record<string, any>;
  status: "running" | "confirm" | "ok" | "error" | "denied";
  summary: string;
  sources?: { title: string; url: string }[];
  confirm?: { label: string; reason: string };
  check?: boolean; // only confirm it can run now (the page runs it after the answer)
  deferred?: boolean; // confirmed; runs right after the answer
}

export interface Action {
  id: string;
  project_id: string;
  type: "edit" | "delete" | "command" | "run" | "git_push";
  path: string;
  command: string;
  old_content?: string | null;
  new_content?: string | null;
  status: string;
  result: string;
  origin: string;
  created_at: string;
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
}

export interface Provider {
  id: string;
  name: string;
  preset: string;
  base_url: string;
  models: string[];
  has_key: boolean;
  api_key_masked: string;
}

export interface RouteTarget {
  provider_id: string;
  model: string;
}

export interface Settings {
  routing: Record<string, RouteTarget>;
  embedding: { enabled: boolean; base_url: string; model: string; has_key: boolean; api_key_masked: string };
  image_gen: { enabled: boolean; base_url: string; model: string; size: string; has_key: boolean; api_key_masked: string };
  voice: { voice_id: string; tts_model: string; asr_model: string; language: string; auto_read: boolean; has_key: boolean; api_key_masked: string;
    tts_engine: "fish" | "local"; stt_engine: "fish" | "local"; whisper_model: string; local_voice: string;
    /** the server can speak / hear: Fish with its key, or the PC's local engines */ server_tts: boolean; server_stt: boolean };
  personality: string;
  system_prompt: string;
  sandbox_profile: string;
  tools: { protocol: "auto" | "native" | "text"; permissions: Record<string, "auto" | "ask" | "off"> };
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
