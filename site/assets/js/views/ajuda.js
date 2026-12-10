import { S } from '../app.js';
import { icon } from '../ui.js';

export default {
  id: 'ajuda', title: 'Ajuda', icon: 'help',
  render(el, app) {
    el.innerHTML = `<div class="card card-pad help" style="max-width:860px">
      <h3>${icon('calendar')} Agenda</h3>
      <ul>
        <li><b>Dia</b> mostra uma coluna por profissional; <b>Semana</b> mostra os 7 dias de uma profissional; <b>Lista</b> é a melhor no celular.</li>
        <li>Clique num horário vazio para agendar ali. Áreas listradas são fora do expediente ou intervalo.</li>
        <li>Agendamentos tracejados ainda não foram confirmados. ${icon('link', 13)} = a cliente marcou pelo link online.</li>
        <li><b>Bloquear</b> fecha um período (almoço, curso, médico). Ele some do agendamento online. Para tirar, clique no bloqueio.</li>
        <li>Se você marcar em cima de outro horário, o sistema avisa e salva como encaixe (lado a lado).</li>
      </ul>
      <h3>${icon('dollar')} Finalizar atendimento</h3>
      <ul>
        <li>Abra o agendamento → <b>Finalizar e receber</b>. Ajuste valor/desconto, adicione produtos vendidos e escolha a forma de pagamento.</li>
        <li>Isso já lança no financeiro, calcula a comissão da profissional e dá baixa no estoque.</li>
        <li>Se a cliente vai pagar depois, escolha <b>Fica pendente</b>. Aparece em Financeiro → A receber.</li>
      </ul>
      <h3>${icon('whatsapp')} WhatsApp automático</h3>
      <ul>
        <li>Em <b>WhatsApp → Conexão</b>, toque em Conectar e escaneie o QR code com o celular do salão (Aparelhos conectados).</li>
        <li>O sistema envia confirmação ao marcar, lembrete na véspera e lembrete no dia. A cliente responde <b>1</b> (confirma) ou <b>2</b> (cancela) e a agenda atualiza sozinha.</li>
        <li>Os textos são editáveis em <b>Textos das mensagens</b>. Palavras entre chaves, como {nome} e {hora}, são trocadas automaticamente.</li>
        <li>Campanhas servem para chamar de volta clientes sumidas ou mandar parabéns. O envio é lento de propósito, para proteger o número.</li>
      </ul>
      <h3>${icon('team')} Equipe e permissões</h3>
      <ul>
        <li>Cada profissional tem cor, horários, folgas, serviços que faz e comissão (padrão ou por serviço).</li>
        <li>Em <b>Acesso</b> você cria o login dela e escolhe o que pode ver. Por padrão ela vê só a própria agenda e comissões, sem o financeiro do salão.</li>
        <li>Para alguém sair da equipe: desative a profissional e bloqueie o acesso. O histórico continua nos relatórios.</li>
      </ul>
      <h3>${icon('percent')} Comissões</h3>
      <ul><li>Escolha o período (quinzena, mês) e toque em <b>Pagar</b>. Os atendimentos ficam marcados como pagos e a despesa entra no financeiro. O extrato pode ser impresso.</li></ul>
      <h3>${icon('gift')} Pacotes</h3>
      <ul><li>Venda N sessões de um serviço. Ao agendar uma sessão, o sistema mostra quantas restam e não cobra de novo.</li></ul>
      <h3>${icon('link')} Agendamento online</h3>
      <ul><li>Copie o link em Início ou Configurações e coloque na bio do Instagram. A cliente escolhe serviço, profissional, dia e horário, e pode ver/cancelar pelo próprio telefone.</li></ul>
      <h3>${icon('download')} Backup</h3>
      <ul><li>Configurações → Backup → Baixar. Faça uma vez por mês e guarde no Google Drive.</li></ul>
      <p class="small muted mt">Sistema desenvolvido por RSN Tecnologia.${S.demo ? ' Você está no modo demonstração.' : ''}</p>
    </div>`;
  },
};
