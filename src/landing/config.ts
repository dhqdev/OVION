/**
 * Dados que as páginas institucionais mostram. Edite aqui, num lugar só.
 *
 * O e-mail de contato e o responsável legal precisam ser os reais antes de
 * enviar o app às lojas: a Apple e o Google exigem um contato de suporte e uma
 * política de privacidade com contato.
 */
export const SITE = {
  nome: 'Ovion',
  nomeCompleto: 'Ovion',
  /** Pessoa ou empresa responsável pelo aplicativo (aparece nos Termos e na Privacidade). */
  responsavel: 'Ovion',
  /** E-mail de suporte e privacidade. Vazio = a página manda usar o canal de suporte do app. */
  email: '',
  endereco: typeof window !== 'undefined' ? window.location.origin : '',
  /** Última revisão dos textos legais. */
  atualizadoEm: '14 de dezembro de 2026',
  versaoDoTexto: '2.1',
} as const;

export const PAGINAS_LEGAIS = [
  { rota: '/privacidade', rotulo: 'Política de Privacidade' },
  { rota: '/termos', rotulo: 'Termos de Uso' },
  { rota: '/conteudo', rotulo: 'Conteúdo e Direitos Autorais' },
  { rota: '/exclusao-de-dados', rotulo: 'Exclusão de dados' },
  { rota: '/suporte', rotulo: 'Suporte e perguntas frequentes' },
] as const;

/** Abre o app no navegador: na tela de entrada (`entrar`) ou já no cadastro (`criar`). */
export function abrirApp(navegar: (rota: string) => void, modo: 'entrar' | 'criar'): void {
  try { localStorage.setItem('saimo-entrou', '1'); } catch { /* sem armazenamento */ }
  navegar(modo === 'criar' ? '/home?conta=criar' : '/home');
}
