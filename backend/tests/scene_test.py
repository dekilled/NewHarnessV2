"""The scene told in a hurry goes back to be developed; what the bible and the status miss too."""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))
import scene
from desk_test import tale  # noqa: F401  (fixtures)
from reading_test import API, ROOT, Model, client, talk  # noqa: F401

HIS = open(os.path.join(os.path.dirname(__file__), "cena-resumida.md"), encoding="utf-8").read()  # the real file he complained about
ASK = ("Aiko estava em um parte alta observando a feira com entusiasmo, sua prima Kharah gritou seu nome e pediu pra descer que sua mãe já está se afastando dali, "
       "Aiko desceu e como sempre, faz do criancisses com sua prima. As duas andaram lado a lado na feira atrás de Lyra, mãe de Kharah e tia de Aiko, as meninas ficavam "
       "observando os produtos, cumprimentando os vendedores e esbarrando em algumas pessoas, até chegarem próximo da banca do senhor Svensk.")
LONG = "# Capítulo 1\n\n" + "\n\n".join(["A feira se abria embaixo dela em lonas azuis, e o cheiro de massa frita subia pela rua de pedra até o muro onde Aiko equilibrava os pés no vazio."] * 30) + "\n"


def owes(now, said=ASK, before="", path="historia/capitulos/01-capitulo.md", sized=False):
    return scene.owes([(path, before, now)], said, sized)


def test_his_scene_is_told_in_a_hurry():
    assert "contada por alto" in owes(HIS)[0]


@pytest.mark.parametrize("case", [
    dict(now=LONG), dict(now=HIS, said="escreve uma cena curta da feira, com Aiko, Kharah e Lyra andando e esbarrando em gente"), dict(now=HIS, sized=True),
    dict(now=HIS.replace("rindo", "sorrindo"), before=HIS, said="troca rindo por sorrindo no capítulo 1"), dict(now="# Aiko\n\n" + "Ela é curiosa e anda com a prima. " * 20, path="historia/personagens/aiko.md")])
def test_what_is_fine_stays(case):
    assert owes(**case) == []


def test_line_after_line():
    run = "“Vai?”\n\n“Vou.”\n\n“Agora?”\n\n“Agora”, disse ela."
    assert len(scene.rushed(run)) == 1 and len(scene.rushed(run.replace("“", "— ").replace("”", ""))) == 1
    assert scene.rushed("— Vai?\n\n— Vou.\n\n— Agora?") == [] and scene.rushed("- item\n- item\n- item\n- item") == []
    assert scene.rushed(f"— Vai?\n\n— Vou.\n\n{NARR} {NARR}\n\n— Agora?\n\n— Já.") == []


def write(path, text, *first):
    return "write_file", {"caminho": path, "conteudo": text}, *first


CAP = "historia/capitulos/01-capitulo.md"


def test_she_says_what_she_understood_before_working(client, tale):
    first = "Gostei das duas aprontando na feira. Vou escrever a cena no capítulo 1."
    m, screens, evs = talk(client, tale, "escreve a cena da feira no capítulo 1", [write(CAP, LONG, first), "A cena está no capítulo 1."], fluid=True)
    kinds = [e["type"] for e in evs]
    assert kinds.index("delta") < kinds.index("calling") < kinds.index("tool_start") and screens[kinds.index("calling")] == first
    assert m["content"] == first + "\n\nA cena está no capítulo 1."
    # Something told as done before it was is not shown until it is checked.
    m, screens, evs = talk(client, tale, "escreve a cena 2 no capítulo 2", [write("historia/capitulos/02.md", LONG, "Escrevi a cena 2."), "A cena 2 está no capítulo 2."], fluid=True)
    assert [e["type"] for e in evs].index("tool_end") < [e["type"] for e in evs].index("delta")


def test_bible_and_status_go_in_the_context_and_are_kept_up(client, tale):
    for name in ("bible", "status"):
        os.makedirs(f"{ROOT}/{tale['folder']}/historia", exist_ok=True)
        with open(f"{ROOT}/{tale['folder']}/historia/{name}.md", "w") as f:
            f.write(f"# {name}\n\nA feira de Hallen acontece na rua de pedra.\n")
    cap = CAP
    m, _, _ = talk(client, tale, ASK, [write(cap, HIS), "A cena está no capítulo 1.", write(cap, LONG), write("historia/bible.md", "# Bíblia\n\nAiko e Kharah são primas.\n"), write("historia/status.md", "# Status\n\nCena 1 escrita.\n"),
                             "A feira ganhou corpo, e a bíblia e o status acompanharam."], fluid=True)
    seen = Model.seen
    assert "A feira de Hallen" in seen[0]["messages"][0]["content"]
    sent_back = [m["content"] for m in seen[2]["messages"] if m["role"] == "user"][-1]
    assert "contada por alto" in sent_back and "historia/bible.md e historia/status.md não acompanharam" in sent_back
    assert len(seen) == 6  # and not asked again
    assert all(t["status"] == "ok" for t in m["tools"]), m["tools"]  # replaced without reading again: they were in the context, whole


def test_the_whole_project_as_a_zip(client, tale):
    talk(client, tale, "escreve o capítulo 1", [write(CAP, LONG), "Está lá."], fluid=True)
    url = client.get(f"{API}/projects/{tale['id']}/download-token", params={"path": ""}).json()["url"]
    import io
    import zipfile
    names = zipfile.ZipFile(io.BytesIO(client.get(API[:-4] + url).content)).namelist()
    assert any(n.endswith(CAP) for n in names)


NARR = "A chuva tinha parado, e a rua inteira cheirava a terra e a pão, com as portas se abrindo devagar uma depois da outra."


def test_only_the_dialogue_is_sent_back():
    tagged = "\n\n".join([NARR * 8, *["— A gente devia ir embora daqui — disse ela, olhando para a porta com medo."] * 5, NARR * 3])
    threes = "\n\n".join([NARR * 8] + ["\n\n".join([NARR, "— Vai?", "— Vou.", "— Já?"])] * 4 + [NARR] * 1)
    for text in (tagged, threes):
        back = scene.owes_here(text, "continua a história", "")
        assert "O diálogo saiu apressado" in back and "palavra por palavra" in back and "contada por alto" not in back
    # Each line with what happens around it is a scene; so are two or three dry ones in a tense moment.
    assert scene.owes_here("\n\n".join([NARR, "— Vai?", NARR + " " + NARR, "— Vou — disse ele, e guardou a chave no bolso sem olhar para ninguém.", "— Já?", NARR] * 3), "continua a história", "") == ""
    assert scene.rushed(scene.EXAMPLE) == []


QUIPS = """Saíram abaixadas, com os xingamentos atrás, e só pararam três bancas adiante, sem ar. A manga de Aiko fedia.

— Devia ter passado na tua cara — resmungou ela. — Pro mau gênio.

— Eu não tenho.

— Você mordeu o filho do ferreiro.

Kharah pensou um pouco, com toda a honestidade.

— Ele puxou o teu cabelo.

Para aquilo Aiko não tinha resposta. Esfregou a manga numa parede e, quando voltaram a andar, deixou a prima ir do lado das bancas, onde se via melhor."""  # what he pasted (2027-01-02): a good scene, the dialogue he can't stand


def test_quip_after_quip_in_a_good_scene():
    chapter = "\n\n".join([NARR * 8, QUIPS, NARR * 8])
    assert len(scene.rushed(chapter)) == 1 and len(scene.rushed(chapter)[0]) == 4
    assert "Você mordeu" not in scene.owes_here(chapter, "continua a história", "") and "pingue-pongue" in scene.owes_here(chapter, "continua a história", "")
    assert "sem nada contado" in owes(chapter, said="escreve o prólogo")[0]
    assert scene.worse(chapter, NARR) and not scene.worse(NARR, chapter)


def test_when_the_rhythm_goes_along():
    for said, last, yes in (("escreve o prólogo", "", False), ("bora", "Já dá pra eu escrever o prólogo. Faço?", True), ("continua", NARR * 10 + "\n\n— Vai?", False)):
        assert "pingue-pongue" in scene.brief(said, last, True, yes)
    for said, last, yes in (("bora", "Já dá pra eu mudar o botão. Faço?", True), ("oi", "", False)):
        assert scene.brief(said, last, True, yes) == ""


SHORT = """A manga de Aiko fedia. Ela cheirou o pano, se arrependeu na hora e esticou o braço para longe, como se fosse de outra pessoa.

— Eu devia ter passado isso na tua cara — resmungou, ainda sem ar. — Dizem que é bom pra mau gênio, e com o teu eu já tentei de tudo.

Kharah franziu a testa. Procurou o tal mau gênio em si mesma, com toda a honestidade, e não achou.

— Mas eu não tenho isso.

Aiko ia rir, só que a prima falava sério. Esperou os gritos do vendedor se perderem no barulho da feira.

— Você mordeu o filho do ferreiro, Kharah. Ele foi pra casa chorando, e quem pediu desculpa pra mãe dele fui eu.

O silêncio durou meia banca. Kharah olhava para o chão, e a voz saiu menor do que ela.

— Ele puxou o teu cabelo. Você disse que não doeu, mas eu vi a tua cara.

Aiko abriu a boca e não achou nada lá dentro. Esfregou a manga na parede, devagar, e deixou a prima ir do lado das bancas, onde se via melhor."""  # the same scene with a gesture between the lines: "já melhorou", and still not it (2027-01-02)


def test_a_gesture_between_the_lines_is_not_a_story():
    assert len(scene.rushed(SHORT)) == 1 and len(scene.rushed(SHORT)[0]) == 4
    assert "microhistória" in scene.owes_here("\n\n".join([NARR * 8, SHORT, NARR * 4]), "continua a história", "")
    # Opened where it fits, the rest may stay short: not every line asks for it.
    opened = SHORT.replace("O silêncio durou meia banca.", "O silêncio durou meia banca. " + NARR * 2)
    assert scene.rushed(opened) == [] and scene.rushed(scene.EXAMPLE) == []


STORIES = """— Devia ter passado na tua cara — resmungou Aiko. — Pro mau gênio.

Dizia aquilo desde que as duas eram pequenas, do jeito que os velhos reclamam da chuva: sem esperança de que ela parasse. O gênio de Kharah era como o cachorro do moinho, que dormia o dia inteiro no sol e deixava as crianças puxarem suas orelhas, até o dia em que alguém levantava a mão para o dono. Kharah, claro, nunca tinha reparado no cachorro.

— Eu não tenho mau gênio.

— Você mordeu o filho do ferreiro.

Tinha sido no começo do verão, perto do poço. O menino era dois palmos mais alto e achou engraçado enrolar a trança de Aiko na mão, como quem puxa a corda de um balde. Não viu a pequena chegar. Foram precisos dois adultos para soltá-la do braço dele, e Kharah voltou para casa de castigo, sem jantar e sem explicar nada a ninguém. Aiko passara semanas achando que tinha sido só birra.

— Ele puxou o teu cabelo — disse Kharah.

Falou como quem explica que a água molha. Aiko procurou uma resposta e só encontrou o poço, o castigo, o prato vazio na mesa. Esfregou a manga numa parede e, quando voltaram a andar, deixou a prima ir do lado das bancas, onde se via melhor."""  # "dá mais gosto de ler assim!" (2027-01-02)


def test_the_version_he_approved_passes_with_two_lines_together():
    assert scene.rushed(STORIES) == [] and scene.rushed("\n\n".join([NARR * 8, STORIES, NARR * 4])) == []


# What he looked up and brought as good dialogue: silence, a task, an answer that turns aside, what goes on inside, time passing (2027-01-02)
BRAKES = ["""— Você contou pra ela?

O ventilador de teto fazia um estalo seco a cada volta. Rafael demorou tanto a responder que Beatriz já sabia o que vinha, mas mesmo assim não desviou o olhar da xícara fria.

— Contei. Não do jeito que você tá imaginando, mas contei.""",
          """— A gente precisa decidir o que fazer com a casa antes de sexta.

Ele passou mais uma camada de verniz na borda da mesa, devagar, cuidando pra não escorrer no chão. O cheiro forte de solvente enchia a garagem.

— Sexta é daqui a três dias, Amanda. Não dá pra resolver uma vida inteira numa tarde de terça.""",
          """— Você prometeu que não ia voltar aqui.

— Tá vendo aquela mancha na parede? — ele apontou com o queixo, sem dar um passo. — Foi o último dia que eu dormi tranquilo nesse lugar. A promessa acabou antes disso.""",
          """— Foi só um erro.

Só um erro. A palavra veio leve demais, como se não tivesse carregado seis meses de mentira. Helena respirou fundo pelo nariz, engoliu o impulso de virar a mesa e só então falou, baixa:

— Então limpa.""",
          """— Vai embora — ela disse, sem levantar do degrau.

Ele não foi. Ficou até o poste da esquina acender, até o barulho do mercado fechar e o frio subir pelo concreto. Quando voltou a falar, a voz já não tinha pressa nenhuma.

— Se eu for agora, você não vai me perdoar. Se eu ficar, também não."""]


def test_the_brakes_he_brought_are_not_haste():
    assert [scene.rushed(b) for b in BRAKES] == [[]] * 5
    silence, task, _, inside, time = [b.split("\n\n") for b in BRAKES]
    # A whole conversation at that pace, each pause as short as the ones he brought.
    talk = [silence[0], silence[1], silence[2], task[1], "— E ela disse o quê?", inside[1], time[2], time[1], "— Então fica."]
    assert scene.rushed("\n\n".join(talk)) == [] and scene.rushed("\n\n".join([NARR * 8, *talk, NARR * 4])) == []
    assert scene.BRAKES in scene.EXAMPLE and scene.BRAKES in scene.TALK
