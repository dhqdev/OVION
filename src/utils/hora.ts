/** "20:05", sem `toLocaleTimeString`: na TV antiga cada chamada monta o dicionário do idioma de novo. */
export function horaCurta(d: Date): string {
  const h = d.getHours(), m = d.getMinutes();
  return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`;
}
