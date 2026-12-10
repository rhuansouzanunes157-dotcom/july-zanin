# Sistema July Zanin — Guia de implantação

Feito pela RSN Tecnologia. Este pacote tem três partes:

| Pasta | O que é | Onde roda |
|---|---|---|
| `site/` | Painel (`index.html`) e página de agendamento (`agendar.html`) | GitHub Pages (grátis) |
| `firebase/` | Regras de segurança do banco | Console do Firebase |
| `servidor-whatsapp/` | Evolution API + robô de mensagens | VPS (Hostinger KVM 1) |

```
 Clientes ──► agendar.html ─┐                       ┌──► Evolution API ──► WhatsApp do salão
                            ├──► Firebase (banco) ◄──┤
 July/equipe ──► index.html ┘     tempo real         └──  Robô (VPS): confirmações, lembretes,
                                                          respostas 1/2, sinal Pix, lista de espera,
                                                          pesquisa, retorno, campanhas, QR code
```

A VPS **não fica exposta na internet**: o painel conversa com o robô através do Firebase. Só a porta SSH fica aberta.

---

## 0. Ver funcionando agora (modo demonstração)

Enquanto `site/assets/js/config.js` estiver com `apiKey: ''`, o sistema roda com dados de exemplo salvos só no navegador.

- Painel: entre como **July (administradora)**, **Recepção** ou **Ana (profissional)** para ver o que cada perfil enxerga.
- Abra `agendar.html` na mesma aba/navegador: o que você agendar lá aparece no painel na hora, e a "confirmação de WhatsApp" aparece em WhatsApp → Histórico.
- Para rodar no computador: dentro de `site/`, `npx serve` (ou suba direto no GitHub Pages). Abrir o arquivo com duplo clique não funciona (o navegador bloqueia módulos em `file://`).

---

## 1. Firebase (≈15 min)

1. [console.firebase.google.com](https://console.firebase.google.com) → **Adicionar projeto** (ex.: `july-zanin`). Analytics pode desligar.
2. **Firestore Database** → Criar banco → modo **produção** → local **southamerica-east1 (São Paulo)**.
3. **Authentication** → Começar → **E-mail/senha** → Ativar.
4. **Configurações do projeto** (engrenagem) → Seus apps → **Web** (`</>`) → registre → copie o objeto `firebaseConfig` e cole em `site/assets/js/config.js`.
5. **Firestore → Regras**: apague tudo, cole o conteúdo de `firebase/firestore.rules` → **Publicar**.
   > Ordem importa (igual na Duda): **primeiro as regras, depois o push do site.**
6. **Authentication → Users → Adicionar usuário**: e-mail e senha da July.
7. (Recomendado) **App Check** com reCAPTCHA Enterprise, como na Duda: crie a chave, cole em `appCheckSiteKey` no `config.js`, e só depois ative "Aplicar" (Enforce) no Firestore.
8. Domínio próprio: autorize em **Authentication → Settings → Authorized domains** e na chave do **reCAPTCHA Enterprise** (lição da Duda).

Não precisa de índices extras nem do plano pago (Blaze). Tudo cabe no plano grátis.

## 2. Publicar o site

1. Crie o repositório (ex.: `july-zanin`) e coloque o **conteúdo** da pasta `site/` na raiz.
2. GitHub Desktop → Commit to main → Push origin.
3. Repositório → Settings → Pages → Branch `main` / root.
4. Domínio próprio (opcional): Settings → Pages → Custom domain + DNS, e o passo 8 acima.
5. Se o domínio da página de agendamento for fixo, preencha `bookingUrl` em `config.js` (usado nas mensagens e no botão "copiar link").

## 3. Primeiro acesso

1. Abra o painel e entre com o login da July. Aparece a **Configuração inicial**: confirme o nome do salão e marque "eu também atendo".
2. **Serviços** → cadastre preço, duração, quem faz e produtos usados (baixa automática).
3. **Equipe** → cada profissional: cor, horários, intervalo, folgas, serviços, comissão (padrão ou por serviço) e WhatsApp.
4. **Equipe → Acesso** → cria o login dela (o sistema gera a senha provisória e o texto pronto para enviar). Perfis:
   - **Profissional**: só a própria agenda, clientes e comissões.
   - **Recepção**: agenda de todas, clientes, receber pagamentos e WhatsApp. Sem financeiro completo.
   - **Administradora**: tudo. Dá para ligar/desligar cada permissão individualmente.
5. **Configurações → Agendamento online**: antecedência mínima, até quantos dias, intervalo dos horários, prazo de cancelamento, confirmação automática.
6. Copie o link de agendamento e coloque na bio do Instagram.

## 4. Servidor do WhatsApp (VPS)

### 4.1 Contratar
Hostinger **KVM 1** (4 GB) com **Ubuntu 24.04**. Anote o IP e a senha root.

### 4.2 Chave do Firebase para o robô
Firebase → Configurações do projeto → **Contas de serviço** → **Gerar nova chave privada**. Renomeie o arquivo para `service-account.json`.
> Esse arquivo dá acesso total ao banco. Não envie por WhatsApp/e-mail nem coloque no GitHub.

### 4.3 Enviar e instalar
No PowerShell do Windows, na pasta onde estão os arquivos:

```powershell
scp servidor-whatsapp.zip service-account.json root@IP_DA_VPS:/root/
ssh root@IP_DA_VPS
```

Já dentro da VPS:

```bash
apt-get install -y unzip && unzip -o servidor-whatsapp.zip -d /opt/salao && cp /root/service-account.json /opt/salao/ && bash /opt/salao/instalar.sh
```

O script instala Docker, gera todas as senhas sozinho, liga o firewall e sobe Evolution + Postgres + Redis + robô. Ele pergunta só o link da página de agendamento e o nome do salão.

### 4.4 Conectar o número
Painel → **WhatsApp → Conexão → Conectar** → no celular do salão: WhatsApp → Aparelhos conectados → Conectar aparelho → escaneie. Depois:
- **WhatsApp → Automações** → ligue "Mensagens automáticas".
- **Conexão → Enviar teste** para conferir.

### O que o robô faz
- Confirmação ao agendar (online ou no painel, se marcado "enviar confirmação").
- Lembrete na véspera (8h–20h) e no dia (X horas antes). Não repete se a cliente acabou de marcar.
- Cliente responde **1** → confirma; **2** → cancela, libera o horário no site e avisa a profissional.
- Aviso à profissional de novo horário online e de cancelamento.
- Agradecimento pós-atendimento com **pesquisa de satisfação** (nota de 1 a 5). Nota 4–5 recebe o link de avaliação do Google; nota 1–3 gera alerta no painel e no WhatsApp do salão. Comentário enviado logo depois da nota fica junto da avaliação.
- **Sinal via Pix**: manda o Pix copia e cola para quem reservou; libera o horário se não pagar no prazo e avisa a cliente. No modo Mercado Pago, confirma sozinho quando o Pix cai.
- **Lista de espera**: quando um horário é cancelado, avisa as 3 primeiras da fila que servem para aquele horário.
- **Convite de retorno**: quando passa o "retorno ideal" do serviço (ex.: unha 15 dias, coloração 30) e a cliente não marcou de novo. No máximo 40 por dia.
- Feliz aniversário (opcional).
- Campanhas (sumidas há +60 dias, aniversariantes, VIP) com envio lento: 20–40 s entre mensagens, até 150/dia, só das 9h às 20h.
- Nunca envia para quem marcou "não receber mensagens" na ficha.
- Na primeira instalação **não** dispara nada para agendamentos antigos.
- **Menu automático** (sem IA, sem custo): quando a cliente escreve, responde na hora com 1 serviços e preços (direto do cadastro), 2 agendar (link), 3 meus horários (ver e cancelar), 4 endereço e horário de funcionamento, 5 falar com a equipe. Na opção 5 o salão recebe um aviso e o robô fica em silêncio naquela conversa (12 h por padrão, ou até tocar em "Devolver ao robô" no painel). Se alguém da equipe responder pelo celular, o robô também sai da conversa. Cancelamento com sinal pago ou em cima da hora vai para a equipe. Limite de 20 respostas por hora por conversa e intervalo de 2,5–6 s entre envios, com "digitando…".

### Manutenção
```bash
cd /opt/salao
docker compose logs -f robo     # ver o que o robô está fazendo
bash atualizar.sh               # atualizar Evolution/robô sem perder a conexão
docker compose restart robo     # reiniciar só o robô
```
Se o painel mostrar "Robô offline", o servidor está desligado ou sem internet.

## 5. Sinal via Pix (opcional, recomendado contra faltas)

Em **Configurações → Sinal via Pix** escolha:

**Pix na própria chave (sem taxa).** Informe chave, nome e cidade; leia o QR de teste de R$ 1,00 no app do banco para conferir o nome. A cliente paga e manda o comprovante; a recepção toca em **Sinal recebido** no agendamento. Se não pagar no prazo, o horário volta a ficar livre.

**Mercado Pago (confirmação automática, taxa do Mercado Pago sobre o Pix).**
1. Crie/acesse a conta Mercado Pago do salão → **Suas integrações → Criar aplicação** → copie o **Access Token de produção**.
2. Na VPS: `nano /opt/salao/.env`, preencha `MP_ACCESS_TOKEN=` e `MP_PAYER_EMAIL=` (um e-mail qualquer que **não** seja o da conta que recebe) e rode `docker compose up -d robo`.
3. No painel, escolha "Mercado Pago". O robô gera um Pix único por reserva, mostra o QR na página e confirma sozinho. O valor do sinal é recalculado no servidor (ninguém consegue pagar menos alterando a página).

O sinal entra no financeiro como "Sinal" e é descontado automaticamente ao finalizar o atendimento. Serviços podem ser isentos (tela Serviços).

## 6. Recursos da versão 2

- **Ficha completa**: anamnese (perguntas editáveis em Configurações → Ficha de anamnese), preferências (bebida, fórmula de coloração, estilo de atendimento) e **fotos antes/depois** com comparação lado a lado. Alergia, gestação e sensibilidades aparecem em vermelho na agenda.
- A cliente pode preencher a ficha sozinha pelo link `agendar.html#ficha` (o link também aparece depois que ela agenda). O painel anexa à ficha automaticamente pelo WhatsApp.
- **Lista de espera** (menu próprio): mostra as vagas compatíveis em tempo real, com botões Avisar e Agendar.
- **Início da July**: faltas e valor perdido, nota média, clientes novas, sinais recebidos, ranking da equipe (faturamento, nota, faltas) e serviços mais vendidos.
- **Comissões**: fechamento mensal com comissão de serviços + % sobre produtos vendidos − vales/adiantamentos ± ajuste, extrato para imprimir e assinar.
- **App instalável**: no Android/computador aparece "Instalar o app"; no iPhone, Safari → Compartilhar → Adicionar à Tela de Início. Abre mesmo sem internet (os dados sincronizam quando voltar).
- Fotos: cada foto é reduzida no aparelho (~200 KB). O plano grátis do Firebase guarda 1 GB (≈ 4.000 fotos); acima disso o plano Blaze cobra centavos por GB.

## 6.1 Recursos da versão 3

- **Contas a pagar e a receber** com vencimento, fornecedor, selo de atrasada e aviso no Início (vencidas e vencendo em 3 dias).
- **Contas fixas** (aluguel, luz, internet, contador): lançadas sozinhas todo mês no dia certo; o valor de um mês pode ser ajustado sem mudar os outros; pausar ou excluir apaga só os lançamentos pendentes futuros.
- **Parcelado**: divide o valor em N meses, com os centavos acertados na última parcela.
- **Previsão de caixa** dos próximos 3 meses: contas a receber + agenda marcada (sem o sinal já pago) − contas a pagar − contas fixas, com a média de entradas dos últimos meses como referência.
- **Conferência do caixa**: confere sozinha se agenda, sinais, pacotes, comissões e financeiro batem e mostra o que resolver.
- **WhatsApp → Atendimento**: liga o menu automático, mostra as conversas que pediram a equipe e tem um **celular de teste** para conversar como se fosse a cliente (nada é enviado).
- **Manual** dentro do sistema: primeiros passos com progresso, passo a passo de cada tela, busca, perguntas frequentes e **tour guiado** (oferecido no primeiro acesso).

## 6.2 Planos (para vender a outros salões)

O sistema tem três planos: **Individual** (1 profissional; agenda, online, clientes e ficha, WhatsApp com lembretes e menu, caixa), **Expansão** (até 5 profissionais; + equipe com acessos, comissões, pacotes, estoque, lista de espera, campanhas, pesquisa, contas fixas e previsão, sinal Pix) e **Plus** (ilimitado; + Mercado Pago e, no futuro, atendente com IA).

- O plano de cada salão fica no documento `settings/plan` do Firestore, por exemplo `{ "plan": "expansao" }`. Só o fornecedor altera (pelo Console do Firebase); nem a dona do salão consegue mudar pelo painel.
- Ajustes avulsos: `{ "plan": "individual", "modules": { "estoque": true }, "maxPros": 2 }`.
- Sem o documento vale `DEFAULT_PLAN` em `site/assets/js/config.js` (e `PLAN_DEFAULT` no `.env` do robô). Para a July: `plus`.
- O que não está no plano aparece no menu com uma coroa e uma tela de convite "Disponível no plano X". Em **Configurações → Plano** a cliente vê o comparativo. Na demonstração dá para trocar de plano ali mesmo para mostrar a diferença.

## 7. Custos

| Item | Valor |
|---|---|
| Firebase (plano Spark) | R$ 0 |
| GitHub Pages | R$ 0 |
| VPS Hostinger KVM 1 | ~R$ 30/mês (24 meses), renova ~R$ 60/mês |
| Domínio .com.br (opcional) | ~R$ 40/ano |
| Mercado Pago (opcional) | taxa por Pix recebido, conforme a conta |

## 8. Segurança (resumo)

- Regras do Firestore testadas (96 cenários, incluindo sinal, lista de espera, ficha online, fotos, avaliações, contas fixas, conversas do WhatsApp e plano): cliente na página pública não lê dados de ninguém, não altera preço, não marca em horário ocupado e só cancela o próprio horário.
- Duas clientes não conseguem pegar o mesmo horário ao mesmo tempo: cada 15 min da agenda tem uma "trava" que só pode ser criada uma vez.
- Profissional não vê o financeiro nem a comissão das colegas; não consegue se dar permissões.
- Status do WhatsApp só o robô escreve. A chave da Evolution fica só no `.env` da VPS.
- LGPD: a cliente aceita receber mensagens ao agendar; a ficha tem "não enviar mensagens".

## 9. Backup
Configurações → Backup → **Baixar** (uma vez por mês, guardar no Drive). O Firebase já mantém tudo na nuvem; o backup é a cópia de segurança de vocês.
