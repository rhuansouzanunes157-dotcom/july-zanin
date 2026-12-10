# July Zanin — gestão do salão

Painel de gestão + agendamento online + robô de WhatsApp (Evolution API).

- `site/` — painel (`index.html`) e agendamento público (`agendar.html`). Publicado no GitHub Pages.
- `firebase/` — regras de segurança do Firestore.
- `servidor-whatsapp/` — Evolution API + robô (Docker), roda na VPS.
- `testes/` — testes automatizados.
- `GUIA-IMPLANTACAO.md` — passo a passo para colocar no ar.

Enquanto `site/assets/js/config.js` estiver sem `apiKey`, o site roda em **modo demonstração** (dados só no navegador).
Login demo: `july@demo.com` / `demo`.

Nunca suba `.env`, `service-account.json` ou tokens para este repositório.

Desenvolvido por RSN Tecnologia.
