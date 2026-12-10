# July Zanin — gestão do salão

Painel de gestão + agendamento online + robô de WhatsApp (Evolution API).

- `site/` — painel (`index.html`) e agendamento público (`agendar.html`). Publicado no GitHub Pages.
- `firebase/` — regras de segurança do Firestore.
- `servidor-whatsapp/` — Evolution API + robô (Docker), roda na VPS.
- `testes/` — testes automatizados (todas as telas e botões, financeiro, contas, planos, estresse, regras do banco e robô).
- `GUIA-IMPLANTACAO.md` — passo a passo para colocar no ar.

Enquanto `site/assets/js/config.js` estiver sem `apiKey`, o site roda em **modo demonstração** (dados só no navegador).
Login demo: `july@demo.com` / `demo`.

Planos (Individual, Expansão, Plus): definidos em `settings/plan` no Firestore ou em `DEFAULT_PLAN` no `config.js`. Veja o guia, seção 6.2.

Nunca suba `.env`, `service-account.json` ou tokens para este repositório.

Desenvolvido por RSN Tecnologia.
