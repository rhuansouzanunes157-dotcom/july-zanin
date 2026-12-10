// Manual do sistema: primeiros passos, passo a passo de cada tela, busca, perguntas frequentes e tour guiado.
import { S } from '../app.js';
import { esc, norm, today } from '../util.js';
import { icon, copyText } from '../ui.js';
import { panelTour, screenTour, quickTour, quickSecs, tourChapters, tourProgress, fullTourSecs, fmtMin } from '../tour.js';

const st = { q: '', open: null };

// Cada capítulo: o que é, passo a passo, dicas e atalho para a tela. module = só aparece se o plano tiver.
const CH = [
  { id: 'agenda', icon: 'calendar', title: 'Agenda e agendamentos', go: '#/agenda',
    what: 'Onde você vê e organiza os horários de toda a equipe.',
    steps: [
      ['Agendar um horário', 'Toque em <b>Novo agendamento</b> (ou num espaço vazio da agenda). Escolha a cliente (ou digite o nome de uma nova), o serviço, a profissional e um dos horários livres sugeridos. Salve.'],
      ['Trocar a visão', '<b>Dia</b> mostra uma coluna por profissional. <b>Semana</b> mostra os 7 dias de uma profissional. <b>Lista</b> é a mais prática no celular.'],
      ['Confirmar, chegou, faltou', 'Toque no horário e use os botões: <b>Confirmar</b>, <b>Cliente chegou</b>, <b>Faltou</b> ou <b>Cancelar</b>. Ao cancelar, a vaga volta a aparecer no agendamento online na hora.'],
      ['Remarcar', 'Abra o horário → <b>Reagendar</b>. O formulário vem preenchido; escolha o novo dia e hora. Se havia sinal pago, ele vai junto para o novo horário.'],
      ['Bloquear um período', 'Use <b>Bloquear</b> para almoço, curso ou médico. O período some do agendamento online. Para liberar, toque no bloqueio e exclua.'],
      ['Encaixe', 'Se marcar em cima de outro horário, o sistema avisa e, se você quiser, salva como encaixe (aparece lado a lado).'],
      ['Horário fixo (repetir)', 'No novo agendamento, em <b>Repetir</b>, escolha toda semana, a cada 2, 3 ou 4 semanas e quantas vezes. O sistema confere cada data e avisa antes as que não dão (folga, feriado ou horário ocupado). Só o primeiro recebe a confirmação no WhatsApp; os lembretes saem normalmente.'],
      ['Cancelar uma série', 'Ao cancelar um horário que se repete, marque <b>Cancelar também os próximos</b> para tirar todos os seguintes de uma vez.'],
      ['Várias unidades', 'Com mais de uma unidade, os botões no alto da agenda mostram só a equipe de cada unidade.', 'unidades'],
    ],
    tips: ['Horários tracejados ainda não foram confirmados pela cliente.', 'O ícone de link indica que a cliente marcou sozinha pelo agendamento online.'] },
  { id: 'finalizar', icon: 'dollar', title: 'Finalizar atendimento e receber', go: '#/agenda',
    what: 'Fecha a conta da cliente: lança no caixa, calcula comissão e baixa o estoque de uma vez.',
    steps: [
      ['Finalizar', 'Abra o horário → <b>Finalizar e receber</b>. Confira o valor, dê desconto se quiser e adicione produtos vendidos.'],
      ['Forma de pagamento', 'Escolha Pix, dinheiro, débito ou crédito. Se a cliente vai pagar depois, marque <b>Fica pendente</b>: aparece em Financeiro → A receber.'],
      ['Sinal já pago', 'Se a cliente pagou sinal, ele já aparece descontado. Se o sinal for maior que a conta, o sistema avisa e lança a devolução da diferença.'],
      ['Usar cashback', 'Se a cliente tem saldo de cashback, ele aparece marcado para usar e já sai do total. Desmarque se ela preferir guardar.', 'fidelidade'],
      ['Usar vale-presente', 'Digite o código do vale e toque em <b>Aplicar</b>. O sistema mostra o saldo e desconta o que couber; o que sobrar fica no vale.', 'vales'],
      ['Errou?', 'Abra o horário → <b>Desfazer finalização</b>. Tudo volta: caixa, estoque, comissão, cashback e saldo do vale. Depois é só finalizar de novo do jeito certo.'],
    ],
    tips: ['Comissão já paga no fechamento não pode ser desfeita por aqui: desfaça primeiro o fechamento em Comissões.'] },
  { id: 'sinal', icon: 'pix', title: 'Sinal via Pix', module: 'pix', go: '#/config?tab=sinal',
    what: 'Cobra um valor adiantado no agendamento online para reduzir faltas.',
    steps: [
      ['Configurar', 'Em <b>Configurações → Sinal via Pix</b>, escolha o tipo (porcentagem ou valor fixo), a partir de qual preço cobrar e o prazo para pagar. Informe sua chave Pix e confira o QR de teste no app do banco.'],
      ['Como funciona para a cliente', 'Ela agenda, recebe o Pix copia e cola na tela e no WhatsApp, e o horário fica reservado até o prazo. Se não pagar, a vaga é liberada sozinha.'],
      ['Confirmar o pagamento', 'No Pix manual, quando o dinheiro cair, abra o horário e toque em <b>Confirmar sinal</b>. Com o Mercado Pago (plano Plus), a confirmação é automática.'],
      ['Cancelou ou faltou com sinal pago', 'O sistema pergunta o que fazer: <b>reter</b> (fica com o sinal), <b>devolver</b> (lança a devolução no caixa) ou <b>decidir depois</b>. Pendências aparecem no Início e em Financeiro → Conferência.'],
    ] },
  { id: 'online', icon: 'link', title: 'Agendamento online', module: 'online', go: '#/config?tab=online',
    what: 'O link que a cliente usa para marcar sozinha, 24 horas por dia.',
    steps: [
      ['Divulgar o link', 'Em <b>Configurações → Agendamento online → Links prontos</b> tem o link geral, um link por profissional, um por serviço, o do vale-presente e um QR code para imprimir na recepção.'],
      ['Instagram', 'Cole o link na bio (Editar perfil → Links) e use a figurinha <b>Link</b> nos Stories. O botão "Reservar" do próprio Instagram só aceita empresas parceiras da Meta, por isso usamos o link.'],
      ['Link de uma profissional', 'Quem entra pelo link da profissional já vê só os serviços dela e cai direto nos horários dela.'],
      ['Regras', 'Em <b>Configurações → Agendamento online</b> você define antecedência mínima, até quantos dias à frente, intervalo entre horários e com quantas horas a cliente ainda pode cancelar sozinha.'],
      ['Meus horários', 'A cliente vê e cancela os próprios horários pelo telefone, em "Meus horários" na mesma página.'],
      ['Esconder um serviço', 'Em <b>Serviços</b>, desmarque "Disponível no agendamento online".'],
      ['Nossos trabalhos', 'As fotos que cada profissional coloca em <b>Meus trabalhos</b> aparecem na página, e a cliente pode ampliar.', 'galeria'],
    ] },
  { id: 'clientes', icon: 'users', title: 'Clientes, ficha e fotos', go: '#/clientes',
    what: 'Cadastro completo, histórico de atendimentos e ficha de anamnese.',
    steps: [
      ['Cadastrar', 'Toque em <b>Nova cliente</b>. Nome e WhatsApp bastam; aniversário ajuda nas mensagens de parabéns.'],
      ['Ficha', 'Abra a cliente para ver resumo, anamnese e preferências, fotos de antes e depois e todo o histórico.'],
      ['Anamnese pelo link', 'A cliente pode preencher a ficha sozinha pelo link de agendamento. As respostas entram na ficha dela.'],
      ['Filtros', 'Use os filtros para achar aniversariantes do mês, clientes sumidas há mais de 60 dias, VIPs e quem costuma faltar.'],
      ['Bloquear uma cliente', 'Na ficha, toque em <b>Bloquear online</b> e escolha o motivo. Ela não consegue mais marcar sozinha pelo link e vê a mensagem para falar com o salão. Quem falta 3 vezes ou mais aparece no Início como sugestão.'],
      ['Desbloquear', 'Na ficha, toque em <b>Desbloquear</b> e diga o motivo. Tudo fica registrado no histórico da ficha.'],
      ['Exportar', '<b>Exportar</b> gera uma planilha com todas as clientes.'],
    ] },
  { id: 'whatsapp', icon: 'whatsapp', title: 'WhatsApp automático', module: 'whatsapp', go: '#/whatsapp',
    what: 'Mensagens que saem sozinhas e um menu que atende a cliente na hora.',
    steps: [
      ['Conectar', 'Em <b>WhatsApp → Conexão</b>, toque em Conectar e leia o QR code com o celular do salão (WhatsApp → Aparelhos conectados).'],
      ['Ligar as automações', 'Em <b>Automações</b>, ligue o que quiser: confirmação, lembrete na véspera e no dia, pós-atendimento com pesquisa, aniversário, retorno, aviso à profissional.'],
      ['Respostas 1 e 2', 'No lembrete, a cliente responde <b>1</b> para confirmar ou <b>2</b> para cancelar. A agenda atualiza sozinha e a vaga é liberada.'],
      ['Editar os textos', 'Em <b>Textos das mensagens</b>, escolha a mensagem e edite. Palavras entre chaves, como {nome} e {hora}, são trocadas automaticamente.'],
    ],
    tips: ['O envio é espaçado de propósito, para proteger o número de bloqueio.', 'Clientes que pedirem para não receber mensagens podem ser marcadas na ficha.'] },
  { id: 'menu', icon: 'bot', title: 'Menu automático do WhatsApp', module: 'waMenu', go: '#/whatsapp?tab=atendimento',
    what: 'Quando a cliente escreve, o robô responde na hora com opções de 1 a 5.',
    steps: [
      ['O que a cliente vê', '1 Serviços e preços (sempre atualizados com o cadastro), 2 Agendar (link), 3 Meus horários (ver ou cancelar), 4 Endereço e horário de funcionamento, 5 Falar com a equipe.'],
      ['Testar antes', 'Em <b>WhatsApp → Atendimento</b> tem um celular de teste. Escolha uma cliente e converse como se fosse ela. Nada é enviado de verdade.'],
      ['Quando pedem a equipe', 'Na opção 5, o salão recebe um aviso no WhatsApp e o robô fica em silêncio naquela conversa. A conversa aparece em <b>Conversas com a equipe</b>; quando terminar, toque em <b>Devolver ao robô</b>.'],
      ['Se você responder pelo celular', 'O robô percebe que alguém da equipe entrou na conversa e para de responder ali.'],
      ['Cancelamentos pelo menu', 'A cliente pode cancelar digitando "cancelar 1". Se tiver sinal pago ou faltar pouco para o horário, o robô chama a equipe em vez de cancelar.'],
    ] },
  { id: 'financeiro', icon: 'wallet', title: 'Financeiro e caixa', module: 'financeiro', go: '#/financeiro', perm: 'finance',
    what: 'Tudo que entra e sai do salão, mês a mês.',
    steps: [
      ['Resumo', 'Receitas, despesas, lucro e comparação com o mês anterior, por forma de pagamento e categoria.'],
      ['Lançar', 'Use <b>+ Receita</b> e <b>− Despesa</b> para o que não veio da agenda (compra de produtos, aluguel, uma venda avulsa).'],
      ['Lançamentos automáticos', 'Atendimentos, sinais, pacotes e comissões entram sozinhos. Eles têm um cadeado: o valor só muda pela origem, para o caixa nunca ficar diferente da agenda.'],
      ['Conferência', 'A aba <b>Conferência</b> confere sozinha se tudo bate: atendimento sem pagamento, sinal sem decisão, valores divergentes, estoque negativo. Resolva cada item com um toque.'],
    ] },
  { id: 'caixa', icon: 'cash', title: 'Caixa do dia', module: 'financeiro', go: '#/caixa', perm: ['checkout', 'finance'],
    what: 'Cada pessoa que recebe tem o próprio caixa. No fim do dia ela fecha o dela, a administradora confere e só então fecha o dia.',
    steps: [
      ['Abrir o caixa', 'Em <b>Caixa do dia</b>, toque em <b>Abrir meu caixa</b> e informe o troco que está na gaveta. Se esquecer, ele abre sozinho com troco R$ 0,00 no primeiro recebimento.'],
      ['Durante o dia', '<b>+ Suprimento</b> quando colocar dinheiro na gaveta, <b>− Sangria</b> quando tirar (sempre com o motivo) e <b>Entregar dinheiro</b> quando passar o dinheiro para a dona.'],
      ['Fechar o meu caixa', 'Conte a gaveta e informe quanto tem em cada forma de pagamento. O sistema mostra o esperado e a diferença. Se der diferença, escreva uma observação.'],
      ['Conferir (administradora)', 'Em <b>Caixas da equipe</b>, toque em <b>Conferir</b>: aparecem cada lançamento, as sangrias e a contagem. Confirme, ou devolva para a pessoa corrigir.'],
      ['Fechar o dia', 'Depois de todos conferidos, toque em <b>Fechar o dia</b>. Dia fechado trava os lançamentos daquela data. Só a administradora reabre, e o motivo fica registrado.'],
      ['Histórico', 'Embaixo ficam as diferenças dos últimos 60 dias, por pessoa.'],
    ] },
  { id: 'comprovantes', icon: 'pix', title: 'Comprovantes de Pix pelo WhatsApp', module: 'pix', go: '#/inicio', perm: 'finance',
    what: 'Quando a cliente manda a foto ou o PDF do Pix do sinal no WhatsApp, o comprovante chega no painel para você aprovar. Nada é confirmado sozinho.',
    steps: [
      ['Aviso', 'No <b>Início</b> aparece "Comprovantes para conferir" e você recebe um aviso no WhatsApp do salão.'],
      ['Conferir', 'Abra o app do banco e veja se entrou o valor esperado, que aparece ao lado do comprovante.'],
      ['Aprovar', 'Se caiu, toque em <b>Pix caiu, aprovar</b>: o horário é confirmado, o sinal entra no caixa e a cliente recebe a confirmação.'],
      ['Recusar', 'Se não caiu, toque em <b>Recusar</b> e escolha o motivo. A cliente é avisada para conferir e mandar de novo, e o horário fica reservado até o prazo do sinal.'],
    ], tips: ['Com Mercado Pago a confirmação é automática; o comprovante manual serve para Pix direto na chave do salão.'] },
  { id: 'contas', icon: 'clock', title: 'Contas a pagar e a receber', module: 'financeiro', go: '#/financeiro?tab=pagar', perm: 'finance',
    what: 'Vencimentos, contas fixas, parcelas e avisos antes de vencer.',
    steps: [
      ['Nova conta', 'Em <b>Financeiro → A pagar</b>, toque em <b>+ Conta a pagar</b>. Informe descrição, valor, vencimento e fornecedor.'],
      ['Conta fixa (todo mês)', 'Em "Repetir", escolha <b>Todo mês</b>. O sistema lança sozinho no mesmo dia de cada mês (aluguel, luz, internet, contador). Gerencie em <b>Contas fixas</b>.', 'contas'],
      ['Valor que muda (luz, água)', 'Abra o lançamento do mês e ajuste o valor só daquele mês. Para mudar todos os meses, edite a conta fixa.', 'contas'],
      ['Parcelado', 'Em "Repetir", escolha <b>Parcelado</b> e o número de parcelas. Os centavos são acertados na última.', 'contas'],
      ['Dar baixa', 'Toque em <b>Pago</b> (ou <b>Recebido</b>) na linha. Atrasadas ficam em vermelho e o Início avisa contas que vencem nos próximos 3 dias.'],
      ['Previsão de caixa', 'A aba <b>Previsão de caixa</b> mostra quanto deve entrar e sair nos próximos 3 meses, somando agenda marcada, contas a receber, contas a pagar e fixas.', 'contas'],
    ] },
  { id: 'comissoes', icon: 'percent', title: 'Comissões e vales', module: 'comissoes', go: '#/comissoes',
    what: 'Quanto cada profissional tem a receber, com fechamento e extrato.',
    steps: [
      ['Ver o período', 'Escolha semana, quinzena ou mês. Cada profissional mostra atendimentos, serviços, produtos e o total.'],
      ['Vale (adiantamento)', 'Toque em <b>Registrar vale</b>. Ele é descontado no próximo fechamento.'],
      ['Fechar', 'Toque em <b>Pagar</b> na profissional, confira, acrescente um ajuste se precisar e confirme. A despesa entra no caixa e o extrato abre pronto para imprimir ou mandar.'],
      ['Desfazer', 'Abra o extrato → <b>Desfazer fechamento</b>. Tudo volta a ficar em aberto.'],
    ] },
  { id: 'pacotes', icon: 'gift', title: 'Pacotes', module: 'pacotes', go: '#/pacotes',
    what: 'Venda de várias sessões de um serviço com controle do que já foi usado.',
    steps: [
      ['Vender', 'Toque em <b>Vender pacote</b>, escolha cliente, serviço, número de sessões, preço e se já recebeu.'],
      ['Agendar sessão', 'No pacote, toque em <b>Agendar</b>. O horário já sai ligado ao pacote e não cobra de novo.'],
      ['Cancelar', 'O sistema calcula as sessões usadas e sugere a devolução do restante, lançando no caixa.'],
    ] },
  { id: 'fidelidade', icon: 'gift', title: 'Cashback (fidelidade)', module: 'fidelidade', go: '#/config?tab=fidelidade', perm: ['settings', 'checkout'],
    what: 'A cliente ganha uma parte do que gastou para usar na próxima visita. É um desconto do salão: a comissão da profissional continua sobre o valor cheio.',
    steps: [
      ['Ligar', 'Em <b>Configurações → Fidelidade e vales</b>, ligue o cashback e escolha a porcentagem (ex.: 5%), em quantos dias o saldo vence, se vale também para produtos e quanto da conta pode ser paga com cashback.'],
      ['Ganhar', 'Ao finalizar o atendimento, o cashback entra sozinho no saldo da cliente e aparece no recibo.'],
      ['Usar', 'Na próxima vez, o saldo aparece no horário dela e já vem marcado para usar no fechamento.'],
      ['Ver o saldo', 'Na ficha da cliente aparece o saldo, quanto vence e quando.'],
    ], tips: ['Desfazer uma finalização devolve o cashback usado e tira o ganho.'] },
  { id: 'vales', icon: 'gift', title: 'Vale-presente', module: 'vales', go: '#/vales', perm: ['checkout', 'finance'],
    what: 'Vales com código para dar de presente, vendidos no balcão ou pelo link, com saldo controlado.',
    steps: [
      ['Vender no balcão', 'Em <b>Vales-presente</b>, toque em <b>Vender vale</b>: valor, quem compra, para quem é e a forma de pagamento. O dinheiro entra no caixa na hora e o código sai pronto para mandar no WhatsApp.'],
      ['Vender pelo link', 'Em <b>Configurações → Fidelidade e vales</b>, ligue a venda online e escolha os valores. A cliente escolhe o valor, paga o Pix e manda o comprovante.'],
      ['Confirmar o Pix', 'Vales pelo link ficam <b>Aguardando</b>. Confira no banco, toque em <b>Confirmar Pix</b> e depois em <b>Pagamento recebido</b>. Só então o vale vale e quem comprou recebe o código.'],
      ['Usar', 'No fechamento do atendimento, digite o código. O que sobrar fica no vale para a próxima.'],
      ['Cancelar', 'Abra o vale → <b>Cancelar vale</b>. Se já foi pago, a devolução entra no caixa.'],
    ], tips: ['O vale entra no caixa quando é vendido. Usar o vale não conta como receita de novo.'] },
  { id: 'metas', icon: 'target', title: 'Metas da equipe', module: 'metas', go: '#/inicio?goals=1',
    what: 'Meta de faturamento do mês para o salão e para cada profissional, com o quanto falta por dia.',
    steps: [
      ['Definir', 'No <b>Início</b>, no cartão de metas, toque em <b>Definir</b> (ou <b>Editar</b>). Dá para copiar as do mês anterior.'],
      ['Acompanhar', 'A barra enche conforme os atendimentos são finalizados. Embaixo aparece quanto falta e quanto precisa por dia útil.'],
      ['Profissional', 'Cada profissional vê só a própria meta no Início dela.'],
    ] },
  { id: 'espera', icon: 'hourglass', title: 'Lista de espera', module: 'espera', go: '#/espera',
    what: 'Quem quer um horário que não tinha, avisada quando abrir vaga.',
    steps: [
      ['Adicionar', 'Toque em <b>Adicionar</b> ou deixe a cliente entrar sozinha pelo link de agendamento.'],
      ['Aviso automático', 'Quando um horário compatível é cancelado, as primeiras da fila recebem mensagem no WhatsApp.'],
      ['Avisar na mão', 'Toque em <b>Avisar</b> para mandar a mensagem agora.'],
    ] },
  { id: 'estoque', icon: 'box', title: 'Estoque e produtos', module: 'estoque', go: '#/estoque',
    what: 'Controle de produtos de uso e de venda, com alerta de estoque baixo.',
    steps: [
      ['Cadastrar', 'Toque em <b>Novo produto</b>: nome, embalagem e conteúdo (ex.: frasco de 1000 ml), quantas tem, quando avisar, custo e preço de venda.'],
      ['Produto fracionado', 'Com o conteúdo da embalagem, cada serviço gasta só a parte que usa (ex.: 30 ml de tinta) e a tela mostra frascos fechados + o que sobra do aberto.'],
      ['Entrada e saída', 'Use <b>+</b> (compra) e <b>−</b> (uso ou perda) na linha do produto. Cada movimento fica no histórico do produto.'],
      ['Vender produto', 'Toque em <b>Vender produto</b> para uma venda sem atendimento: produtos, quem vendeu (comissão), desconto e pagamento com troco ou cartão. Entra no caixa e baixa o estoque.'],
      ['Venda no atendimento', 'Produtos vendidos no fechamento do atendimento também baixam sozinhos.'],
    ] },
  { id: 'equipe', icon: 'team', title: 'Equipe e acessos', go: '#/equipe', perm: 'team',
    what: 'Profissionais, horários de trabalho, folgas, comissões e quem pode ver o quê.',
    steps: [
      ['Cadastrar', 'Toque em <b>Nova profissional</b>: nome, foto, cor na agenda, serviços que faz e comissão (padrão ou por serviço).'],
      ['Horários e folgas', 'Em <b>Horários</b>, defina os dias da semana e acrescente exceções (folga, curso, horário diferente).'],
      ['Acesso', 'Em <b>Acesso</b>, crie o login e escolha as permissões. Por padrão a profissional vê só a própria agenda e as próprias comissões.', 'equipe'],
      ['Trabalhos (galeria)', 'Toque em <b>Trabalhos</b> na profissional para colocar fotos dos trabalhos dela (até 30). Elas aparecem na página de agendamento. As fotos são comprimidas no celular e não custam nada.', 'galeria'],
      ['Google Agenda', 'Toque em <b>Google Agenda</b> e siga os passos: compartilhar a agenda dela com o e-mail do robô e colar o ID. Os horários passam a aparecer no Google Agenda do celular dela em até 1 minuto.', 'gcal'],
      ['Unidade', 'Com várias unidades, escolha no cadastro em qual unidade a profissional atende.', 'unidades'],
      ['Saída da equipe', 'Desative a profissional e bloqueie o acesso. O histórico continua nos relatórios.'],
    ] },
  { id: 'servicos', icon: 'scissors', title: 'Serviços e preços', go: '#/servicos', perm: 'catalog',
    what: 'O catálogo que aparece no agendamento online e no menu do WhatsApp.',
    steps: [
      ['Cadastrar', 'Toque em <b>Novo serviço</b>: nome, categoria, preço, duração e quem faz. Marque "a partir de" quando o valor varia.'],
      ['Retorno ideal', 'Informe em quantos dias a cliente deve voltar (ex.: 30). O sistema convida para a manutenção no momento certo.'],
      ['Sem sinal', 'Marque "Não cobrar sinal" em serviços rápidos.'],
    ] },
  { id: 'relatorios', icon: 'chart', title: 'Relatórios e avaliações', module: 'relatorios', go: '#/relatorios',
    what: 'Faturamento, serviços mais vendidos, desempenho da equipe, faltas e satisfação.',
    steps: [
      ['Período e profissional', 'Escolha o período e, se quiser, uma profissional.'],
      ['Satisfação', 'Notas da pesquisa pós-atendimento. Avaliações baixas aparecem em destaque; depois de conversar com a cliente, marque como tratada.'],
      ['Exportar', 'Gere uma planilha com os dados do período.'],
    ] },
  { id: 'config', icon: 'settings', title: 'Configurações, backup e plano', go: '#/config', perm: 'settings',
    what: 'Dados do salão e regras do sistema.',
    steps: [
      ['Dados do salão', 'Nome, WhatsApp, endereço, Instagram e link de avaliação no Google. Aparecem no agendamento online e nas mensagens.'],
      ['Ficha de anamnese', 'Acrescente, edite ou reordene as perguntas.'],
      ['Feriados', 'Datas em que o salão fecha somem do agendamento online.'],
      ['Backup', 'Baixe uma cópia de todos os dados quando quiser.'],
      ['Backup automático', 'Todo dia de madrugada o servidor guarda uma cópia, e as dos últimos 30 dias ficam disponíveis. Em <b>Backup</b> dá para fazer um agora ou restaurar uma data (digitando RESTAURAR para confirmar). Antes de restaurar, o sistema guarda uma cópia do estado atual.', 'backup'],
      ['Notificações no celular', 'Em <b>Minha conta</b>, ligue <b>Notificações neste aparelho</b> e escolha os avisos: novo agendamento online, cancelamento e comprovante de Pix. No iPhone, primeiro adicione o app à tela de início.', 'push'],
      ['Meus trabalhos e Google Agenda', 'A profissional coloca as fotos dela e liga o Google Agenda em <b>Minha conta</b>.', 'galeria'],
      ['Unidades', 'Na aba <b>Unidades</b>, cadastre as filiais. Com duas ou mais, a cliente escolhe a unidade no agendamento online.', 'unidades'],
      ['Plano', 'Veja o que está incluído no seu plano.'],
    ] },
];

const FAQ = [
  ['A cliente diz que não recebeu a mensagem. O que fazer?', 'Veja em <b>WhatsApp → Histórico</b> se a mensagem saiu ou deu erro. "Número sem WhatsApp" quer dizer que o número da ficha está errado. Se o WhatsApp estiver desconectado, o Início avisa em vermelho.'],
  ['Marquei o atendimento errado como finalizado.', 'Abra o horário → <b>Desfazer finalização</b>. Caixa, estoque e comissão voltam ao que eram.'],
  ['A cliente cancelou e já tinha pagado o sinal.', 'O sistema pergunta se você retém ou devolve. Se escolheu "decidir depois", a pendência fica no Início e em Financeiro → Conferência.'],
  ['Como faço a cliente remarcar sem perder o sinal?', 'Abra o horário → <b>Reagendar</b>. O sinal vai junto para o novo horário automaticamente.'],
  ['Uma cliente pediu para falar com alguém pelo WhatsApp.', 'Ela aparece em <b>WhatsApp → Atendimento → Conversas com a equipe</b> e o salão recebe um aviso. Responda pelo celular; quando terminar, toque em <b>Devolver ao robô</b>.'],
  ['Quero mudar o preço de um serviço.', 'Em <b>Serviços</b>, abra o serviço e altere. O agendamento online e o menu do WhatsApp atualizam na hora.'],
  ['A conta de luz veio diferente este mês.', 'Abra o lançamento do mês em Financeiro → A pagar e ajuste só aquele valor.'],
  ['Como vejo quanto vou ter em caixa no mês que vem?', 'Em <b>Financeiro → Previsão de caixa</b>.'],
  ['Uma profissional saiu do salão.', 'Em <b>Equipe</b>, desative a profissional e bloqueie o acesso dela. O histórico fica guardado.'],
  ['Funciona no celular?', 'Sim. No celular, toque em "Adicionar à tela inicial" para abrir como um aplicativo.'],
  ['Perdi a senha.', 'Na tela de entrada, toque em "Esqueci minha senha" para receber um e-mail de troca.'],
  ['A cliente quer marcar o mesmo horário toda semana.', 'No novo agendamento, use <b>Repetir</b>. Para parar, cancele um horário e marque "Cancelar também os próximos".'],
  ['Apaguei algo sem querer.', 'Em <b>Configurações → Backup</b>, restaure o backup automático do dia anterior. O estado atual é guardado antes, então dá para voltar atrás.'],
  ['Não chega notificação no iPhone.', 'No iPhone, as notificações só funcionam com o app adicionado à tela de início (Compartilhar → Adicionar à Tela de Início). Depois abra pelo ícone e ative em Minha conta.'],
  ['Uma cliente que falta muito continua marcando.', 'Abra a ficha e toque em <b>Bloquear online</b>. Ela passa a ver a mensagem para falar com o salão.'],
  ['Os dados estão seguros?', 'Ficam no Google (Firebase), com acesso só para quem tem login e permissões por pessoa. Você pode baixar um backup a qualquer momento em Configurações.'],
];

export function setupSteps(app) {
  const s = S.salon || {};
  const list = [
    ['Dados do salão (nome, WhatsApp e endereço)', !!(s.phone && s.address), '#/config'],
    ['Serviços com preço e duração', S.services.filter((x) => x.active !== false).length >= 3, '#/servicos'],
    ['Horários de trabalho da equipe', S.pros.some((p) => p.hours), '#/equipe'],
    ...(app.has('whatsapp') && app.can('whatsapp') ? [['WhatsApp conectado', S.waStatus?.state === 'open', '#/whatsapp']] : []),
    ...(app.has('whatsapp') && app.can('whatsapp') ? [['Mensagens automáticas ligadas', !!S.salon.wa?.enabled, '#/whatsapp?tab=automacoes']] : []),
    ...(app.has('pix') && app.can('settings') ? [['Sinal via Pix configurado (opcional)', (s.deposit?.mode || 'off') !== 'off', '#/config?tab=sinal']] : []),
    ...(app.has('metas') && app.can('team') ? [['Metas do mês definidas', !!(S.goals || []).find((g) => g.id === today().slice(0, 7) && (g.salon || Object.keys(g.pros || {}).length)), '#/inicio?goals=1']] : []),
    ...(app.has('fidelidade') && app.can('settings') ? [['Cashback ligado (opcional)', !!S.salon.loyalty?.on, '#/config?tab=fidelidade']] : []),
    ...(app.has('online') ? [['Link de agendamento na bio do Instagram', !!localStorage.getItem('jz_link_copied'), null, 'copy']] : []),
  ];
  return list;
}

const hl = (html, q) => {
  if (!q) return html;
  const words = norm(q).split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return html;
  return html.replace(/(^|>)([^<]+)(?=<|$)/g, (m, a, txt) => a + txt.replace(new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi'), '<mark>$1</mark>'));
};

function tourCard(app) {
  const chs = tourChapters(app); const p = tourProgress(app);
  const done = chs.filter((c) => c.done).length; const total = fullTourSecs(app);
  const at = p.at && chs.find((c) => c.id === p.at.chapter);
  return `<section class="card card-pad man-tours" id="man-tours">
    <div class="row between wrap" style="gap:10px"><div><h3 class="row" style="gap:8px;margin:0">${icon('play', 20)} Tour rápido</h3>
      <p class="small muted" style="margin:4px 0 0">O essencial do seu dia a dia em <b>cerca de ${fmtMin(quickSecs(app))}</b>. Nada é salvo durante o tour.</p></div>
      <div class="row wrap man-tour-b"><button class="btn btn-primary" id="man-quick">${icon('play', 16)} Fazer o tour rápido</button></div></div>
    <h4 class="mt" style="margin-bottom:4px">Explicação de cada tela</h4>
    <p class="small muted" style="margin:0 0 8px">Toque numa tela para ver tudo dela, com as janelas abertas. É o mesmo que o botão <b>?</b> no alto de cada tela. ${done ? `<b>${done} de ${chs.length}</b> já vistas.` : ''}</p>
    <div class="man-prog"><div style="width:${(done / chs.length) * 100}%"></div></div>
    <div class="man-chs">${chs.map((c, i) => `<button type="button" class="man-chb ${c.done ? 'done' : ''}" data-ch="${c.id}" title="Ver a explicação desta tela"><span class="man-chi">${c.done ? icon('check', 16) : i + 1}</span><span class="grow"><b>${esc(c.title)}</b><span class="tiny muted">${c.steps.length} passos · ${fmtMin(c.secs)}</span></span>${icon('chevR', 14)}</button>`).join('')}</div>
    <p class="tiny muted mt-s">Quer ver tudo de uma vez? ${at ? `<button type="button" class="link-btn" id="man-resume">Continuar o tour completo (${esc(at.title)})</button> ou ` : ''}<button type="button" class="link-btn" id="man-tour">fazer o tour completo</button> (cerca de ${fmtMin(total)}).</p>
  </section>`;
}

export default {
  id: 'ajuda', title: 'Manual', icon: 'book',
  render(el, app) {
    const ok = (c) => (!c.module || app.has(c.module)) && (!c.perm || [].concat(c.perm).some((k) => app.can(k)));
    const chapters = CH.filter(ok).map((c) => ({ ...c, steps: c.steps.filter(([, , m]) => !m || app.has(m)) }));
    const q = norm(st.q.trim());
    const match = (txt) => !q || q.split(/\s+/).every((w) => norm(txt.replace(/<[^>]+>/g, '')).includes(w));
    const shown = chapters.map((c) => {
      const all = `${c.title} ${c.what} ${c.steps.map((s) => s.join(' ')).join(' ')} ${(c.tips || []).join(' ')}`;
      if (!q) return c;
      if (!match(all)) return null;
      const steps = match(`${c.title} ${c.what}`) ? c.steps : c.steps.filter((s) => match(s.join(' ')));
      return { ...c, steps: steps.length ? steps : c.steps };
    }).filter(Boolean);
    const faq = FAQ.filter(([a, b]) => match(`${a} ${b}`));
    const setup = setupSteps(app); const done = setup.filter((x) => x[1]).length;
    el.innerHTML = `<div class="man">
      <div class="man-hero card">
        <div class="grow"><h2>${icon('book', 22)} Manual do ${esc(S.salon.name || 'salão')}</h2><p class="muted">Tudo o que dá para fazer no sistema, explicado passo a passo. Use a busca ou escolha um assunto.</p>
          <div class="man-search">${icon('search', 18)}<input id="man-q" type="search" placeholder="Buscar: sinal, comissão, cancelar, conta fixa…" value="${esc(st.q)}" autocomplete="off"></div></div>
      </div>
      ${!q ? tourCard(app) : ''}
      ${!q ? `<div class="card card-pad man-setup"><div class="row" style="justify-content:space-between"><b>${icon('sparkle')} Primeiros passos</b><span class="small muted">${done} de ${setup.length} feitos</span></div>
        <div class="man-prog"><div style="width:${(done / setup.length) * 100}%"></div></div>
        <div class="man-checks">${setup.map(([t, d, href, act]) => `<${href ? `a href="${href}"` : `button type="button" data-act="${act}"`} class="man-check ${d ? 'done' : ''}">${icon(d ? 'check' : 'chevR', 16)}<span>${esc(t)}</span></${href ? 'a' : 'button'}>`).join('')}</div></div>` : ''}
      <div class="man-body">
        <nav class="man-idx card">${shown.map((c) => `<a href="#man-${c.id}" data-jump="${c.id}">${icon(c.icon, 16)} ${esc(c.title)}</a>`).join('')}${faq.length ? `<a href="#man-faq" data-jump="faq">${icon('help', 16)} Perguntas frequentes</a>` : ''}</nav>
        <div class="man-main">
          ${!shown.length && !faq.length ? `<div class="card card-pad center muted">Nada encontrado para "${esc(st.q)}". Tente outra palavra.</div>` : ''}
          ${shown.map((c) => `<section class="card man-ch" id="man-${c.id}">
            <div class="card-h"><h3>${icon(c.icon)} ${hl(esc(c.title), st.q)}</h3>${c.go ? `<a class="btn btn-soft btn-sm" href="${c.go}">Ir para a tela ${icon('chevR', 14)}</a>` : ''}</div>
            <div class="card-b"><p class="muted">${hl(c.what, st.q)}</p>
              <ol class="man-steps">${c.steps.map(([t, d]) => `<li><b>${hl(esc(t), st.q)}</b><span>${hl(d, st.q)}</span></li>`).join('')}</ol>
              ${(c.tips || []).length ? `<div class="man-tip">${icon('info', 16)}<div>${c.tips.map((t) => hl(esc(t), st.q)).join('<br>')}</div></div>` : ''}
            </div></section>`).join('')}
          ${faq.length ? `<section class="card man-ch" id="man-faq"><div class="card-h"><h3>${icon('help')} Perguntas frequentes</h3></div><div class="card-b">${faq.map(([a, b], i) => `<details class="man-faq" ${q ? 'open' : ''}><summary>${hl(esc(a), st.q)}</summary><p>${hl(b, st.q)}</p></details>`).join('')}</div></section>` : ''}
          <p class="small muted center mt">Não achou? Fale com o suporte.</p>
        </div>
      </div></div>`;
    const inp = el.querySelector('#man-q');
    inp.oninput = () => { st.q = inp.value; clearTimeout(st.t); st.t = setTimeout(() => app.refresh(), 200); };
    el.querySelector('#man-quick')?.addEventListener('click', () => quickTour(app));
    el.querySelector('#man-tour')?.addEventListener('click', () => panelTour(app));
    el.querySelector('#man-resume')?.addEventListener('click', () => panelTour(app, { resume: true }));
    el.querySelectorAll('[data-ch]').forEach((b) => b.onclick = () => screenTour(app, b.dataset.ch));
    el.querySelectorAll('[data-jump]').forEach((a) => a.onclick = (e) => { e.preventDefault(); document.getElementById(`man-${a.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    el.querySelector('[data-act="copy"]')?.addEventListener('click', () => { copyText(app.bookingUrl(), 'Link copiado! Cole na bio do Instagram.'); try { localStorage.setItem('jz_link_copied', '1'); } catch {} app.refresh(); });
  },
};
