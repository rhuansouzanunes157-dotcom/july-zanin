// =====================================================================
//  CONFIGURAÇÃO DO SALÃO — único arquivo que muda de um cliente pro outro
// =====================================================================
// 1) Cole aqui o objeto "firebaseConfig" do Console do Firebase
//    (Configurações do projeto → Seus apps → App da Web).
// 2) Enquanto apiKey estiver vazio, o sistema roda em MODO DEMONSTRAÇÃO
//    (dados de exemplo guardados só neste navegador).
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

// Chave do reCAPTCHA Enterprise usada pelo App Check (opcional, recomendado).
// Deixe '' para desligar.
export const appCheckSiteKey = '';

// Versão do SDK do Firebase carregada do CDN oficial (gstatic).
export const FIREBASE_SDK = '13.5.0';

// Identidade visual
export const BRAND = {
  name: 'July Zanin',
  tagline: 'Studio de Beleza',
  // Arquivos da marca (logo do salão). Para outro salão, troque os arquivos ou deixe art: null
  // e o sistema usa as iniciais do nome.
  art: {
    symbol: 'assets/img/brand/simbolo-justo.svg',
    logo: 'assets/img/brand/logo.svg',
    logoWhite: 'assets/img/brand/logo-branco.svg',
  },
  // endereço público da página de agendamento (usado em mensagens e no botão copiar).
  // Deixe '' para detectar automaticamente.
  bookingUrl: '',
};

// Modo demonstração: sem Firebase configurado OU ?demo=1 na URL
export const DEMO = !firebaseConfig.apiKey || new URLSearchParams(location.search).has('demo');

// Plano contratado (individual | expansao | plus). Vale enquanto não existir o documento
// settings/plan no Firebase, que é onde o fornecedor ajusta o plano de cada salão.
export const DEFAULT_PLAN = 'plus';
