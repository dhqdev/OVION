/**
 * Ajustes de reprodução que ficam no aparelho e moram no modal da engrenagem do
 * player (AjustesDoPlayer): o que abre ao iniciar e a nitidez. O nivelamento de
 * volume e o menor atraso ao vivo têm os seus serviços (services/audioInteligente
 * e services/zeroDelay).
 */

export type AoIniciar = 'inicio' | 'ultimo';
export const CHAVE_AO_INICIAR = 'saimo-ao-iniciar';

/**
 * Nitidez: um filtro de realce de contornos (SVG feConvolveMatrix, em App.tsx)
 * aplicado no vídeo. Não cria resolução: deixa as bordas mais definidas.
 */
export type ModoUpscaling = 'off' | 'hd' | '4k';
export const CHAVE_UPSCALING = 'saimo-upscaling';
export const EVENTO_UPSCALING = 'saimo-upscaling-mudou';
