import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { api } from "@/lib/api";

type Field = { key: string; label: string; kind: "bool" | "int" | "float" | "enum" | "text"; where: string; hint: string; choices: string[]; min: number | null; max: number | null; default_label: string };
type Schema = { fields: Record<string, Field[]>; safety_levels: string[] };
export type Opts = Record<string, string | number | boolean>;

let cached: Promise<Schema> | null = null;
const loadSchema = () => (cached ??= api.get<Schema>("/providers/options-schema").then((r) => r.data).catch(() => { cached = null; return { fields: {}, safety_levels: [] }; }));

const NAMES: Record<string, string> = { venice: "Venice", gemini: "Google Gemini", groq: "Groq", openrouter: "OpenRouter", openai: "OpenAI", claude: "Claude", ollama: "Ollama" };
const LEVEL: Record<string, string> = { OFF: "desligado (OFF)", BLOCK_NONE: "não bloquear", BLOCK_ONLY_HIGH: "só o grave", BLOCK_MEDIUM_AND_ABOVE: "médio pra cima", BLOCK_LOW_AND_ABOVE: "quase tudo" };
const box = "w-full bg-surface-sunken border border-line rounded px-2 py-1.5 text-xs focus:outline-none focus:border-brand-500";

const FieldInput = ({ f, value, onChange }: { f: Field; value: Opts[string] | undefined; onChange: (v: Opts[string] | undefined) => void }) => {
  if (f.kind === "bool")
    return (
      <select className={box} value={value === undefined ? "" : value ? "1" : "0"} onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value === "1")} data-testid={`provider-opt-${f.key}`}>
        <option value="">{f.default_label}</option>
        <option value="1">ligado</option>
        <option value="0">desligado</option>
      </select>
    );
  if (f.kind === "enum")
    return (
      <select className={`${box} font-mono`} value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value || undefined)} data-testid={`provider-opt-${f.key}`}>
        <option value="">{f.default_label}</option>
        {f.choices.map((c) => <option key={c} value={c}>{f.where === "google_safety" ? LEVEL[c] || c : c}</option>)}
      </select>
    );
  return (
    <input className={`${box} font-mono`} type={f.kind === "text" ? "text" : "number"} step={f.kind === "float" ? 0.05 : 1} min={f.min ?? undefined} max={f.max ?? undefined}
      placeholder={f.default_label} value={value === undefined ? "" : String(value)} data-testid={`provider-opt-${f.key}`}
      onChange={(e) => onChange(e.target.value === "" ? undefined : f.kind === "text" ? e.target.value : Number(e.target.value))} />
  );
};

/** "Configurações do provedor": only what this kind of provider takes, plus a JSON for anything else.
 *  Closed by default; the summary says how many options are set. */
export const ProviderOptions = ({ kind, options, extraJson, onChange }: {
  kind: string; options: Opts; extraJson: string; onChange: (options: Opts, extraJson: string) => void;
}) => {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { loadSchema().then(setSchema); }, []);
  const fields = schema?.fields[kind] || [];
  const set = Object.keys(options).length + (extraJson.trim() ? 1 : 0);
  let jsonError = "";
  if (extraJson.trim()) {
    try {
      const v = JSON.parse(extraJson);
      if (!v || typeof v !== "object" || Array.isArray(v)) jsonError = "precisa ser um objeto: { \"chave\": valor }";
    } catch (e) {
      jsonError = "JSON inválido";
    }
  }
  const put = (key: string, v: Opts[string] | undefined) => {
    const next = { ...options };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onChange(next, extraJson);
  };
  const safety = fields.filter((f) => f.where === "google_safety");
  const plain = fields.filter((f) => f.where !== "google_safety");
  return (
    <div className="mt-3 rounded-md border border-line/70" data-testid={`provider-options-${kind}`}>
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-fg-muted hover:text-fg" data-testid="provider-options-toggle">
        <ChevronRight className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="font-medium text-fg-soft">Configurações do provedor</span>
        {NAMES[kind] && <span className="text-fg-subtle">· {NAMES[kind]}</span>}
        <span className="ml-auto text-[11px] text-fg-subtle">{set ? `${set} ${set === 1 ? "ajuste" : "ajustes"}` : "padrão"}</span>
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-3">
          {plain.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-x-3 gap-y-2.5">
              {plain.map((f) => (
                <label key={f.key} className="block">
                  <span className="block text-[11.5px] text-fg-soft">{f.label}</span>
                  <div className="mt-0.5"><FieldInput f={f} value={options[f.key]} onChange={(v) => put(f.key, v)} /></div>
                  {f.hint && <span className="block text-[10.5px] text-fg-subtle mt-0.5 leading-tight">{f.hint}</span>}
                </label>
              ))}
            </div>
          )}
          {safety.length > 0 && (
            <div>
              <div className="text-[11.5px] text-fg-soft">Filtros de segurança do Google</div>
              <p className="text-[10.5px] text-fg-subtle leading-tight mb-1.5">Por categoria. Se o Google recusar pelo modo compatível, o "Testar capacidades" mostra o erro.</p>
              <div className="grid sm:grid-cols-2 gap-x-3 gap-y-2">
                {safety.map((f) => (
                  <label key={f.key} className="flex items-center gap-2">
                    <span className="w-32 shrink-0 text-[11.5px] text-fg-muted">{f.label}</span>
                    <FieldInput f={f} value={options[f.key]} onChange={(v) => put(f.key, v)} />
                  </label>
                ))}
              </div>
            </div>
          )}
          {!fields.length && <p className="text-[11.5px] text-fg-subtle">Este provedor não tem opções próprias conhecidas: use o JSON extra.</p>}
          <label className="block">
            <span className="block text-[11.5px] text-fg-soft">JSON extra (avançado)</span>
            <textarea value={extraJson} onChange={(e) => onChange(options, e.target.value)} rows={3} spellCheck={false} placeholder='{ "seed": 42 }' data-testid="provider-extra-json"
              className={`${box} font-mono mt-0.5 resize-y ${jsonError ? "border-danger-500/70" : ""}`} />
            <span className={`block text-[10.5px] mt-0.5 ${jsonError ? "text-danger-300" : "text-fg-subtle"}`}>
              {jsonError || "Qualquer outro campo que o provedor aceite; vai junto em toda chamada."}
            </span>
          </label>
        </div>
      )}
    </div>
  );
};
