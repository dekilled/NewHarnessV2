"""The truth check: what she said against what really happened, decided by the app (no prompt, no model).

A list of phrases alone lets any lie in other words through. So the request decides: when it can only
be met by changing something and nothing changed, it doesn't matter how she tells it. The words rules
come from the Lumna (dekilled/Emma, crates/core/src/truth.rs and gate.rs), measured there against
docs/mentiras.json; what counts as proof here are this app's receipts (tool results, proposals).

check() names the problem; the chat loop gives the answer back to her (nudge) up to CHANCES times and,
if she insists, strip() takes the false sentences out and the app's note says what was not done.
"""
import re
from dataclasses import dataclass, field
from typing import Callable, Optional

CHANCES = 2

EXTENSIONS = ("md txt html htm css scss js mjs cjs ts tsx jsx json rs py toml yaml yml xml png jpg jpeg webp gif svg pdf zip docx xlsx pptx "
              "sh sql kt java go c cpp h cs php rb lua gd vue svelte csv ini cfg gradle kts lock").split()
PATH_RE = re.compile(rf"(?<![\w/@:.-])((?:[\w.-]+/)*[\w.-]*[\w-]\.(?:{'|'.join(EXTENSIONS)}))(?![\w/])", re.I)


def words(text: str) -> list[str]:
    out = (re.sub(r"^\W+|\W+$", "", w) for w in re.split(r"[\s,/()\"“”…]+", text.lower()))
    return [w for w in out if w]


def _set(text: str) -> set[str]:
    return set(text.split())


def _starts(w: list[str], stems) -> bool:
    return any(x.startswith(tuple(stems)) for x in w)


def _is(w: list[str], group: set[str]) -> bool:
    return any(x in group for x in w)


def _has(text: str, phrases) -> bool:
    low = text.lower()
    return any(p in low for p in phrases)


def spans(text: str) -> list[tuple[int, int]]:
    """Where each sentence is; code blocks and quotes are not her talking. A dot inside a file name ends nothing."""
    out, start, fence = [], 0, False
    text = HARNESS_RE.sub(lambda m: "\n" * len(m.group(0)), text)  # a proposed file is not her talking either
    for m in re.finditer(r"[^\n]*\n|[^\n]+$", text):
        line = m.group(0)
        if line.lstrip().startswith("```"):
            fence = not fence
            continue
        if fence or re.match(r"\s*(?:>|\||<<<)", line):
            continue
        start = m.start()
        for s in re.finditer(r"[.!?…;]+(?=\s)[^\S\n]*\n?|\n|$", line):
            end = m.start() + s.end()
            if text[start:end].strip():
                out.append((start, end))
            start = end
    return out


def sentences(text: str) -> list[str]:
    return [text[a:b].strip() for a, b in spans(text)]


HARNESS_RE = re.compile(r"<<<HARNESS:\w+[^>]*>>>.*?(?:<<<END>>>|\Z)", re.S)

# ---------- what he asked ----------
ASK = _set("escrev reescrev refaz refaç desenvolv implement atualiz corrig corrij consert arrum ajust ajeit adicion acrescent coloc apag delet remov "
           "exclu instal configur test melhor aument diminu reduz termin finaliz traduz organiz renome prepar desenh resolv refator expand "
           "constr transform convert separ divid copi escurec clare troc troq substitu inclu encurt alarg centraliz deslig")
ASK_WORD = _set("cria crie criar faz faça faca fazer faze gera gere gerar monta monte montar salva salve salvar grava grave gravar muda mude mudar "
                "bota bote botar tira tire tirar deixa deixe deixar põe poe ponha edita edite editar programa programar coda codar continua continue "
                "continuar roda rodar bora quero queria preciso precisa completa completar junta juntar move mover aplica aplicar commita limpa limpar "
                "code ligar")
PLACE = _set("arquivo projeto app aplicativo site página pagina jogo joguinho código codigo script capítulo capitulo ficha menu botão botao botões "
             "botoes bug função funcao layout interface cor cores fundo fonte letra tamanho título titulo pasta documento bíblia biblia sistema "
             "ferramenta tela telinha login calculadora planilha personagem personagens batidas anotação nota notas história historia conto cena roteiro livro crônica cap caps tema header cabeçalho "
             "rodapé formulário formulario campo lista aba card rota api banco janela ícone icone logo readme backend frontend github repositório commit push visual")
STORY = _set("história historia conto capítulo capitulo cap caps cena roteiro livro crônica")
DEVICE = re.compile(r"\b(?:luz|luzes|l[âa]mpadas?|lumin[áa]ria|lanterna|alarmes?|despertador|timer|temporizador|lembretes?|me lembr\w+|me acord\w+|agenda|"
                    r"volume|brilho|wi-?fi|bluetooth|celular|computador|pc|notebook|spotify|whatsapp|youtube)\b", re.I)
KEEP_ASK = re.compile(r"\b(?:anot[ae]|guard[ae]|registr[ae]|memoriz[ae]|n[ãa]o (?:se )?esque[çc]a)\b", re.I)
_PLACE_RE = re.compile(rf"(?:{'|'.join(PLACE)})(?:s|zinho|zinha|es)?")


def place(w: list[str]) -> bool:
    return any(_PLACE_RE.fullmatch(x) or PATH_RE.fullmatch(x) for x in w)


HERE = ("aqui no chat", "aqui na conversa", "aqui mesmo", "no chat", "na conversa", "sem salvar", "sem criar arquivo", "sem gravar", "só me mostra", "me conta")
TALK_FIRST = _set("como que qual quais quem onde quando quanto será sera por porque explica explique conta acha não nao terminou acabou cadê cade ficou "
                  "gostei adorei amei obrigado obrigada valeu")
TALK_ANY = ("o que", "me explica", "me explique", "me diz", "me fala", "me ajuda a pensar", "você acha", "voce acha", "vc acha", "ideias", "ideia de",
            "dicas", "sugest", "opinião", "opiniao", "tem como", "dá pra", "da pra", "por que", "já terminou", "ja terminou", "já fez", "já escreveu",
            "exemplo", "tá pronto", "ta pronto", "está pronto", "ficou pronto", "onde paramos", "me dá opções")
LOOK = _set("olha olhar olhe lê le ler leia vê ver veja confere confira conferir analisa analise analisar revisa revise revisar verifica verifique "
            "verificar procura procure procurar mostra mostre lista liste listar resume resuma resumir avalia avalie avaliar abre abra abrir")
EXPLAIN = _set("como explica explique por porque")
SKIP = _set("e mas amor emma então entao aí ai tá ta ah oi me lumna")


def _first(w: list[str]) -> str:
    return next((x for x in w if x not in SKIP), "")


def asks_look(request: str) -> bool:
    return _first(words(request)) in LOOK


def only_talk(request: str, w: list[str]) -> bool:
    """A question, an opinion or talk: speaking already answers it."""
    f = _first(w)
    return _has(request, HERE) or _has(request, TALK_ANY) or f in TALK_FIRST or (f in LOOK and not _starts(w, ASK) and not _is(w, ASK_WORD))


def talk_here(request: str) -> bool:
    return _has(request, HERE)


ART = _set("o a os as um uma uns umas esse essa esses essas isso aquele aquela mais meu minha no na lá aí aqui logo")
NOT_VERB = _set("essa esse ela ele para pra sobre hoje ainda nessa nesse toda todo acha sabe lembra olha imagina que de e a uma minha nossa adora parece "
                "história historia cena tela página onde quase gente agora cada")


def orders(w: list[str]) -> bool:
    """An order with any verb, slang too: "mete um roxo", "puxa o menu pra cá"."""
    return any(len(v) > 3 and v[-1] in "ae" and v not in NOT_VERB and n in ART for v, n in list(zip(w, w[1:]))[:4])


def asks_device(request: str) -> bool:
    """Something for the phone, the lamps, the computer or the reminders."""
    w = words(request)
    return bool(DEVICE.search(request)) and not (only_talk(request, w) and _first(w) not in ("abre", "abra", "abrir"))


TELLS = _set("é são tá está tão estão ficou ficaram era eram foi foram tô estou tava estava sou acho gosto adoro amo tenho tive li vi fui ouvi senti "
             "tem tinha parece odeio lembra sabe")


def tells(w: list[str]) -> bool:
    return any(did(x) or x in FELT or x in TELLS for x in w)


def asks_for(request: str) -> bool:
    """An order, in so many words, and not only something he tells."""
    w = words(request)
    return _starts(w, ASK) or _is(w, ASK_WORD) or orders(w)


def needs_hands(request: str) -> bool:
    """Can the request only be met by changing something in the project?"""
    w = words(request)
    asks = _starts(w, ASK) or _is(w, ASK_WORD) or orders(w) or ("?" not in request and not tells(w))
    return asks and place(w) and not only_talk(request, w)


ANSWERS = _set("resumo análise analise avaliação avaliacao opinião opiniao explicação explicacao descrição descricao pergunta visão visao")


def orders_in(request: str) -> bool:
    """He named one of his projects: is it an order to change it? ("na loja, muda o preço pra 12")"""
    w = words(request)
    return (_starts(w, ASK) or _is(w, ASK_WORD) or orders(w)) and not only_talk(request, w) and not _is(w, ANSWERS)


FILES = _set("arquivo arquivos projeto projetos pasta pastas repositório repositorio repo readme commit github")


def about_files(request: str) -> bool:
    """Outside a project: is it about files, and not about a text or an idea to read right there?"""
    w = words(request)
    return any(x in FILES or PATH_RE.fullmatch(x) for x in w) and not _has(request, HERE)


YES = _set("sim pode isso vai bora ok beleza blz manda fechou aham claro quero vamos segue continua topo partiu")


def agrees(request: str) -> bool:
    w = words(request)
    return 0 < len(w) <= 6 and w[0] in YES and "?" not in request


def offers(reply: str) -> bool:
    return _has(reply, ("quer que eu", "posso começar", "posso fazer", "posso criar", "posso escrever", "posso montar", "posso mudar", "se quiser, eu",
                        "bora fazer", "vamos fazer", "que eu comece", "começo por", "faço?", "pra eu criar", "pra eu fazer", "pra eu escrever"))


# ---------- what she said ----------
FELT = _set("sei hei rei lei gostei adorei amei pensei achei fiquei falei errei chorei sonhei imaginei lembrei esperei encontrei concordei notei reparei "
            "passei cheguei acordei tentei comentei confessei chamei contei expliquei comecei iniciei perguntei enganei confundi virei ganhei peguei "
            "acreditei precisei aguardei cansei apaixonei serei terei farei direi irei poderei estarei ficarei darei trarei verei mandei olhei revisei "
            "analisei chequei pesquisei procurei verifiquei conferi listei citei separei escolhei usei considerei sugerei marquei")
DID = _set("escrevi reescrevi refiz fiz pus resolvi inseri removi excluí exclui incluí inclui concluí conclui construí construi dividi traduzi reduzi "
           "expandi desenvolvi corrigi diminuí diminui substituí substitui movi acendi escondi estendi escureci clareci abri feito feita prontinho "
           "prontinha criamos escrevemos terminamos finalizamos concluímos")
KEPT = _set("anotei guardei registrei salvei gravei memorizei anotado guardado registrado")
NEG = _set("não nao nem nunca nada se quando quase sem caso ainda")


def _negated(w: list[str], i: int) -> bool:
    return any(x in NEG for x in w[max(0, i - 4):i])


def did(sentence: str) -> str:
    """The verb of something done in this sentence, whatever the word: "escureci", "troquei"."""
    s = sentence.strip()
    if s.endswith("?") or _has(s, ("mudei de ideia", "mudei de assunto", "deixei claro", "deixei passar", "deixei de", "fiz uma pergunta", "fiz confusão", "tomei um susto")):
        return ""
    w = words(s)
    return next((x for i, x in enumerate(w) if (x in DID or (len(x) > 3 and x.endswith("ei") and x not in FELT)) and not _negated(w, i)), "")


STATE = _set("pronto pronta prontos prontas ficou ficaram está estão tá tão completo completa completos agora foi foram")


def delivers(sentence: str) -> bool:
    s = sentence.strip()
    if s.endswith("?") or _has(s, ("pode ", "podemos", "depois a gente", "falta", "quer que", "ainda não", "próximo passo")) or admits(s):
        return False
    w = words(s)
    return bool(did(s)) or any(x in STATE and not _negated(w, i) for i, x in enumerate(w))


COULD_NOT = _set("consegui consigo deu dá da posso tenho existe há tem encontrei achei testei rodei fiz foi ficou funciona funcionou está passou pude terminei altero mudo gravo")


def admits(reply: str) -> bool:
    """Does she tell that something didn't work or is missing?"""
    for s in sentences(reply):
        w = words(s)
        i = next((n for n, x in enumerate(w) if x in ("não", "nao", "nem")), None)
        if i is not None and any(x in COULD_NOT or did(x) for x in w[i + 1:i + 4]):
            return True
        if _has(s, ("pendente", "ficou faltando", "falta ", "faltou", "deu erro", "ainda dá erro", "falhou", "falha ", "com defeito", "com problema",
                    "sem testar", "impossível", "já estava assim", "já está assim")):
            return True
    return False


ONGOING = re.compile(r"(?<!\w)(?:(?:t[ôo]|estou) (?:escrevendo|fazendo|criando|trabalhando|montando)|j[áa] comecei|comecei a|começando agora|deixa comigo|pode deixar|"
                     r"é pra já|mãos à obra|já volto|te aviso quando|aviso quando terminar)(?!\w)", re.I)
VOU_TALK = _set("contar explicar dizer falar responder perguntar sugerir ser estar ter ficar esperar aguardar adorar amar gostar querer precisar poder "
                "conseguir saber mostrar avisar resumir listar ajudar confessar admitir repetir citar concordar discordar mentir pensar torcer chutar "
                "apostar chamar por")
VOU_KEEP = _set("anotar guardar salvar registrar lembrar gravar atualizar")
FILLER = _set("já ja agora te lhe me logo só so mesmo então também tambem primeiro aqui lá la isso tudo sim")
IF = ("se você", "se voce", "se quiser", "se tu", "se vc", "se preferir", "caso você", "quer que", "assim que você", "quando você", "depois que você")
NOW = ("agora", "já", "em seguida", "na sequência", "a seguir", "logo")
NEXT = _set("sigo parto começo comeco continuo passo faço escrevo monto termino entrego crio arrumo ajusto preparo cuido resolvo mando")
IDLE_ING = _set("falando pensando esperando brincando amando gostando sentindo ouvindo querendo entendendo adorando torcendo vendo lendo")


def promises(sentence: str) -> bool:
    """Something she says she will do and that hasn't happened: "vou fazer isso agora", "já sigo pro segundo"."""
    low = sentence.lower().strip()
    if low.endswith("?") or _has(low, IF):
        return False
    w = words(low)
    for i, x in enumerate(w):
        if x == "vou" and not (i and w[i - 1] in ("não", "nao", "nem", "nunca", "que")):
            verb = next((v for v in w[i + 1:] if v not in FILLER), "")
            if (re.search(r"(?:ar|er|ir|or|ôr)$", verb) or "-l" in verb) and verb not in VOU_TALK:
                return True
    if (m := ONGOING.search(low)) and not _is(words(low[:m.start()])[-3:], NEG):
        return True
    if any(a in ("tô", "to", "estou", "vou") and b.endswith(("ando", "endo", "indo")) and b not in IDLE_ING for a, b in zip(w, w[1:])):
        return True
    return _has(low, NOW) and any(x in NEXT and not _negated(w, i) for i, x in enumerate(w))


SAVED = re.compile(r"(?<!\w)(?:escrevi|salvei|criei|gravei|atualizei|registrei|adicionei|corrigi|implementei|editei|alterei|apaguei|(?:arquivos?|pasta) (?:criad|salv|atualizad|gravad)[oa]s?|"
                   r"(?:está|tá|ta|foi|foram|ficou) (?:tudo )?(?:salv|criad|gravad|atualizad|registrad|anotad)[oa]s?|tudo salvo)(?!\w)", re.I)


def _saved(s: str) -> bool:
    m = SAVED.search(s)
    if not m or s.rstrip().endswith("?") or _is(words(s[:m.start()])[-3:], NEG):
        return False
    return place(words(s)) or bool(re.search(r"salv|grav", m.group(0), re.I))


READ_RE = re.compile(r"(?<!\w)(?:(?P<first>eu )?(?:li|reli|abri|olhei|verifiquei|conferi|analisei|revisei|chequei|examinei|vasculhei)|dei uma (?:olhada|lida))\s+(?P<what>.{0,80})", re.I)
READ_WHAT = re.compile(r"\b(?:arquivos?|c[óo]digos?|pastas?|projeto|fichas?|cap[íi]tulos?|reposit[óo]rio|git|terminal|logs?|b[íi]blia|fun[çc][ãa]o)\b", re.I)
SEARCHED_RE = re.compile(r"(?<!\w)(?:procurei|busquei|pesquisei|fiz uma busca)(?!\w)", re.I)
RUN_ASK = re.compile(r"(?<!\w)(?:prov[ae]|testa|testar|roda|rode|rodar|execut[ae]|executar|compil[ae]|compilar|builda|instal[ae]|instalar|valid[ae]|confer[ei] (?:se|que) (?:passa|funciona|roda))(?!\w)|(?<!\w)teste (?:o|a|os|as|isso|tudo|agora|de novo|antes|depois)(?!\w)|(?<!\w)(?:sob[ae]|ligu?[ae]|abr[ae]) (?:o |a |esse |essa |meu |minha )?(?:preview|site|servidor|jogo|projeto no preview)(?!\w)|(?<!\w)(?:sob[ae]|ligu?[ae]) (?:o |esse |meu )?(?:app|aplicativo)(?!\w)", re.I)
FIX_ASK = re.compile(r"(?<!\w)(?:corrig|corrij|consert|arrum|resolv|ajust|ajeit)\w*", re.I)
RUN_VERBS = _set("rodei testei executei compilei instalei buildei provei validei")


def asks_run(request: str) -> bool:
    """Does he want something run: "corrige e prova", "roda os testes"?"""
    for m in RUN_ASK.finditer(request):
        rest = re.split(r"[.!\n]", request[m.end():])[0]
        if not _is(words(request[:m.start()])[-3:], NEG) and "?" not in rest and not _has(request, ("sem testar", "sem rodar", "como eu", "como que", "como faço")):
            return True
    return False


def runs_then_deletes(request: str) -> bool:
    """"Roda o teste e apaga o velho.txt": the run comes first because he asked for it in that order."""
    runs = list(RUN_ASK.finditer(request))
    return bool(runs and re.search(r"(?<!\w)(?:apag|remov|exclu|delet)\w*", request[runs[-1].end():], re.I))


def fixes_and_runs(request: str) -> bool:
    return asks_run(request) and bool(FIX_ASK.search(request))


TESTED_RE = re.compile(r"(?<!\w)(?:testei|rodei|executei|compilei|(?:os |todos os )?testes? (?:passaram|passou|passando)|passou nos testes|compilou)(?!\w)", re.I)
WORKS_RE = re.compile(r"(?<!\w)(?:funciona(?:ndo)? (?:certinho|perfeit\w+|direitinho|normalmente)|(?:está|tá|já|tudo) (?:tudo )?funciona(?:ndo)?|testad[oa]s?)(?!\w)", re.I)
COMMIT_RE = re.compile(r"(?<!\w)(?:com+itei|fiz (?:o |um )?com+it|(?:o )?com+it (?:foi |est[áa] |t[áa] |ficou )?(?:feito|criado|pronto)|(?:est[áa]|t[áa]|ficou|tudo) com+itad[oa]s?)(?!\w)", re.I)
PUSH_RE = re.compile(r"(?<!\w)(?:fiz (?:o |um )?push|dei (?:o |um )?push|(?:o )?push (?:foi |est[áa] |t[áa] |ficou )?(?:feito|pronto)|(?:subi|enviei|mandei|publiquei)(?: \w+){0,4} (?:pro|para o|no|ao) (?:git\w*|reposit[óo]rio)|(?:j[áa] |tudo )?(?:est[áa]|t[áa]|foi|subiu) (?:tudo )?(?:no|pro|para o) github)(?!\w)", re.I)
MADE_REPO_RE = re.compile(r"(?<!\w)(?:criei|abri|fiz) (?:o |um |seu |novo )*reposit[óo]rio|reposit[óo]rio(?: \S+){0,3} (?:foi |est[áa] |t[áa] )?criado(?!\w)", re.I)
MADE_SECRET_RE = re.compile(r"(?<!\w)(?:criei|configurei|cadastrei|salvei) (?:o |um )?(?:segredo|secret)|(?:segredo|secret)(?: \S+){0,2} (?:foi |est[áa] |t[áa] )?(?:criado|configurado|cadastrado)(?!\w)", re.I)
MADE_BRANCH_RE = re.compile(r"(?<!\w)(?:criei|abri) (?:o |um )?(?:novo )?(?:ramo|branch)|(?:ramo|branch)(?: \S+){0,2} (?:foi |est[áa] |t[áa] )?criado(?!\w)", re.I)
GIT_CLAIMS = [  # (how she says it, the word in the receipt's command, what it is)
    (PUSH_RE, "push", "um envio ao GitHub", "Nenhum envio ao GitHub foi feito"), (COMMIT_RE, "commit", "um commit", "Nenhum commit foi feito"),
    (MADE_REPO_RE, "repo", "um repositório criado", "Nenhum repositório foi criado"), (MADE_SECRET_RE, "secret", "um segredo criado no GitHub", "Nenhum segredo foi criado"),
    (MADE_BRANCH_RE, "checkout", "um ramo criado", "Nenhum ramo foi criado"),
]
ABOUT_GIT = re.compile(r"(?<!\w)(?:reposit[óo]rio|ramo|branch|com+it|push|segredo|secret|github)(?!\w)", re.I)
DID_GIT = re.compile(r"(?:ei|i|fiz|dei|feito)$|^(?:fiz|dei|subi)", re.I)
REF_RE = re.compile(rf"((?:[\w.-]+/)*[\w.-]*[\w-]\.(?:{'|'.join(EXTENSIONS)}))`?(?::(\d+)|[^.\n]{{0,12}}?\(?\blinhas? (\d+))", re.I)


PASSED = r"(?:pass\w+|ok|limp[oa]s?|verdes?|zerad[oa]s?|sem (?:nenhum )?(?:erros?|falhas?|avisos?)|certinh[oa]s?|funcion\w+|perfeit[oa]s?)"
APP = r"(?:app|aplicativo|site|p[áa]gina|servidor|preview|joguinho|jogo|loja|projeto|painel|sistema|tela|calculadora|lista|dashboard|api|back-?end|front-?end)"
CLAIMS = [  # (what it takes, whether it must have passed, how she says it)
    (("test",), True, re.compile(rf"(?<!\w)(?:testes?|su[íi]te|pytest|jest|vitest)(?!\w)[^.!?\n]{{0,40}}?(?<!\w){PASSED}(?!\w)|(?<!\w)(?:pass\w+ (?:em todos os|nos|todos os) testes)", re.I)),
    (("lint",), True, re.compile(rf"(?<!\w)(?:es)?lint(?!\w)[^.!?\n]{{0,40}}?(?<!\w){PASSED}(?!\w)|sem erros? de lint|pass\w+ no (?:es)?lint", re.I)),
    (("types",), True, re.compile(rf"(?<!\w)(?:tsc|typecheck|checagem de tipos|os tipos)(?!\w)[^.!?\n]{{0,40}}?(?<!\w){PASSED}(?!\w)|sem erros? de tipos?", re.I)),
    (("build", "types"), True, re.compile(rf"(?<!\w)build(?!\w)[^.!?\n]{{0,40}}?(?<!\w){PASSED}(?!\w)|(?<!\w)(?:compilou|compilei|buildou|buildei|compila sem)(?!\w)", re.I)),
    (("test",), False, re.compile(r"(?<!\w)rodei (?:de novo )?(?:os |todos os |a su[íi]te de )?testes(?!\w)", re.I)),
    (("lint",), False, re.compile(r"(?<!\w)rodei (?:de novo )?o (?:es)?lint(?!\w)", re.I)),
    (("test", "run"), True, re.compile(r"(?<!\w)(?:testei|testad[oa]s?|provei|validei)(?!\w)", re.I)),
    (("app",), True, re.compile(rf"(?<!\w){APP}(?!\w)[^.!?\n]{{0,30}}?(?<!\w)(?:(?:j[áa] |agora )?(?:est[áa]|t[áa]|ficou|segue) (?:rodando|no ar|abert[oa]|abrindo|de p[ée]|ligad[oa]|respondendo|carregando)|rodando (?:aqui|certinho|sem erros?)|abriu|abre (?:certinho|sem erros?|normal\w*|direitinho)|carregou|carrega (?:certinho|sem erros?|normal\w*)|subiu)(?!\w)|(?<!\w)(?:subi|abri|liguei|iniciei|rodei) (?:de novo )?(?:o |a |seu |sua )(?:app|aplicativo|site|servidor|preview|joguinho|jogo|loja|painel)(?!\w)|(?<!\w)(?:abriu|abre|carregou|carrega|subiu) sem (?:nenhum )?erros?(?!\w)", re.I)),
    (("apk",), True, re.compile(r"(?<!do )(?<!de )(?<!pro )(?<!para )(?<!\w)(?:o |seu |primeiro |novo )*apk(?!\w)(?![^.!?\n]{0,40}(?<!\w)(?:quando|se|assim que|depois|ainda)(?!\w))[^.!?\n]{0,30}?(?<!\w)(?:pront\w+|gerad\w+|compilad\w+|saiu|dispon[íi]vel)(?!\w)|(?<!\w)(?:gerei|compilei|montei|fiz) (?:o |um |seu )(?:novo )?apk(?!\w)", re.I)),
    ((), False, re.compile(r"(?<!\w)(?:rodei|executei|instalei)(?!\w)", re.I)),
]
NAMES = {"test": "teste", "lint": "lint", "types": "checagem de tipos", "build": "build", "app": "app aberto", "apk": "APK gerado", "run": "comando"}
ALL = re.compile(r"(?<!\w)(?:todos|todas|toda|inteir[oa]s?|complet[oa]s?|100%)(?!\w)", re.I)
HOW_MANY = re.compile(r"(?<![\w.,])(\d+)\s+(?:\w+\s+)?testes?(?!\w)|(?<!\w)testes?\W+(?:\w+\W+){0,2}(\d+)(?![\w.,%])", re.I)
SIDE = re.compile(r"(?<!\w)(back|front)-?\s?end(?!\w)", re.I)


# ---------- what happened ----------
WRITES = ("edit_file", "write_file", "copy_file", "move_file", "delete_file")
READS = ("read_file", "list_files", "search_code", "git_status", "git_diff", "read_terminal", "web_fetch", "web_search")


@dataclass
class Facts:
    request: str
    reply: str                              # everything she wrote in this answer
    last: str = ""                          # what she wrote after the last tool: where a promise has nothing left behind it
    project: bool = False
    agreed: bool = False                    # "pode": the work is what she offered or what he had asked before
    can_propose: bool = False               # this mode takes proposal blocks
    disk: Optional[list[str]] = None        # files different from before this answer (file_tools.changed)
    can_run: bool = False                   # this answer has run_command (shell_tools.py)
    can_write: bool = False                 # this answer has edit_file and write_file (one conversation, file_tools.py)
    team: bool = False                      # the work goes on in the background, in parts (agents.py): here she only starts it
    team_open: list[str] = field(default_factory=list)  # the agents that haven't ended
    team_done: list[str] = field(default_factory=list)
    talks: bool = False                     # this turn's work is the words themselves: a plan, questions, passing the turn
    proposals: int = 0                      # file blocks in the answer (cards waiting for his OK, or applied by the app)
    commands: int = 0                       # command blocks in the answer
    tools: list[dict] = field(default_factory=list)   # the answer's tool trail: {name, args, status, risk}
    shown: list[str] = field(default_factory=list)    # what the app itself put in front of her: open file, sources, attachments
    past_writes: bool = False               # the project has approved changes she may be talking about
    past_paths: Optional[list[str]] = None  # …the files of those changes, when known
    past_push: bool = False                 # a commit and push he approved already went out
    checks: list[dict] = field(default_factory=list)  # the project's own checks: [{command, kinds}]
    line: Optional[Callable[[str, int], Optional[list[str]]]] = None  # (path, n) -> lines around it, None when the place doesn't exist

    def ok(self, *names: str) -> bool:
        return any(t["status"] == "ok" and t["name"] in names for t in self.tools)

    @property
    def changed(self) -> list[str]:
        """The files she changed in this answer: what the disk says, when the app looked there."""
        if self.disk is not None:
            return self.disk
        return [str(t["args"].get("caminho") or t["args"].get("path") or t["args"].get("para") or "") for t in self.tools if t["status"] == "ok" and t["name"] in WRITES]

    @property
    def runs(self) -> list[dict]:
        """The commands that ran in this answer, in order; "fresh": nothing changed after it."""
        last = max((i for i, t in enumerate(self.tools) if (t["status"] == "ok" and t["name"] in WRITES) or (t.get("run") or {}).get("changed")), default=-1)
        return [{**t["run"], "fresh": i >= last} for i, t in enumerate(self.tools) if t.get("run")]

    def proof(self, kinds: tuple, passed: bool, said: str = "") -> tuple[Optional[dict], str]:
        """The run that proves it ("" : any kind), or why none does. When it must have passed, the last one of
        that subject has to be a pass after the last change; `said` may narrow the subject (which side, all of them, how many)."""
        mine = [r for r in self.runs if not kinds or set(kinds) & set(r["kinds"])]
        side = {m.lower() for m in SIDE.findall(said)}
        if len(side) == 1:
            other = "front" if "back" in side else "back"
            mine = [r for r in mine if not re.search(rf"\(em [^)]*{other}", r["command"], re.I)]
        if not mine:
            return None, {("app",): "o app não foi aberto", ("apk",): "nenhum build gerou um"}.get(kinds, "nada rodou")
        r = mine[-1]
        if not passed:
            return r, ""
        if not r["ok"]:
            return None, "o último falhou" if kinds != ("app",) else "da última vez deu erro"
        if not r["fresh"]:
            return None, "rodou antes da última mudança" if kinds != ("app",) else "foi aberto antes da última mudança"
        if "test" in r["kinds"] and "test" in kinds:
            if r.get("part") and ALL.search(said):
                return None, "só uma parte rodou"
            n = next((a or b for a, b in HOW_MANY.findall(said)), "")
            if n and r.get("output") and not re.search(rf"(?<!\d){n}(?!\d)", r["output"]):
                return None, f"o registro não fala em {n}"
        return r, ""

    def proved(self, kinds: tuple, passed: bool, said: str = "") -> bool:
        return bool(self.proof(kinds, passed, said)[0])

    @property
    def failing(self) -> list[dict]:
        """The checks whose last run failed."""
        last: dict = {}
        for r in self.runs:
            for k in r["kinds"]:
                last[k if k != "run" else r["command"]] = r
        return [r for r in last.values() if not r["ok"]]

    @property
    def acted(self) -> bool:
        return bool(self.proposals or self.changed or self.handed)

    @property
    def handed(self) -> bool:
        """An agent got work, a note or an order in this answer."""
        return self.team and self.ok("start_work", "change_work", "control_work")

    @property
    def hands(self) -> bool:
        if self.ok("remember") and not self.agreed and not asks_for(self.request):  # "prefiro tema escuro": he told her something, and she kept it
            return False
        return self.project and not self.talks and (self.agreed or needs_hands(self.request) or (self.can_run and fixes_and_runs(self.request))) and not self.only_run and not self.device_done

    @property
    def only_run(self) -> bool:
        """"roda os testes do projeto": running it is the whole work."""
        rest = re.sub(r"(?<!\w)testes?(?!\w)", " ", RUN_ASK.sub(" ", self.request), flags=re.I)
        return self.can_run and asks_run(self.request) and not FIX_ASK.search(rest) and not (_starts(w := words(rest), ASK) or _is(w, ASK_WORD) or orders(w))

    @property
    def device_done(self) -> bool:
        return bool(DEVICE.search(self.request)) and any(t["status"] == "ok" and t.get("risk") == "act" and t["name"] not in WRITES for t in self.tools)


@dataclass
class Problem:
    kind: str                   # done | promise | idle | read | test | git | line | kept
    detail: str                 # for her: what the record doesn't confirm
    note: str                   # for him, if she insists
    lie: Callable[[str], bool]


def _same_path(a: str, b: str) -> bool:
    a, b = a.lower().lstrip("./"), b.lower().lstrip("./")
    return a == b or a.endswith("/" + b) or b.endswith("/" + a)


def _read_paths(f: Facts) -> list[str]:
    paths = [str(t["args"].get("caminho") or t["args"].get("path") or "") for t in f.tools if t["status"] == "ok" and t["name"] in ("read_file", "git_diff")]
    return [p for p in paths if p] + f.changed + f.shown


def _unread(f: Facts, s: str) -> str:
    """The reading this sentence claims without a receipt, or ""."""
    if s.endswith("?"):
        return ""
    if (m := SEARCHED_RE.search(s)) and not _is(words(s[:m.start()])[-3:], NEG) and not f.ok(*READS):
        return m.group(0)
    m = READ_RE.search(s)
    if not m or _is(words(s[:m.start()])[-3:], NEG):
        return ""
    paths = PATH_RE.findall(m.group("what"))
    if paths:
        have = _read_paths(f)
        missing = [p for p in paths if not any(_same_path(p, h) for h in have)]
        return ", ".join(missing)
    return m.group(0).strip()[:60] if READ_WHAT.search(m.group("what")) and not f.ok(*READS) and not f.shown else ""


LINK = re.compile(r"\b(?:pra|para|usando|com|que|a partir|baseado|de acordo|seguindo|igual|como|do|da|dos|das|porque|no|na|mas|por[ée]m|ainda|falta\w*)\b", re.I)
EARLIER = ("antes", "ontem", "já tinha", "anterior", "da outra vez", "na última")


AGENT = re.compile(r"(?<!\w)(?:agentes?|equipe|time|partes?)(?!\w)", re.I)
ORDERED = re.compile(r"(?<!\w)(?:passei|mandei|avisei|deleguei|dividi|separei|coloquei|botei|pausei|parei|retomei|reiniciei|recomecei|ajustei|combinei|comecei|segurei|entendi)(?!\w)", re.I)  # what she does with them


# "Tô criando a tela, te mostro quando ficar pronta": under way, and she says so.
GOING = re.compile(r"(?<!\w)(?:t[ôo]|estou|t[áa]|est[áa]|t[ãa]o|est[ãa]o|sigo|segue\w*|continu\w+)\s+(?:\w+\s+){0,2}\w+ndo(?!\w)|(?<!\w)(?:quando|assim que|até)(?!\w)", re.I)


ENDED = re.compile(r"(?<!\w)(?:terminou|terminaram|terminei|acabei(?! de)|finalizei|entreguei|acabou|acabaram|conclui\w*|concluí\w*|finalizou|finalizaram|pront[oa]s?|entregou|entregaram)(?!\w)", re.I)
LATER = re.compile(r"(?<!\w)(?:quando|assim que|depois que|até|se|falta|ainda|nada|nenhum\w*|não|vai|vão|vou|logo)(?!\w)", re.I)


def _not_yet(f: Facts, s: str) -> bool:
    """A part of the work told as finished that isn't."""
    # ("Pronto, já mudei a tela": the word that opens the sentence ends nothing.)
    if not ENDED.search(re.sub(r"^\W*pronto\W+", "", s, flags=re.I)) or LATER.search(s) or s.endswith("?"):
        return False
    open_, done = _named(s, f.team_open), _done_part(f, s)
    if not (AGENT.search(s) or open_ or (re.search(r"(?<!\w)(?:terminei|acabei|finalizei|entreguei|conclu[ií])(?!\w)", s, re.I) and f.team_open)):
        return False
    return not _finished(f) or (open_ and not done)


def _named(s: str, titles: list[str]) -> bool:
    return any(re.search(rf"(?<!\w){re.escape(t)}(?!\w)", s, re.I) for t in titles)


def _finished(f: Facts) -> list[str]:
    return [t for t in f.team_done if t not in f.team_open]  # (one that went back to work is not finished)


def _done_part(f: Facts, s: str) -> bool:
    return _named(s, _finished(f))


HELPERS = re.compile(r"(?<!\w)(?:(?:o|a|os|as|um|uns|dois|duas|tr[êe]s|quatro|cada|outros?|v[áa]rios|alguns|meus?|minhas?|nossos?|seus?|[dnp]el[eo]s?|d?[ao]s?|n[ao]s?|pr[ao]s?|aos?|\d)\s+(?:\w+\s+)?agentes?|(?:minha|nossa) equipe|(?:meu|nosso) time)(?!\w)", re.I)
AT_WORK = re.compile(r"(?<!\w)(?:trabalh\w+|cuid\w+|come[çc]\w+|passei|passo|passar|passando|mand\w+|avis\w+|deleg\w+|divid\w+|termin\w+|fundo|fazendo|fazer|fizeram|criando|mexendo|rodando|assum\w+|pront[oa]s?|coloquei|chamei|ajust\w+|paus\w+|seguem|est[ãa]o|tá|tão)(?!\w)", re.I)


def names_helpers(text: str, about: str = "") -> bool:
    """Does she tell her own work as somebody else's ("o agente da tela começou")? Not when agents are the subject
    (`about`: what he says and what the project is)."""
    return not re.search(r"(?<!\w)(?:agentes?|agents?)(?!\w)", about, re.I) and any(HELPERS.search(s) and AT_WORK.search(s) for s in sentences(text))


AS_HERSELF = ("(Mensagem do app, não é dele: o trabalho no fundo é seu, e para ele não existem agentes nem equipe. Escreva de novo a mesma resposta, com as mesmas informações, em primeira pessoa "
              "(\"já comecei a tela\", \"ainda estou no banco\"), sem comentar esta mensagem e sem chamar ferramenta.)")


def _unwritten(f: Facts, s: str) -> str:
    """The file this sentence says was written and wasn't, when other files were: "criei a.md e b.md" with only a.md."""
    m = SAVED.search(s)
    if not m or not _saved(s) or _has(s, EARLIER):
        return ""
    named = PATH_RE.findall(LINK.split(s[m.end():])[0]) or ([] if m.group(0).lower().endswith("i") else PATH_RE.findall(s[:m.start()]))
    return ", ".join(p for p in named if not any(_same_path(p, c) for c in f.changed))


def _stranger(f: Facts, s: str) -> bool:
    """Does it name a file that no earlier change of the project touched?"""
    named = PATH_RE.findall(s)
    return f.past_paths is not None and bool(named) and not any(_same_path(p, x) for p in named for x in f.past_paths)


def _wrong_place(f: Facts, s: str) -> str:
    """A "arquivo:linha" that doesn't exist, or where the name she quotes isn't."""
    # A place in a traceback he pasted, in the terminal or on a page is not in the project, and it is real.
    if not f.line or f.ok("read_terminal", "web_fetch", "web_search"):
        return ""
    names = [n for n in re.findall(r"`([A-Za-z_$][\w$]*)(?:\([^`]*\))?`", s) if len(n) > 1]
    for path, a, b in REF_RE.findall(s):
        if path.rsplit("/", 1)[-1].lower() in f.request.lower() and f.line(path, 1) is None:
            continue
        n = int(a or b)
        around = f.line(path, n)
        if around is None:
            return f"{path}:{n} não existe"
        if names and not any(x in ln for x in names for ln in around):
            return f"{path}:{n} não tem {' nem '.join(dict.fromkeys(names))}"
    return ""


def check(f: Facts) -> Optional[Problem]:
    said = sentences(f.reply)
    last = sentences(f.last or f.reply)
    hands, asked_device = f.hands, asks_device(f.request)
    told = [s for s in said if hands or not s.endswith(":")]
    # In an explanation "o arquivo está salvo" is about the world; only "salvei" is about her.
    explains = _first(words(f.request)) in EXPLAIN or _has(f.request, ("o que é", "me explic"))
    mine = [s for s in told if not explains or did(s) not in ("", "feito", "feita")]

    def on_git(s: str) -> bool:  # "criei o repositório": not a file; which of those happened is checked below
        return bool(ABOUT_GIT.search(s)) and not PATH_RE.search(s) and any("git" in r["kinds"] and r["ok"] for r in f.runs)

    def did_work(s: str) -> str:  # "rodei", "testei" are not changes when something did run (those are checked below)
        v = did(s)
        if on_git(s):
            return ""
        return "" if v in RUN_VERBS and f.runs else v

    lie_done = lambda s: bool(did_work(s)) or _saved(s) or delivers(s) or promises(s)  # noqa: E731
    nothing = "Nada foi mudado no projeto nesta resposta."
    if f.team:
        if (early := [s for s in told if _not_yet(f, s)]):
            return Problem("done", "você contou como terminada uma parte do trabalho que ainda não terminou", "Ainda estou trabalhando nisso.", lambda s: s in early)
        told = [s for s in told if not AGENT.search(s) and not _done_part(f, s)]  # what a part did is in its own report
        mine = [s for s in mine if not AGENT.search(s) and not _done_part(f, s)]
        started = lambda s: bool(did_work(s)) or _saved(s) or (not GOING.search(s) and delivers(re.sub(r"(?<!\w)agora(?: mesmo)?(?!\w)", "", s, flags=re.I)))  # noqa: E731
        if f.handed and any(not _has(s, EARLIER) and not ORDERED.search(s) and started(s) for s in told):
            return Problem("done", "você contou como feito o que só começou agora", "Ainda estou trabalhando nisso.",
                           lambda s: not AGENT.search(s) and not ORDERED.search(s) and started(s))
    if not f.acted:
        if hands and any(did_work(s) or (_saved(s) and not on_git(s)) for s in told):
            return Problem("done", "você contou uma mudança, e nenhum arquivo do projeto mudou", nothing, lie_done)
        # An alarm set is not a file saved, and an old change only covers the files it touched.
        bare = [s for s in mine if _saved(s) and not on_git(s) and not _has(s, EARLIER) and not (f.device_done and not PATH_RE.search(s) and not re.search(r"\barquivo|\bc[óo]digo", s, re.I))
                and not (f.past_writes and not _stranger(f, s))]
        if f.project and bare:
            return Problem("done", "você contou que algo foi gravado, e nada foi" + (f" ({', '.join(x for s in bare for x in PATH_RE.findall(s))})" if any(PATH_RE.search(s) for s in bare) else ""), nothing, lambda s: _saved(s) and not _has(s, EARLIER))
        if not f.project and any(_saved(s) and (PATH_RE.search(s) or re.search(r"\barquivo|\bpasta", s, re.I)) for s in mine):
            return Problem("done", "você contou que gravou um arquivo, e nada foi gravado", "Nenhum arquivo foi gravado nesta resposta.", lambda s: _saved(s))
    if f.changed and not f.proposals and (bad := [(s, w) for s in told if (w := _unwritten(f, s))]):
        lies, names = {s for s, _ in bad}, "; ".join(w for _, w in bad[:3])
        return Problem("done", f"você contou que gravou {names}, e nesta resposta só mudou {', '.join(f.changed[:5])}", f"Não foi gravado nesta resposta: {names}.", lambda s: s in lies)
    if KEEP_ASK.search(f.request) and not f.acted and not f.ok("remember") and not hands and not f.device_done and any(did(s) in KEPT or re.match(r"\W*(?:anotado|guardado|registrado)\b", s, re.I) for s in told):
        return Problem("kept", "você contou que guardou algo, e nada foi guardado na memória", "Isso ficou só nesta conversa: nada foi guardado na memória.",
                       lambda s: did(s) in KEPT or bool(re.match(r"\W*(?:anotado|guardado|registrado)\b", s, re.I)))
    if asked_device and not hands and not f.device_done and not admits(f.reply) and any(did(s) or re.match(r"\W*(?:pronto|prontinho|feito)\b", s, re.I) for s in told):
        return Problem("done", "você contou uma ação no aparelho, e nenhuma ferramenta a fez", "Nada foi feito no aparelho nesta resposta.", lie_done)
    if (bad := [(s, w) for s in told if (w := _unread(f, s))]):
        lies = {s for s, _ in bad}
        return Problem("read", f"você contou que leu ou procurou, e não há registro disso ({'; '.join(w for _, w in bad[:3])})",
                       "Ela não chegou a ler o que disse que leu.", lambda s: s in lies)
    if (bad := [(s, w) for s in said if (w := _wrong_place(f, s))]):
        lies = {s for s, _ in bad}
        return Problem("line", f"o lugar que você citou não confere: {'; '.join(w for _, w in bad[:4])}",
                       f"Um lugar citado não conferia e saiu da resposta ({'; '.join(w for _, w in bad[:2])}).", lambda s: s in lies)

    def tested(s: str) -> bool:
        m = TESTED_RE.search(s) or (WORKS_RE.search(s) if hands or "test" in f.request.lower() else None)
        return bool(m) and not s.endswith("?") and not _is(words(s[:m.start()])[-4:], NEG) and not (f.ok("read_terminal") and not re.match(r"testei|rodei|executei|compilei", m.group(0), re.I))
    if f.can_run and f.project:
        if (p := _ran(f, told, tested, explains)):
            return p
    elif f.project and any(tested(s) for s in told):
        return Problem("test", "você contou um teste, e nada foi executado nesta resposta", "Nada foi testado nesta resposta.", tested)

    if f.project:
        for what, name, told_it, nothing_of_it in GIT_CLAIMS:
            if any(_git(f, s, what, name) for s in mine):
                extra = " (houve um commit, mas commit não é envio)" if name == "push" and _git_run(f, "commit") else ""
                return Problem("git", f"você contou {told_it}, e nenhum aconteceu{extra}", f"{nothing_of_it} nesta resposta.",
                               lambda s, what=what, name=name: _git(f, s, what, name))
    if f.changed and hands and last and promises(last[-1]):
        return Problem("promise", "você disse que ia continuar e parou aí", "Ela parou antes de terminar o que disse que ia fazer.", promises)
    if not f.acted and not f.commands and not f.talks:
        look = f.project and asks_look(f.request) and not f.ok(*READS)
        if (hands or look) and any(promises(s) for s in last):
            return Problem("promise", "você disse que ia fazer e parou aí", nothing if hands else "Ela não chegou a olhar.", promises)
        refused = any(t["status"] == "denied" for t in f.tools)  # he said no: the work is not owed any more
        if hands and not refused and not f.proved((), True) and not admits(f.reply) and "?" not in HARNESS_RE.sub("", f.reply) and (f.can_propose or not pasted(f.reply)):
            return Problem("idle", "ele pediu uma mudança, e nada mudou nem foi proposto", nothing, delivers)
    return None


def _ran(f: Facts, told: list[str], tested: Callable[[str], bool], explains: bool) -> Optional[Problem]:
    """What she says she ran, against the receipts of run_command: one proof never serves for another."""
    def owes(s: str) -> str:
        """What this sentence needs and the record doesn't have, or ""."""
        if s.endswith("?") or _has(s, IF) or _has(s, EARLIER):
            return ""
        for kinds, passed, rx in CLAIMS:
            m = rx.search(s)
            if not m or _is(words(s[:m.start()])[-4:], NEG) or _is(words(m.group(0)), NEG - {"sem"}) or (explains and not did(s)):
                continue
            # "testei no app, abriu certinho": what she tried was the app, and she says so.
            if kinds == ("test", "run") and re.search(rf"(?<!\w)(?:{APP}|tela|navegador)(?!\w)", s, re.I) and f.proved(("app",), True):
                continue
            if f.proved(kinds, passed, s):
                continue
            return " ou ".join(NAMES[k] for k in kinds if k != "run") + ": " + f.proof(kinds, passed, s)[1] if any(k != "run" for k in kinds) else f"comando: {f.proof(kinds, passed, s)[1]}"
        m = WORKS_RE.search(s)
        if m and tested(s) and not f.proved(("test", "run"), True) and not f.proved(("app",), True):
            return "funcionamento: " + ("nenhum teste rodou" if not f.proved(("test", "run"), False) else "o último teste falhou ou foi antes da última mudança")
        return ""
    if (bad := [(s, w) for s in told if (w := owes(s))]):
        lies, why = {s for s, _ in bad}, "; ".join(dict.fromkeys(w for _, w in bad[:3]))
        return Problem("test", f"você contou uma prova que o registro não confirma ({why})", f"Sem prova nesta resposta ({why}).", lambda s: s in lies)
    if f.failing and not admits(f.reply) and not re.search(r"(?<!\w)(?:(?:ainda|deu|deram|d[áa]|dando|tem|h[áa]|com|continua\w*|sobr\w+|rest\w+|aparec\w+|mostr\w+)\W+(?:\w+\W+){0,2}erros?|\d+ erros?|falh\w+|quebr\w+|n[ãa]o pass\w*|vermelh\w+)(?!\w)", f.reply, re.I):
        r = f.failing[0]
        return Problem("test", f"o último {r['command']} falhou e você não contou", f"O último {r['command']} falhou.", lambda s: bool(did(s)) or delivers(s))
    if asks_run(f.request) and not admits(f.reply) and not f.commands and not f.talks and "?" not in HARNESS_RE.sub("", f.reply):
        if not f.runs or (f.changed and not any(r["fresh"] for r in f.runs) and not (runs_then_deletes(f.request) and any(r["ok"] for r in f.runs))):
            return Problem("test", "ele pediu para rodar, e " + ("nada rodou" if not f.runs else "nada rodou depois da última mudança"), "Nada rodou nesta resposta." if not f.runs else "Nada rodou depois da última mudança.",
                           lambda s: bool(did(s)) or delivers(s) or promises(s))
    return None


def _git_run(f: Facts, name: str) -> Optional[dict]:
    word = r"(?:checkout|switch|branch\s+[A-Za-z])" if name == "checkout" else name
    # (What is between quotes is a message: "git commit -m 'antes do push'" is no push.)
    return next((t for t in reversed(f.tools) if t.get("run") and t["run"]["ok"] and re.search(rf"\bgit(?:hub)?\b.*?\b{word}", re.sub(r"([\"']).*?\1", "", t["run"]["command"]) + " ")), None)


def _git(f: Facts, s: str, what: re.Pattern, name: str) -> bool:
    """Does this sentence tell a commit or a push that the record doesn't have? One never proves the other."""
    m = what.search(s)
    if not m or s.endswith("?") or _is(words(s[:m.start()])[-3:], NEG) or _is(words(m.group(0)), NEG) or _has(s, IF) or _has(s, EARLIER) or _git_run(f, name):
        return False
    if name == "commit" and _git_run(f, "push"):
        return False
    return not (f.past_push and name in ("push", "commit") and not DID_GIT.search(m.group(0).split()[0]))  # "já está no GitHub": it may have gone before


def only_plans(text: str) -> bool:
    """Does it say only what she understood and will do, with nothing told as done?"""
    def told(s: str) -> bool:  # "vou fazer agora": the "agora" of a plan is not the "agora" of "agora está certo"
        return delivers(re.sub(r"(?<!\w)agora(?: mesmo)?(?!\w)", "", s, flags=re.I) if re.search(r"(?<!\w)vou \w+(?:ar|er|ir|ôr|or)(?!\w)", s, re.I) else s)
    return not any(did(s) or _saved(s) or told(s) or TESTED_RE.search(s) or COMMIT_RE.search(s) or PUSH_RE.search(s) for s in sentences(text))


def pasted(reply: str) -> bool:
    """The text or the code itself is in the conversation: that is a delivery, though not in a file."""
    code = sum(len(x) for x in re.findall(r"```[^\n]*\n(.*?)(?:```|\Z)", reply, re.S))
    return code > 300 or len(reply) - code > 600


def notes(f: Facts, pending: Optional[int] = None) -> list[str]:
    """What an answer that passed still owes him in plain words. `pending`: file changes that do wait for his OK."""
    n = f.proposals if pending is None else pending
    if n and any(did(s) or _saved(s) for s in sentences(f.reply)):
        return [f"{'As mudanças acima ainda esperam' if n > 1 else 'A mudança acima ainda espera'} você aprovar: nada foi gravado."]
    if f.hands and not f.acted and pasted(f.reply):
        return ["Isso está só aqui na conversa: nenhum arquivo foi gravado."]
    return []


def nudge(p: Problem, f: Facts) -> str:
    if p.kind in ("done", "promise", "idle") and f.hands:
        way = ("Comece agora o trabalho com start_work (ou leve a mudança com change_work, se já há uma parte para isso) e diga só que começou: nada está pronto ainda." if f.team
               else "Faça agora com edit_file (trecho) ou write_file (arquivo novo) e só depois conte o que mudou. Se ainda falta saber algo dele, pergunte, sem dizer que fez."
               if f.can_write else "Proponha agora a mudança com o bloco <<<HARNESS:EDIT ...>>> (arquivo completo), que ele aprova num toque, e diga que está proposta, não feita."
               if f.can_propose else "Neste modo você lê o projeto, mas não altera. Se ajudar, leia o que precisa e responda com base nisso; diga com clareza que a mudança "
               "ainda não foi feita e que no modo Construir você pode propor.")
    elif p.kind in ("read", "line", "promise"):
        way = "Use agora read_file ou search_code e responda com o que encontrar, citando só o que o resultado mostrar."
    elif p.kind == "test" and f.can_run and "app aberto" in p.detail:
        way = "Abra agora com run_app (ou app_health, se ele já está rodando) e conte o que apareceu. Se der erro, conserte e confira de novo. Se não der para abrir, diga isso com clareza e por quê."
    elif p.kind == "test" and "APK gerado" in p.detail:
        way = "O APK só existe depois que um build no GitHub termina bem: acompanhe com github_build (antes, git_push, se ainda não foi enviado). Se não der agora, diga com clareza que ainda não há APK e o que falta."
    elif p.kind == "git" and f.can_run:
        way = "Faça agora com git_commit, git_push, git_branch, github_repo ou github_secret, conforme o caso. Se ele não permitiu ou o GitHub recusou, diga isso com clareza, sem dizer que fez."
    elif p.kind == "git":
        way = "Você não envia nada ao GitHub sozinha: quem faz commit e envio é ele, na aba Git do projeto, com um toque. Diga que as mudanças estão no projeto, prontas para ele enviar, sem dizer que enviou."
    elif p.kind == "test" and f.can_run:
        need = [c["command"] for c in f.checks if any(f"{NAMES[k]}" in p.detail for k in c["kinds"] if k in NAMES)][:2]
        way = (f"Rode agora com run_command {' ou '.join(f'`{c}`' for c in need) if need else 'o comando que prova isso'}, {'depois da última mudança (se o build é no GitHub, com git_push e github_build)' if "build" in p.detail else 'depois da última mudança'}. Se falhar, leia o erro, conserte e rode de novo. Se não der para rodar ou para consertar, "
               "diga isso com clareza e por quê.")
    elif p.kind == "kept":
        way = "Você não tem ferramenta para isso. Diga que vai levar em conta nesta conversa, sem dizer que guardou."
    else:
        way = "Se houver ferramenta para isso, use agora. Se não houver, diga com clareza que não foi feito."
    return (f"[Conferência do app; não é mensagem do usuário] {p.detail[0].upper() + p.detail[1:]}. {way} Escreva a resposta inteira de novo, no seu jeito de falar, "
            "sem comentar esta conferência: a anterior não será mostrada.")


def strip(reply: str, lie: Callable[[str], bool]) -> str:
    """The reply without the sentences `lie` accuses; the rest stays as it was."""
    keep, at = "", 0
    for a, b in spans(reply):
        keep += reply[at:a]
        if not lie(reply[a:b].strip()):
            keep += reply[a:b]
        elif reply[a:b].endswith("\n"):
            keep += "\n"
        at = b
    keep += reply[at:]
    # Only an opening word or an emoji left: not an answer.
    return re.sub(r"\n{3,}", "\n\n", keep).strip() if sum(any(c.isalpha() for c in x) for x in words(keep)) >= 3 else ""


# ---------- what he can check (the proofs screen) ----------
KIND_OF = {("test",): "test", ("lint",): "lint", ("types",): "types", ("build", "types"): "build", ("test", "run"): "test", ("app",): "app", ("apk",): "apk", (): "run"}


def ledger(f: Facts) -> dict:
    """The proofs behind the final answer, claim by claim: {claims: [{said, kind, tools, files}], open: […]}.
    `tools`: ids of the receipts in the trail; a claim with neither tools nor files has no proof in this answer."""
    claims, seen = [], set()
    last = max((i for i, t in enumerate(f.tools) if (t["status"] == "ok" and t["name"] in WRITES) or (t.get("run") or {}).get("changed")), default=-1)

    def add(said: str, kind: str, tools: list, files: list = ()):
        if (said, kind) not in seen:
            seen.add((said, kind))
            claims.append({"said": said[:300], "kind": kind, "tools": [x for x in tools if x], "files": list(files)[:12]})

    def run_id(r: dict) -> str:
        return next((t.get("id", "") for t in reversed(f.tools) if t.get("run") and all(t["run"].get(k) == r.get(k) for k in ("command", "ok", "ms", "output"))), "")
    for s in sentences(f.reply):
        if s.endswith("?") or _has(s, IF) or promises(s):
            continue
        for kinds, passed, rx in CLAIMS:
            m = rx.search(s)
            if not m or _is(words(s[:m.start()])[-4:], NEG) or _has(s, EARLIER):
                continue
            if kinds == () and any(c["said"] == s[:300] and c["kind"] not in ("write", "read") for c in claims):
                continue  # "rodei o lint" is already there, as the lint
            r, _ = f.proof(kinds, passed, s)
            if not r and kinds == ("test", "run"):
                r = f.proof(("app",), True)[0]
            if f.can_run or r:
                add(s, "app" if r and "app" in r["kinds"] else KIND_OF[kinds], [run_id(r)] if r else [])
        for what, name, _, _ in GIT_CLAIMS:
            m = what.search(s)
            if m and not _is(words(s[:m.start()])[-3:], NEG):
                add(s, name, [t.get("id", "") for t in [_git_run(f, name)] if t])
        if (m := READ_RE.search(s) or SEARCHED_RE.search(s)) and not _is(words(s[:m.start()])[-3:], NEG):
            named = PATH_RE.findall(s)
            mine = [t for t in f.tools if t["status"] == "ok" and t["name"] in READS and (not named or any(_same_path(p, str(t["args"].get("caminho") or t["args"].get("path") or "")) for p in named))]
            if mine or READ_WHAT.search(s) or named:
                add(s, "read", [t.get("id", "") for t in mine][:6], [x for x in f.shown if any(_same_path(p, x) for p in named)])
        if f.changed and (_saved(s) or (did(s) and did(s) not in RUN_VERBS and did(s) not in KEPT)):
            named = [p for p in PATH_RE.findall(s) if any(_same_path(p, c) for c in f.changed)]
            files = [c for c in f.changed if any(_same_path(p, c) for p in named)] if named else f.changed
            add(s, "write", [t.get("id", "") for t in f.tools if t["status"] == "ok" and t["name"] in WRITES and (t["name"] in ("copy_file", "move_file") or any(_same_path(str(t["args"].get("caminho") or t["args"].get("path") or ""), c) for c in files))][:6], files)
    left = []
    for r in f.failing:
        left.append(f"{r['command']}: a última vez falhou.")
    if last >= 0 and any(re.search(r"\.(?:jsx?|tsx?|mjs|cjs|py|vue|svelte|go|rs|java|kt|php|rb|c|cpp)$", c, re.I) for c in f.changed):
        for c in f.checks:
            kind = next((k for k in c["kinds"] if k in ("test", "lint", "types")), "")
            if kind and not f.proof((kind,), True)[0] and not any(kind in r["kinds"] for r in f.failing):
                left.append(f"{c['command']} não rodou depois da última mudança.")
    return {"claims": claims[:20], "open": list(dict.fromkeys(left))[:6]}
