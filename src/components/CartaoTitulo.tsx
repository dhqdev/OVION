/**
 * Cartão de um filme ou série que pode ter chegado sem capa (Continuar
 * assistindo e Minha lista vindos da Conta Ovion): procura a capa sozinho.
 */
import type { ComponentProps, ReactNode } from 'react';
import { CartaoCapa } from './Telas';
import { useCapaDe } from '../hooks/useCapaDe';
import type { ItemDestaque } from '../services/vodService';

export function CartaoTitulo({ item, titulo, ...resto }: { item: ItemDestaque; titulo?: string } & Omit<ComponentProps<typeof CartaoCapa>, 'capa' | 'titulo'>) {
  const capa = useCapaDe(item);
  return <CartaoCapa titulo={titulo ?? item.titulo} capa={capa} {...resto} />;
}

/** Só a imagem da capa (para cartões com marcação própria, como os do catálogo). */
export function CapaDoTitulo({ item, vazio, ...img }: { item: ItemDestaque; vazio: ReactNode } & Omit<ComponentProps<'img'>, 'src'>) {
  const capa = useCapaDe(item);
  return capa ? <img src={capa} loading="lazy" decoding="async" referrerPolicy="no-referrer" {...img} /> : <>{vazio}</>;
}
