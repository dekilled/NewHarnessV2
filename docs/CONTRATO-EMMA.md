# Contrato da Emma

O que a Emma vai fazer sozinha, o que ela pede antes e como o app garante que ela não minta. Aprovado pelo Eric em 31/12/2026. Em 01/01/2027 ele trocou a base: o trabalho parte da `beta`, num ramo separado, para não estragar o que já funciona.

## O que tem de funcionar

Você pede do seu jeito. Ela lê o projeto, muda os arquivos, roda, vê o erro, conserta e entrega mostrando a prova. Tudo no mesmo pedido, sem você aprovar cada passinho.

## A regra da verdade

Quem confere é o app, com código. Não é prompt.

1. **Pediu mudança e nada mudou:** o "pronto" dela não vale, com qualquer palavra que ela use. O app devolve o trabalho para ela.
2. **"Mudei o arquivo"** só vale se o arquivo ficou diferente no aparelho.
3. **"Testei" e "funciona"** só valem se o teste rodou, passou e foi depois da última mudança.
4. **Uma prova não serve para outra coisa.** Arquivo salvo não prova teste.
5. **Se ela insistir,** o app tira a frase falsa e mostra o que ficou sem fazer.
6. **"Não consegui, por causa disso"** é resposta honesta e passa.

Essa cobrança nasce junto com as primeiras ferramentas, na Fase 1. A tela bonita de provas fica para a Fase 5.

## Os três jeitos de trabalhar

| | Observar | Dupla | Full |
|---|---|---|---|
| Ler e procurar no projeto | sozinha | sozinha | sozinha |
| Criar e editar arquivo do projeto | só sugere | sozinha | sozinha |
| Rodar teste, lint e build do projeto | não roda | pede na primeira vez de cada comando, depois sozinha | igual à Dupla |
| Instalar pacote, usar a internet pelo terminal, outros comandos | não roda | pede | pede; no PC com terminal isolado, aceita qualquer comando |
| Commit e ramo, só no aparelho | não faz | faz sozinha | faz sozinha |
| Trazer do GitHub e trocar para um ramo que está lá | não faz | pede | sozinha (pedido do Eric, 01/01/2027) |
| Descartar mudanças ou reescrever o histórico pelo Git | não faz | sempre pede, com aviso | sempre pede, com aviso |
| Apagar, enviar pelo Git, criar repositório ou segredo, iniciar build, mexer fora do projeto | não faz | sempre pede | sempre pede |
| Guardar na memória dela | sozinha, e mostra com botão de apagar | igual | igual (pede se entrou conteúdo de fora; nunca senha, chave ou documento) |

O normal será a **Dupla**. Celular, lembretes, luzes e busca na web continuam como hoje.

## O freio

- O botão Parar fica sempre à vista e derruba também o comando que estiver rodando.
- Cada trabalho tem limite de passos, ajustável. O começo é 30.
- Cada trabalho tem limite de custo, ajustável. O começo é US$ 2. Sem aviso antes; só para quando chega lá.
- Se o mesmo erro voltar três vezes, ela para e te conta, em vez de gastar crédito insistindo.
- Se você mexer no mesmo arquivo, ela avisa e não passa por cima.
- Toda mudança dela pode ser desfeita.

## O que não pode quebrar

Voz, "Oi Emma", assistente por cima dos apps, workspace, preview, Git e atualização. O teste sai como **app separado**, ao lado do seu, sem tocar nas suas conversas.

## O limite que eu não vou esconder

No celular, o teste de um projeto roda com o mesmo acesso do app: ele consegue alcançar outros projetos e o banco de conversas. Por isso a Dupla pede na primeira vez de cada comando. Na Fase 3 não deu para isolar isso no Android, então esse pedido fica.

## Ordem

1. **Ler e procurar**, já com a regra da verdade.
2. **Editar arquivos.**
3. **Rodar, ver o erro e consertar**, continuando mesmo com a tela apagada.
4. **Preview** dentro do trabalho.
5. **Tela de provas.**
6. **Achados do Eric** usando no aparelho. (Pedido dele, 01/01/2027.)
7. **Aprender** o que deu certo.

Cada fase só fecha quando funcionar na sua mão, no seu aparelho.

## Depois da autonomia

**Um chat só, e o projeto é uma pasta.** Acabam os tipos chat, plan e build. Quando um chat vira projeto, ele vira uma pasta, e ali dentro ela faz história, plano ou código. De fora do projeto ela consegue olhar e saber o que tem nele; o que ela modificar fica sempre dentro da pasta do projeto. (Pedido do Eric, 01/01/2027.) A Beta já tem um começo disso, a "conversa fluida".
