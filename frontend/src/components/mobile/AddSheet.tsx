// The + of the phone's message box: what goes along with the message, ready orders and how it is answered.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, Database, FileText, History, ImagePlus, Images, Music, Sparkles } from "lucide-react";
import { Folha } from "@/components/common/Folha";
import { Ic, type IcName } from "./Ic";

/** An order he can finish: it fills the box, and he sends it. */
type Order = { label: string; hint: string; text: string; icon: IcName };
const LOOSE: Order[] = [
  { label: "Criar um app", hint: "Você conta a ideia e ela vira projeto", text: "Cria um app pra mim: ", icon: "art" },
  { label: "Virar projeto", hint: "Esta conversa ganha uma pasta própria", text: "Transforma essa conversa em projeto", icon: "pasta" },
];
const INSIDE: Order[] = [
  { label: "Construir", hint: "Ela mexe nos arquivos do projeto", text: "Constrói ", icon: "lapis" },
  { label: "Abrir o app", hint: "Para usar aqui mesmo", text: "Abre o app do projeto", icon: "abre" },
  { label: "Rodar os testes", hint: "E contar o que passou e o que falhou", text: "Roda os testes e me conta o que passou e o que falhou", icon: "term" },
  { label: "Desfazer a última construção", hint: "Os arquivos voltam como estavam", text: "Desfaz isso", icon: "de" },
];
const ALWAYS: Order[] = [
  { label: "Pesquisar na internet", hint: "Com as fontes", text: "Pesquisa na internet: ", icon: "ativ" },
  { label: "Me lembrar", hint: "Diga o quê e quando", text: "Me lembra de ", icon: "sino" },
];

type Props = {
  open: boolean; onClose: () => void; inProject: boolean;
  onCamera?: () => void; onPhotos: () => void; onFiles: () => void; onAudio: () => void; onSkills: () => void;
  onImage?: () => void; rag?: { on: boolean; set: (v: boolean) => void }; onOrder: (text: string) => void;
};

export const AddSheet = ({ open, onClose, inProject, onCamera, onPhotos, onFiles, onAudio, onSkills, onImage, rag, onOrder }: Props) => {
  const nav = useNavigate();
  const [orders, setOrders] = useState(false);
  const close = () => { onClose(); setOrders(false); };
  const then = (f: () => void) => () => { close(); f(); };
  if (orders) {
    return (
      <Folha open={open} onClose={close} title="Comandos" hint="Toque em um e ele vai para a caixa de mensagem. Você completa e envia." testId="composer-commands-sheet"
        tools={<button className="lm-ib -mt-1" onClick={() => setOrders(false)} aria-label="Voltar" data-testid="composer-commands-back"><Ic n="volta" /></button>}>
        {[...(inProject ? INSIDE : LOOSE), ...ALWAYS].map((o, i) => (
          <button key={o.label} className="lm-rw" onClick={then(() => onOrder(o.text))} data-testid={`composer-command-${i}`}>
            <Ic n={o.icon} /><span className="m"><b>{o.label}</b><small>{o.hint}</small></span>
          </button>
        ))}
        <button className="lm-rw !border-b-0" onClick={then(() => nav("/comandos"))} data-testid="composer-commands-log"><History strokeWidth={1.9} /><span className="m"><b>Comandos que você já deu</b></span><Ic n="vai" className="e" /></button>
      </Folha>
    );
  }
  const tiles = [
    onCamera && { id: "composer-menu-camera", label: "Câmera", I: Camera, on: onCamera },
    { id: "composer-menu-photo", label: "Imagem", I: Images, on: onPhotos },
    { id: "composer-menu-attach", label: "Arquivo", I: FileText, on: onFiles },
    { id: "composer-menu-audio", label: "Áudio", I: Music, on: onAudio },
  ].filter((t): t is Exclude<typeof t, undefined | false> => !!t);
  return (
    <Folha open={open} onClose={close} title="Adicionar" testId="composer-plus-menu">
      <div className="lm-add" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
        {tiles.map(({ id, label, I, on }) => <button key={id} onClick={then(on)} data-testid={id}><span><I strokeWidth={1.8} /></span>{label}</button>)}
      </div>
      <button className="lm-rw" onClick={() => setOrders(true)} data-testid="composer-menu-commands"><Ic n="raio" /><span className="m"><b>Comandos</b></span><Ic n="vai" className="e" /></button>
      <button className="lm-rw" onClick={then(onSkills)} data-testid="composer-menu-skills"><Sparkles strokeWidth={1.9} style={{ color: "var(--lm-ter)" }} /><span className="m"><b>Skills</b></span><Ic n="vai" className="e" /></button>
      {onImage && <button className="lm-rw" onClick={then(onImage)} data-testid="composer-image-mode-btn"><ImagePlus strokeWidth={1.9} style={{ color: "var(--lm-ter)" }} /><span className="m"><b>Gerar imagem</b></span></button>}
      {rag && <button className="lm-rw" onClick={() => rag.set(!rag.on)} role="switch" aria-checked={rag.on} data-testid="composer-rag-toggle"><Database strokeWidth={1.9} /><span className="m"><b>Busca no projeto</b><small>Ela consulta o que foi indexado</small></span><span className={`lm-sw ${rag.on ? "on" : ""}`} /></button>}
    </Folha>
  );
};
