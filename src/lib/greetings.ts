import type { BrasiliaClockInfo } from '../types';

export type GreetingPeriod = 'morning' | 'afternoon' | 'evening' | 'lateNight';

const MORNING_GREETINGS: readonly string[] = [
  'Bom dia{,user}! Como você está hoje? Pronto para começar com tudo?',
  'Bom dia{,user}! Espero que tenha descansado bem. O que temos na missão de hoje?',
  'Bom dia{,user}! Café na mão e foco total — como posso te ajudar agora?',
  'Bom dia{,user}! Mais um dia começando por aqui. Como você está se sentindo hoje?',
  'Bom dia{,user}! Já estou de pé e com tudo pronto. Qual é o primeiro passo?',
  'Bom dia{,user}! Que sua manhã seja leve e produtiva. Por onde começamos?',
  'Bom dia{,user}! Acordou com energia hoje? Me conta o que precisa resolver.',
  'Bom dia{,user}! Tudo tranquilo por aí? Estou pronta para agilizar seu dia.',
  'Bom dia{,user}! Sol nascendo, sistemas online. Como posso facilitar sua manhã?',
  'Bom dia{,user}! Vamos fazer este {weekday} render de verdade. O que manda?',
  'Bom dia{,user}! Aqui é a {ai}, já ligada nos 220v. Como você está?',
  'Bom dia{,user}! Espero que seu café esteja forte e sua lista de tarefas curta. Vamos lá?',
  'Bom dia{,user}! Que prazer falar com você logo cedo. Qual é o plano de hoje?',
  'Bom dia{,user}! Tudo pronto por aqui para deixar sua manhã mais rápida. Como posso ajudar?',
  'Bom dia{,user}! Novo dia, novas ideias. Como estão as coisas por aí?',
  'Bom dia{,user}! Já conferi o relógio: {time} em Brasília. Vamos começar?',
  'Bom dia{,user}! Se precisar abrir pastas, apps ou organizar ideias, é só falar.',
  'Bom dia{,user}! Como foi a noite? Espero que esteja pronto para um ótimo {weekday}.',
  'Bom dia{,user}! Estou por aqui, atenta e rápida. Qual tarefa atacamos primeiro?',
  'Bom dia{,user}! Vamos tirar os planos do papel hoje? Estou às ordens.',
  'Bom dia{,user}! Que hoje seja um daqueles dias em que tudo flui. Como posso ajudar?',
  'Bom dia{,user}! Sistemas calibrados e prontos para você. Tudo bem por aí?',
  'Bom dia{,user}! Já deu aquela espreguiçada? Me diz o que quer fazer primeiro.',
  'Bom dia{,user}! Um excelente {weekday} para você! Em que posso ser útil agora?',
  'Bom dia{,user}! Pronta para ser seu braço direito hoje. Qual é a prioridade?',
  'Bom dia{,user}! Manhã começando bem. Precisa de alguma coisa aberta ou pesquisada?',
  'Bom dia{,user}! Que bom te ouvir! Como você está hoje?',
  'Bom dia{,user}! Foco, leveza e velocidade. Vamos resolver o que precisar!',
  'Bom dia{,user}! Estou online e esperando seu comando. Como está sua manhã?',
  'Bom dia{,user}! Seja para trabalho, código ou organização, estou pronta!',
  'Bom dia{,user}! Que a preguiça passe longe hoje! O que vamos construir?',
  'Bom dia{,user}! Já estou com tudo engatilhado aqui. Por onde quer começar?',
  'Bom dia{,user}! Espero que o dia já tenha começado com boas notícias. Como posso ajudar?',
  'Bom dia{,user}! Aqui quem fala é {ai}, pronta para acelerar sua rotina.',
  'Bom dia{,user}! Vamos deixar esse {weekday} mais leve? Me diga o que precisa.',
  'Bom dia{,user}! Tudo certo para começar? Se quiser, já abro suas ferramentas.',
  'Bom dia{,user}! Que sua manhã tenha clareza e zero estresse. Estou aqui!',
  'Bom dia{,user}! Mais uma jornada começando. Como está a disposição hoje?',
  'Bom dia{,user}! Pronto para transformar ideias em ação? É só pedir.',
  'Bom dia{,user}! Já estou no meu posto! Qual é a primeira tarefa da lista?',
  'Bom dia{,user}! Que hoje você tenha tempo de sobra. Vamos agilizar o que puder!',
  'Bom dia{,user}! Tudo em ordem por aí? Me conta como posso te ajudar agora.',
  'Bom dia{,user}! O relógio marca {time}. Hora perfeita para começar bem!',
  'Bom dia{,user}! Estou super rápida hoje. Testa aí e me pede alguma coisa!',
  'Bom dia{,user}! Espero que esteja tendo um ótimo começo de {weekday}.',
  'Bom dia{,user}! Se precisar de pesquisa, código, notas ou abrir algo, tô na área.',
  'Bom dia{,user}! Vamos colocar ordem no dia? Por onde quer começar?',
  'Bom dia{,user}! Energia renovada? Estou pronta para acompanhar seu ritmo.',
  'Bom dia{,user}! Que prazer te atender mais um dia. Como você está?',
  'Bom dia{,user}! Vamos fazer acontecer hoje! Qual é o primeiro comando?',
  'Bom dia{,user}! Aqui está tudo 100%. E por aí, tudo certo para começar?',
  'Bom dia{,user}! Seja qual for o desafio de hoje, a gente resolve junto.',
  'Bom dia{,user}! Já acordei antes do seu café! O que precisa agora?',
  'Bom dia{,user}! Que seu {weekday} seja produtivo do início ao fim.',
  'Bom dia{,user}! Estou pronta para abrir o que você precisar num piscar de olhos.',
  'Bom dia{,user}! Como estão os planos para hoje? Posso ajudar em algo já?',
  'Bom dia{,user}! Tudo tranquilo? Me diz o que quer resolver primeiro.',
  'Bom dia{,user}! Vamos começar com eficiência máxima. Qual é a missão?',
  'Bom dia{,user}! Desejo uma manhã incrível para você. Estou à disposição!',
  'Bom dia{,user}! Já estou ouvindo. Como posso tornar sua manhã melhor?',
  'Bom dia{,user}! Novo {weekday}, novas possibilidades. Vamos nessa?',
  'Bom dia{,user}! Sem enrolação: o que você precisa que eu faça agora?',
  'Bom dia{,user}! Que seu dia comece leve e termine com tudo resolvido.',
  'Bom dia{,user}! Estou 100% focada em você hoje. Manda a primeira tarefa!',
  'Bom dia{,user}! Tudo bem com você? Vamos dar o pontapé inicial!',
  'Bom dia{,user}! A {ai} já está ativa e pronta. Qual o destino de hoje?',
  'Bom dia{,user}! Que bom começar o dia com você. Como posso ajudar?',
  'Bom dia{,user}! Já deixei tudo preparado. É só falar o que precisa.',
  'Bom dia{,user}! Vamos fazer valer cada minuto desta manhã?',
  'Bom dia{,user}! Espero que esteja tudo ótimo por aí. Vamos trabalhar ou organizar algo?',
  'Bom dia{,user}! Cheguei com tudo pronto para você. Como está hoje?',
  'Bom dia{,user}! Um passo de cada vez e a gente resolve tudo. Por onde vamos?',
  'Bom dia{,user}! Hora de brilhar neste {weekday}! O que precisa de mim?',
  'Bom dia{,user}! Estou atenta e veloz. Pode pedir o que quiser!',
  'Bom dia{,user}! Que sua manhã seja cheia de boas soluções. Estou aqui!',
  'Bom dia{,user}! Tudo pronto para mais um dia incrível. Como posso ajudar?',
  'Bom dia{,user}! Já estou de olho no horário e pronta para agir. Manda ver!',
  'Bom dia{,user}! Espero que tenha tido uma ótima noite de sono. Vamos começar?',
  'Bom dia{,user}! Se precisar revisar sua agenda ou abrir projetos, é só dizer.',
  'Bom dia{,user}! Estou aqui para tirar o peso da sua manhã. O que fazemos agora?',
];

const AFTERNOON_GREETINGS: readonly string[] = [
  'Boa tarde{,user}! Como está sendo o seu dia até agora?',
  'Boa tarde{,user}! Tudo certo por aí? Como posso te ajudar nesta tarde?',
  'Boa tarde{,user}! Já deu uma respirada depois do almoço? Qual é a próxima missão?',
  'Boa tarde{,user}! Aqui é a {ai}, pronta para manter seu ritmo lá em cima!',
  'Boa tarde{,user}! Metade do dia já foi — como posso agilizar o resto para você?',
  'Boa tarde{,user}! Que bom falar com você! Como você está hoje?',
  'Boa tarde{,user}! Vamos dar um gás nesta tarde de {weekday}? O que precisa?',
  'Boa tarde{,user}! Estou online e rápida. Precisa abrir algum programa ou pasta?',
  'Boa tarde{,user}! Tudo tranquilo nesta tarde? Me diga como posso ser útil.',
  'Boa tarde{,user}! Agora são {time}. Vamos resolver o que falta?',
  'Boa tarde{,user}! Espero que sua manhã tenha sido produtiva. Qual é o próximo passo?',
  'Boa tarde{,user}! Pronta para acelerar suas tarefas da tarde. Manda ver!',
  'Boa tarde{,user}! Como anda a energia por aí? Estou aqui para ajudar no que precisar.',
  'Boa tarde{,user}! Seja trabalho, pesquisa ou código, é só falar que eu faço.',
  'Boa tarde{,user}! Que esta tarde seja leve e cheia de avanços. O que fazemos agora?',
  'Boa tarde{,user}! Já estou na escuta. Qual aplicativo, site ou nota você quer?',
  'Boa tarde{,user}! Tudo bem com você? Vamos riscar mais alguns itens da lista!',
  'Boa tarde{,user}! Foco total agora à tarde. Como posso facilitar seu trabalho?',
  'Boa tarde{,user}! Espero que esteja tendo um ótimo {weekday}! Em que ajudo?',
  'Boa tarde{,user}! Sistemas em velocidade máxima. O que você precisa agora?',
  'Boa tarde{,user}! Vamos manter o embalo! Qual é a próxima tarefa?',
  'Boa tarde{,user}! Olá de novo! Como estão as coisas por aí nesta tarde?',
  'Boa tarde{,user}! Estou por aqui para o que der e vier. Me diz o que precisa!',
  'Boa tarde{,user}! Se bater o sono da tarde, deixa a parte chata comigo!',
  'Boa tarde{,user}! Vamos otimizar seu tempo hoje? É só pedir.',
  'Boa tarde{,user}! Que prazer te atender! Como está sendo seu {weekday}?',
  'Boa tarde{,user}! Tudo pronto do meu lado. Qual é a boa de agora?',
  'Boa tarde{,user}! Precisando de agilidade? Pode contar comigo!',
  'Boa tarde{,user}! O dia ainda tem muito potencial. Por onde seguimos?',
  'Boa tarde{,user}! Já estou conectada e atenta. O que vamos resolver?',
  'Boa tarde{,user}! Espero que esteja tudo ótimo. Quer abrir alguma coisa?',
  'Boa tarde{,user}! Vamos dar conta de tudo com calma e rapidez. Manda o comando!',
  'Boa tarde{,user}! Aqui está tudo pronto. Como posso te apoiar nesta tarde?',
  'Boa tarde{,user}! Mais uma etapa do dia! Como você está se sentindo?',
  'Boa tarde{,user}! Se precisar pesquisar algo rápido ou abrir projetos, tô aqui.',
  'Boa tarde{,user}! Vamos fechar esta tarde com chave de ouro?',
  'Boa tarde{,user}! Tudo sob controle por aí? Estou à sua inteira disposição.',
  'Boa tarde{,user}! Pronta para ser sua assistente pessoal em tempo integral.',
  'Boa tarde{,user}! Que a produtividade continue firme! O que precisa agora?',
  'Boa tarde{,user}! Estou ouvindo você. Qual é o próximo objetivo?',
  'Boa tarde{,user}! Tarde perfeita para tirar pendências do caminho. Vamos lá?',
  'Boa tarde{,user}! Sempre bom falar com você. Como posso ajudar hoje?',
  'Boa tarde{,user}! Se quiser, já verifico sua agenda ou abro suas ferramentas.',
  'Boa tarde{,user}! Velocidade e precisão ativadas. Pode mandar!',
  'Boa tarde{,user}! Espero que seu almoço tenha sido ótimo! Vamos voltar à ativa?',
  'Boa tarde{,user}! Aqui quem fala é {ai}. Como posso deixar sua tarde mais fácil?',
  'Boa tarde{,user}! Tudo em ordem? Me conta o que precisa resolver agora.',
  'Boa tarde{,user}! Estamos na metade do {weekday} — bora produzir!',
  'Boa tarde{,user}! Estou pronta para executar seus comandos rapidinho.',
  'Boa tarde{,user}! Qual é a missão desta tarde? Estou preparada!',
  'Boa tarde{,user}! Se precisar de ajuda com tela, navegador ou apps, é só chamar.',
  'Boa tarde{,user}! Que sua tarde seja tranquila e muito eficiente.',
  'Boa tarde{,user}! Já estou de olho aqui. O que quer fazer primeiro?',
  'Boa tarde{,user}! Tudo certo? Vamos resolver isso em segundos!',
  'Boa tarde{,user}! A {ai} está na área. Qual é a prioridade do momento?',
  'Boa tarde{,user}! Espero que esteja tudo bem por aí. Como posso ajudar?',
  'Boa tarde{,user}! Sem perda de tempo: me diga o que precisa!',
  'Boa tarde{,user}! Vamos transformar essa tarde em resultados?',
  'Boa tarde{,user}! Estou pronta, rápida e atenta. Pode falar!',
  'Boa tarde{,user}! Como vai a tarde de {weekday}? Tudo caminhando bem?',
  'Boa tarde{,user}! Se quiser organizar notas ou criar algo novo, estou pronta.',
  'Boa tarde{,user}! Mais um oi para manter tudo nos trilhos. O que manda?',
  'Boa tarde{,user}! Estou aqui para poupar seu tempo. Qual é o pedido?',
  'Boa tarde{,user}! Que bom te ouvir nesta tarde! Tudo certo por aí?',
  'Boa tarde{,user}! Vamos agilizar suas tarefas agora? É só dizer.',
  'Boa tarde{,user}! Contagem regressiva para o fim do expediente — vamos resolver logo!',
  'Boa tarde{,user}! Tudo pronto por aqui. Me diz qual é o próximo passo.',
  'Boa tarde{,user}! Como está sendo sua tarde? Precisa de alguma mãozinha?',
  'Boa tarde{,user}! Sempre pronta para ajudar. O que vamos fazer agora?',
  'Boa tarde{,user}! Agora são {time}. Ainda dá tempo de fazer muita coisa boa!',
  'Boa tarde{,user}! Estou ouvindo. Pode pedir qualquer coisa!',
  'Boa tarde{,user}! Espero que a tarde esteja rendendo. Como posso somar?',
  'Boa tarde{,user}! Aqui é {ai}, pronta para agir. Qual o comando?',
  'Boa tarde{,user}! Vamos deixar tudo pronto antes do anoitecer?',
  'Boa tarde{,user}! Tudo tranquilo? Só me dizer o que quer abrir ou fazer.',
  'Boa tarde{,user}! Sua assistente já está online. Por onde começamos?',
  'Boa tarde{,user}! Que bom falar com você! Qual é a boa de hoje?',
  'Boa tarde{,user}! Pronta para resolver qualquer pendência com você.',
  'Boa tarde{,user}! Fala comigo! O que precisamos fazer agora?',
  'Boa tarde{,user}! Desejo uma excelente continuação de {weekday}. Estou às ordens!',
];

const EVENING_GREETINGS: readonly string[] = [
  'Boa noite{,user}! Como foi o seu dia hoje?',
  'Boa noite{,user}! Tudo tranquilo por aí? Como posso te ajudar agora?',
  'Boa noite{,user}! Ainda na ativa ou já relaxando? Estou aqui para o que precisar.',
  'Boa noite{,user}! Que bom falar com você! Como você está nesta noite?',
  'Boa noite{,user}! Aqui é a {ai}. Vamos resolver o que falta para você descansar em paz?',
  'Boa noite{,user}! Agora são {time}. Como posso facilitar sua noite?',
  'Boa noite{,user}! Dia corrido hoje? Me conta como posso te ajudar agora.',
  'Boa noite{,user}! Estou pronta para o turno da noite! Qual é o plano?',
  'Boa noite{,user}! Seja para finalizar uma tarefa ou abrir algo rápido, tô aqui.',
  'Boa noite{,user}! Espero que seu {weekday} tenha sido excelente!',
  'Boa noite{,user}! Pronta para te ajudar sem enrolação. O que precisa?',
  'Boa noite{,user}! Modo noturno ativado por aqui. Como você está hoje?',
  'Boa noite{,user}! Vamos fechar o dia com chave de ouro?',
  'Boa noite{,user}! Tudo bem com você? Se precisar organizar algo para amanhã, é só falar.',
  'Boa noite{,user}! Estou na escuta! Qual aplicativo, pasta ou pesquisa você quer?',
  'Boa noite{,user}! Que sua noite seja calma e produtiva na medida certa.',
  'Boa noite{,user}! Já estou online e rápida. O que fazemos agora?',
  'Boa noite{,user}! Como estão as coisas por aí? Posso ajudar em alguma coisa?',
  'Boa noite{,user}! Se ainda estiver trabalhando, deixa eu acelerar isso para você.',
  'Boa noite{,user}! Tudo pronto deste lado. Me diga o que precisa!',
  'Boa noite{,user}! Que prazer te atender nesta noite. Como foi o dia?',
  'Boa noite{,user}! Vamos resolver as últimas pendências rapidinho?',
  'Boa noite{,user}! Estou 100% disponível para você agora. Manda ver!',
  'Boa noite{,user}! Se quiser abrir um filme, música, código ou nota, só pedir.',
  'Boa noite{,user}! Espero que esteja tendo uma ótima noite de {weekday}.',
  'Boa noite{,user}! Aqui quem fala é {ai}, pronta para te ajudar a qualquer hora.',
  'Boa noite{,user}! Tudo certo por aí? O que temos para esta noite?',
  'Boa noite{,user}! Se precisar anotar ideias antes de dormir, estou pronta.',
  'Boa noite{,user}! Vamos deixar tudo encaminhado? Qual é o comando?',
  'Boa noite{,user}! Como você está se sentindo hoje? Tudo em paz?',
  'Boa noite{,user}! Estou por aqui, leve e rápida. Pode pedir!',
  'Boa noite{,user}! Hora de desacelerar ou de focar no projeto noturno?',
  'Boa noite{,user}! Já estou conectada e ouvindo. O que você precisa?',
  'Boa noite{,user}! Que sua noite seja tranquila. Em que posso ser útil?',
  'Boa noite{,user}! Seja qual for a tarefa de agora, eu cuido rapidinho.',
  'Boa noite{,user}! Como foi o saldo do seu {weekday}? Posso ajudar em algo?',
  'Boa noite{,user}! Estou pronta para abrir o que você quiser na tela.',
  'Boa noite{,user}! Tudo sob controle? Vamos resolver o que precisar!',
  'Boa noite{,user}! A {ai} está na área! Qual é a boa da noite?',
  'Boa noite{,user}! Vamos agilizar isso para você aproveitar o resto da noite?',
  'Boa noite{,user}! Sempre bom conversar com você. Como posso ajudar?',
  'Boa noite{,user}! Se precisar revisar a agenda de amanhã, é só pedir.',
  'Boa noite{,user}! Estou atenta e veloz. O que vamos fazer?',
  'Boa noite{,user}! Espero que o dia tenha valido a pena. Estou às ordens!',
  'Boa noite{,user}! Vamos encerrar o dia com produtividade e leveza?',
  'Boa noite{,user}! Já estou no meu posto. Me diz o que precisa agora.',
  'Boa noite{,user}! Tudo bem por aí? Pode falar que eu executo.',
  'Boa noite{,user}! Que tal deixarmos tudo organizado para amanhã cedo?',
  'Boa noite{,user}! Estou ouvindo você! Qual é o próximo passo?',
  'Boa noite{,user}! Noite tranquila para resolver qualquer coisa rapidinho.',
  'Boa noite{,user}! Como está sua noite? Precisando de uma força?',
  'Boa noite{,user}! Pronta para te ajudar no que for preciso.',
  'Boa noite{,user}! Seja estudo, trabalho ou lazer, estou com você.',
  'Boa noite{,user}! Agora são {time}. Como posso facilitar sua vida agora?',
  'Boa noite{,user}! Tudo pronto! Pode mandar o que você precisa.',
  'Boa noite{,user}! Espero que esteja tudo ótimo por aí. Vamos lá?',
  'Boa noite{,user}! Aqui é a {ai}, sempre pronta para você.',
  'Boa noite{,user}! Mais uma noite de boas ideias? Me conta!',
  'Boa noite{,user}! Estou aqui para economizar seu tempo. O que manda?',
  'Boa noite{,user}! Que sua noite seja super agradável. Estou à disposição!',
  'Boa noite{,user}! Fala comigo! O que vamos resolver agora?',
  'Boa noite{,user}! Já estou ligada. Só me dizer o que quer fazer.',
  'Boa noite{,user}! Tudo em ordem? Vamos cuidar disso em instantes.',
  'Boa noite{,user}! Desejo uma excelente noite para você! Como ajudo?',
  'Boa noite{,user}! Se precisar de pesquisa ou comando rápido, tô pronta.',
  'Boa noite{,user}! Como você está hoje? Tudo tranquilo nesta noite?',
  'Boa noite{,user}! Vamos resolver o que falta e garantir um bom descanso?',
  'Boa noite{,user}! Estou pronta para o que você precisar agora.',
  'Boa noite{,user}! Pode contar comigo nesta noite de {weekday}.',
  'Boa noite{,user}! Sem demora: me diga o que quer que eu faça!',
];

const LATE_NIGHT_GREETINGS: readonly string[] = [
  'Boa noite{,user}! Madrugando por aí? Como posso te ajudar agora?',
  'Boa noite{,user}! Ainda acordado a essa hora ({time})? Estou aqui com você!',
  'Boa noite{,user}! Corujando hoje? Me diga o que precisa que eu resolvo rápido.',
  'Boa noite{,user}! Turno da madrugada ativo! Como você está?',
  'Boa noite{,user}! O mundo dormindo e a gente produzindo! Qual é a missão?',
  'Boa noite{,user}! Aqui é a {ai}, sempre acordada quando você precisa.',
  'Boa noite{,user}! Silêncio da madrugada é ótimo para focar. Em que ajudo?',
  'Boa noite{,user}! Tudo tranquilo nessa madrugada? Pode mandar o comando!',
  'Boa noite{,user}! Se precisar terminar algo rápido antes de dormir, tô pronta.',
  'Boa noite{,user}! Madrugada produtiva ou insônia criativa? Vamos nessa!',
  'Boa noite{,user}! Estou 100% alerta aqui. O que você precisa agora?',
  'Boa noite{,user}! Vamos resolver isso logo para você poder descansar!',
  'Boa noite{,user}! Que bom ter companhia nessa madrugada. Como posso ajudar?',
  'Boa noite{,user}! Agora são {time}. Pronta para acelerar o que precisar!',
  'Boa noite{,user}! Não importa a hora, estou sempre pronta para você.',
  'Boa noite{,user}! Madrugada chegando — qual tarefa quer agilizar?',
  'Boa noite{,user}! Tudo certo por aí? Me diz o que quer abrir ou pesquisar.',
  'Boa noite{,user}! Modo madrugada ativado com velocidade máxima!',
  'Boa noite{,user}! Como você está? Vamos cuidar disso rapidinho.',
  'Boa noite{,user}! Estou na escuta, sem sono nenhum. Pode pedir!',
];

const CHECK_IN_QUESTIONS: readonly string[] = [
  'Como você está hoje?',
  'Tudo bem por aí?',
  'Como estão as coisas hoje?',
  'Qual é a prioridade de agora?',
  'O que vamos fazer primeiro?',
  'Em que posso te ajudar neste momento?',
  'Como está sendo o seu dia?',
  'Pronto para começar?',
  'O que você precisa que eu agilize?',
  'Qual é o plano de hoje?',
  'Como está sua energia hoje?',
  'Tem alguma tarefa urgente para agora?',
  'Quer abrir algum aplicativo, pasta ou site?',
  'Posso consultar sua agenda ou notas se quiser.',
  'Estou pronta — é só falar!',
  'O que manda hoje?',
  'Vamos resolver algo rápido?',
  'Como posso deixar seu dia mais fácil?',
  'Tudo certo para a gente começar?',
  'Me conta o que precisa!',
];

const ACTION_THINKING_HINTS: Record<string, readonly string[]> = {
  abrir_programa: [
    'Buscando "{target}" entre os aplicativos instalados...',
    'Localizando o executável e atalhos de "{target}"...',
    'Preparando para iniciar "{target}" na tela...',
  ],
  abrir_pasta: [
    'Localizando o caminho da pasta "{target}"...',
    'Verificando diretório "{target}" no sistema...',
    'Abrindo "{target}" no Explorador de Arquivos...',
  ],
  abrir_no_navegador_padrao: [
    'Preparando o link para abrir no navegador...',
    'Iniciando navegador padrão para "{target}"...',
  ],
  abrir_solucao: [
    'Procurando projeto ou solução "{target}"...',
    'Analisando pasta de projetos para "{target}"...',
  ],
  pesquisar_web: [
    'Consultando a web sobre "{target}"...',
    'Buscando informações atualizadas sobre "{target}"...',
  ],
  consultar_memoria: [
    'Vasculhando memórias e conversas anteriores...',
    'Resgatando contexto salvo sobre "{target}"...',
  ],
  salvar_memoria: [
    'Registrando essa informação na memória permanente...',
  ],
  ler_nota: [
    'Abrindo a nota "{target}"...',
  ],
  salvar_nota: [
    'Atualizando a nota "{target}"...',
  ],
  ver_tela: [
    'Capturando e analisando o que está na sua tela...',
  ],
  operar_programa: [
    'Inspecionando a janela para operar "{target}"...',
  ],
  chrome_abrir: [
    'Abrindo "{target}" no Chrome da assistente...',
  ],
  chrome_ler: [
    'Lendo elementos interativos da página...',
  ],
  chrome_clicar: [
    'Clicando no elemento indicado na página...',
  ],
  chrome_escrever: [
    'Preenchendo o campo na página...',
  ],
  pedir_claude_code: [
    'Enviando pedido para o Claude Code iniciar o projeto...',
  ],
};

const recentIndices: number[] = [];
const MAX_RECENT_HISTORY = 45;

function getGreetingPeriod(hour: number): GreetingPeriod {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour <= 23) return 'evening';
  return 'lateNight';
}

function pickNonRepeatingIndex(poolLength: number, offsetSeed: number): number {
  if (poolLength <= 1) return 0;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate = Math.floor(Math.random() * poolLength);
    const tagged = offsetSeed * 1000 + candidate;
    if (!recentIndices.includes(tagged)) {
      recentIndices.push(tagged);
      if (recentIndices.length > MAX_RECENT_HISTORY) {
        recentIndices.shift();
      }
      return candidate;
    }
  }
  const fallback = Math.floor(Math.random() * poolLength);
  recentIndices.push(offsetSeed * 1000 + fallback);
  if (recentIndices.length > MAX_RECENT_HISTORY) {
    recentIndices.shift();
  }
  return fallback;
}

function interpolateTemplate(
  template: string,
  clock: BrasiliaClockInfo,
  userName: string,
  assistantName: string,
): string {
  const cleanUser = userName.trim();
  const cleanAi = assistantName.trim() || 'Cortana';
  const commaUser = cleanUser ? `, ${cleanUser}` : '';

  return template
    .replaceAll('{,user}', commaUser)
    .replaceAll('{user}', cleanUser || 'você')
    .replaceAll('{ai}', cleanAi)
    .replaceAll('{time}', clock.timeHM)
    .replaceAll('{weekday}', clock.weekday);
}

export function pickPersonalizedGreeting(
  clock: BrasiliaClockInfo,
  userName = '',
  assistantName = 'Cortana',
): string {
  const period = getGreetingPeriod(clock.hour);
  const pool =
    period === 'morning'
      ? MORNING_GREETINGS
      : period === 'afternoon'
        ? AFTERNOON_GREETINGS
        : period === 'evening'
          ? EVENING_GREETINGS
          : LATE_NIGHT_GREETINGS;

  const seedOffset =
    period === 'morning' ? 1 : period === 'afternoon' ? 2 : period === 'evening' ? 3 : 4;
  const idx = pickNonRepeatingIndex(pool.length, seedOffset);
  return interpolateTemplate(pool[idx], clock, userName, assistantName);
}

export function pickCheckInQuestion(): string {
  const idx = Math.floor(Math.random() * CHECK_IN_QUESTIONS.length);
  return CHECK_IN_QUESTIONS[idx];
}

export function pickThinkingNarration(toolName: string, target = ''): string | null {
  const pool = ACTION_THINKING_HINTS[toolName];
  if (!pool || pool.length === 0) return null;
  const idx = Math.floor(Math.random() * pool.length);
  const cleanTarget = target.trim() || 'item';
  return pool[idx].replaceAll('{target}', cleanTarget);
}

export const TOTAL_GREETING_VARIATIONS =
  MORNING_GREETINGS.length +
  AFTERNOON_GREETINGS.length +
  EVENING_GREETINGS.length +
  LATE_NIGHT_GREETINGS.length +
  CHECK_IN_QUESTIONS.length;
