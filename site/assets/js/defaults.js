import { MENU_TEMPLATES } from './wa-menu.js';
// Valores padrão: configurações do salão, modelos de mensagem e permissões

export const PERMS = [
  ['agendaAll', 'Ver a agenda de toda a equipe'],
  ['agendaEdit', 'Criar e editar agendamentos'],
  ['checkout', 'Finalizar atendimentos e receber pagamentos'],
  ['clients', 'Ver e editar clientes'],
  ['catalog', 'Gerenciar serviços e preços'],
  ['stock', 'Gerenciar estoque e produtos'],
  ['finance', 'Ver e lançar no financeiro'],
  ['reports', 'Ver relatórios do salão'],
  ['whatsapp', 'Usar o WhatsApp do salão'],
  ['team', 'Gerenciar equipe e comissões'],
  ['settings', 'Alterar configurações'],
];

export const ROLES = {
  admin: { label: 'Administradora', perms: Object.fromEntries(PERMS.map(([k]) => [k, true])) },
  recepcao: {
    label: 'Recepção',
    perms: { agendaAll: true, agendaEdit: true, checkout: true, clients: true, catalog: false, stock: false, finance: false, reports: false, whatsapp: true, team: false, settings: false },
  },
  profissional: {
    label: 'Profissional',
    perms: { agendaAll: false, agendaEdit: true, checkout: false, clients: true, catalog: false, stock: false, finance: false, reports: false, whatsapp: false, team: false, settings: false },
  },
};

export const TEMPLATES = {
  confirm: {
    label: 'Confirmação do agendamento',
    help: 'Enviada assim que o horário é marcado (online ou pelo painel).',
    text: 'Olá, {nome}! 💕\nSeu horário no *{salao}* está agendado:\n\n📅 {dia_semana}, {data} às {hora}\n✨ {servico} com {profissional}\n\nVer ou cancelar: {link_horario}\nSe precisar remarcar, é só responder esta mensagem. Até lá!',
  },
  reminder24: {
    label: 'Lembrete do dia anterior',
    help: 'Enviado na véspera. A cliente pode responder 1 (confirmar) ou 2 (cancelar).',
    text: 'Oi, {nome}! Passando para lembrar do seu horário *amanhã, {data} às {hora}* — {servico} com {profissional}.\n\nResponda *1* para confirmar ou *2* para cancelar. 💗',
  },
  reminder2h: {
    label: 'Lembrete no dia',
    help: 'Enviado algumas horas antes do atendimento.',
    text: '{nome}, seu horário é hoje às *{hora}* com {profissional}. Estamos te esperando! 💕\n📍 {endereco}',
  },
  cancel: {
    label: 'Aviso de cancelamento',
    help: 'Enviado quando o salão cancela um horário.',
    text: 'Olá, {nome}. Seu horário de {data} às {hora} ({servico}) foi cancelado.\nPara escolher um novo horário: {link}',
  },
  replyConfirmed: {
    label: 'Resposta: cliente confirmou',
    help: 'Resposta automática quando a cliente responde 1.',
    text: 'Perfeito, {nome}! Presença confirmada para {data} às {hora}. Até lá! 💕',
  },
  replyCancelled: {
    label: 'Resposta: cliente cancelou',
    help: 'Resposta automática quando a cliente responde 2.',
    text: 'Tudo bem, {nome}. Cancelamos seu horário de {data} às {hora}.\nQuando quiser remarcar: {link}',
  },
  afterVisit: {
    label: 'Pós-atendimento',
    help: 'Enviada algumas horas depois do atendimento concluído. Com a pesquisa ligada, a resposta de 1 a 5 vira avaliação.',
    text: 'Obrigada pela visita, {nome}! 💕\nEsperamos que tenha amado o resultado com {profissional}.\n\nDe *1 a 5*, que nota você dá para o seu atendimento? Responda só com o número. ⭐',
  },
  birthday: {
    label: 'Aniversário',
    help: 'Enviada às 9h no dia do aniversário da cliente.',
    text: 'Feliz aniversário, {nome}! 🎉🎂\nA equipe {salao} deseja um dia lindo pra você. Que tal se presentear com um horário? {link}',
  },
  surveyThanks: {
    label: 'Pesquisa: agradecimento',
    help: 'Resposta quando a cliente dá nota de 1 a 3.',
    text: 'Obrigada pela sinceridade, {nome}. 💗 Vamos conversar com a equipe para melhorar. Se quiser contar mais, é só responder aqui.',
  },
  surveyThanksHigh: {
    label: 'Pesquisa: nota alta',
    help: 'Resposta quando a cliente dá nota 4 ou 5. Use {link_avaliacao} para pedir avaliação no Google.',
    text: 'Que alegria, {nome}! 🥰 Obrigada pela nota {nota}.\nSe puder, deixe sua avaliação no Google, ajuda muito o nosso salão: {link_avaliacao}',
  },
  returnReminder: {
    label: 'Lembrete de retorno',
    help: 'Enviada quando passa o prazo de retorno do serviço (ex.: 30 dias) e a cliente não tem horário marcado.',
    text: 'Oi, {nome}! 💕 Já faz {dias} dias desde seu {servico} com {profissional}. Que tal agendar a manutenção?\n{link}',
  },
  waitlistSlot: {
    label: 'Lista de espera: vaga aberta',
    help: 'Enviada para quem está na lista de espera quando abre um horário compatível.',
    text: 'Oi, {nome}! ✨ Abriu um horário para *{servico}*: {dia_semana}, {data} às {hora} com {profissional}.\nQuem agendar primeiro garante: {link}',
  },
  depositRequest: {
    label: 'Sinal: pedido de pagamento',
    help: 'Enviada quando o horário precisa de sinal via Pix. {pix} é o código copia e cola.',
    text: 'Oi, {nome}! Para garantir seu horário de {data} às {hora} ({servico}), faça o Pix do sinal de *{valor_sinal}* em até {prazo} minutos.\n\nPix copia e cola:\n{pix}\n\nDepois, mande a foto do comprovante aqui. 💕',
  },
  depositExpired: {
    label: 'Sinal: prazo encerrado',
    help: 'Enviada quando o sinal não é pago a tempo e o horário é liberado.',
    text: 'Oi, {nome}. Como o sinal não foi identificado, liberamos o horário de {data} às {hora}. Se ainda quiser, é só agendar de novo: {link}',
  },
  staffNew: {
    label: 'Aviso à profissional: novo horário',
    help: 'Enviado ao WhatsApp da profissional quando entra um horário online.',
    text: '📌 Novo agendamento online\n{nome_completo} — {servico}\n{dia_semana}, {data} às {hora}',
  },
  menuWelcome: {
    label: 'Menu automático: boas-vindas',
    help: 'Resposta quando a cliente manda "oi", "bom dia" ou qualquer mensagem. Mantenha as opções de 1 a 5.',
    text: MENU_TEMPLATES.menuWelcome,
  },
  menuBook: {
    label: 'Menu automático: agendar (opção 2)',
    help: 'Use {link} para o link de agendamento.',
    text: MENU_TEMPLATES.menuBook,
  },
  menuHuman: {
    label: 'Menu automático: falar com a equipe',
    help: 'Resposta da opção 5 dentro do horário de atendimento. O robô fica em silêncio nessa conversa.',
    text: MENU_TEMPLATES.menuHuman,
  },
  menuHumanClosed: {
    label: 'Menu automático: equipe fora do horário',
    help: 'Resposta da opção 5 com o salão fechado. {abre} vira, por exemplo, "amanhã a partir das 09:00".',
    text: MENU_TEMPLATES.menuHumanClosed,
  },
  menuUnknown: {
    label: 'Menu automático: não entendeu',
    help: 'Quando a cliente escreve algo fora das opções logo depois do menu (no máximo uma vez a cada 10 minutos).',
    text: MENU_TEMPLATES.menuUnknown,
  },
  menuAlertSalon: {
    label: 'Aviso ao salão: cliente pediu atendimento',
    help: 'Vai para o WhatsApp do salão (Configurações → telefone). {telefone_cliente} e {horas} são preenchidos sozinhos.',
    text: MENU_TEMPLATES.menuAlertSalon,
  },
  staffCancel: {
    label: 'Aviso à profissional: cancelamento',
    help: 'Enviado ao WhatsApp da profissional quando a cliente cancela.',
    text: '❌ Cancelado pela cliente\n{nome_completo} — {servico}\n{data} às {hora}',
  },
};

export const DEFAULT_SALON = {
  name: 'July Zanin',
  tagline: 'Studio de Beleza',
  phone: '',
  address: '',
  instagram: '',
  about: 'Agende seu horário em poucos cliques. 💕',
  publicBookingOn: true,
  autoConfirm: true,
  bookingStep: 30,
  minAdvanceMin: 120,
  maxDaysAhead: 60,
  cancelMinHours: 4,
  allowAnyPro: true,
  closedDates: [],
  googleReviewUrl: '',
  deposit: {
    mode: 'off', // off | manual | mercadopago
    type: 'percent', // percent | fixed
    value: 30,
    minPrice: 0,
    holdMinutes: 30,
    pixKey: '',
    pixName: '',
    pixCity: '',
    policy: 'O sinal é descontado do valor final. Em cancelamentos com menos de 24h ou faltas, o sinal não é devolvido.',
  },
  anamnesis: [
    { id: 'alergia', q: 'Tem alergia a algum produto, cosmético ou medicamento?', type: 'yesno', detail: true },
    { id: 'gestante', q: 'Está gestante ou amamentando?', type: 'yesno' },
    { id: 'quimica', q: 'Fez alguma química nos últimos 6 meses (progressiva, coloração, descoloração, alisamento)?', type: 'yesno', detail: true },
    { id: 'couro', q: 'Tem sensibilidade, feridas ou problemas no couro cabeludo ou na pele?', type: 'yesno', detail: true },
    { id: 'medic', q: 'Usa algum medicamento contínuo?', type: 'yesno', detail: true },
    { id: 'unhas', q: 'Tem micose, unha encravada ou sensibilidade nas unhas?', type: 'yesno', detail: true },
    { id: 'cirurgia', q: 'Fez cirurgia ou procedimento estético recente?', type: 'yesno', detail: true },
    { id: 'obs', q: 'Algo mais que a profissional deva saber?', type: 'text' },
  ],
  bookingNotice: 'Chegue com 10 minutos de antecedência. Atrasos acima de 15 minutos podem precisar ser remarcados.',
  wa: {
    enabled: false,
    confirm: true,
    reminder24: true,
    reminder2h: true,
    reminder2hHours: 2,
    cancel: true,
    replies: true,
    afterVisit: false,
    afterVisitHours: 3,
    survey: true,
    birthday: false,
    returnReminder: false,
    waitlist: true,
    deposit: true,
    staffNew: true,
    staffCancel: true,
    menu: true,
    menuHumanHours: 12,
    ai: false,
    templates: Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, v.text])),
  },
};

export const DEFAULT_HOURS = {
  0: { on: false, start: '09:00', end: '18:00' },
  1: { on: false, start: '09:00', end: '18:00' },
  2: { on: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  3: { on: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  4: { on: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  5: { on: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  6: { on: true, start: '08:00', end: '17:00' },
};

export const SERVICE_CATEGORIES = ['Cabelo', 'Coloração', 'Tratamentos', 'Unhas', 'Sobrancelhas e cílios', 'Maquiagem', 'Estética', 'Outros'];
export const EXPENSE_CATEGORIES = ['Aluguel', 'Produtos', 'Comissões', 'Devolução de sinal', 'Devolução de pacote', 'Devolução de vale', 'Salários', 'Contas (água/luz/internet)', 'Marketing', 'Impostos', 'Manutenção', 'Taxas de cartão', 'Outros'];
export const INCOME_CATEGORIES = ['Atendimento', 'Sinal', 'Venda de produto', 'Pacote', 'Gorjeta', 'Vale-presente', 'Outros'];
