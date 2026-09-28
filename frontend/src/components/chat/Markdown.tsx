import { useRef, useState, ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

const Pre = ({ children }: { children?: ReactNode }) => {
  const ref = useRef<HTMLPreElement>(null);
  const [ok, setOk] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(ref.current?.innerText || "");
    setOk(true);
    setTimeout(() => setOk(false), 1200);
  };
  return (
    <div className="relative group">
      <pre ref={ref}>{children}</pre>
      <button data-testid="code-copy-btn" onClick={copy} className="absolute top-1.5 right-1.5 p-1.5 rounded-md bg-slate-800/90 text-slate-300 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity" aria-label="Copiar código">
        {ok ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};

export const Markdown = ({ children }: { children: string }) => (
  <div className="md text-[13.5px] text-slate-300">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: (p) => <a {...p} target="_blank" rel="noreferrer" />, pre: ({ children }) => <Pre>{children}</Pre> }}>
      {children}
    </ReactMarkdown>
  </div>
);
