import { useEffect, useState } from "react";
import { ImageOff, Loader2 } from "lucide-react";
import { authBlobUrl } from "@/lib/api";

/** <img> for an authenticated API path (e.g. /attachments/<id>, /projects/<id>/raw?path=…). */
export const AuthImage = ({ path, alt = "", className = "", onClick, testId }: { path: string; alt?: string; className?: string; onClick?: () => void; testId?: string }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    setFailed(false);
    authBlobUrl(path).then((u) => alive && setUrl(u), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [path]);
  if (failed) return <div className={`grid place-items-center bg-slate-900 text-slate-600 ${className}`}><ImageOff className="w-5 h-5" /></div>;
  if (!url) return <div className={`grid place-items-center bg-slate-900 ${className}`}><Loader2 className="w-4 h-4 animate-spin text-slate-600" /></div>;
  return <img src={url} alt={alt} onClick={onClick} data-testid={testId} className={`${className} ${onClick ? "cursor-zoom-in" : ""}`} />;
};
