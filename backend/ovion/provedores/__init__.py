"""Provedores de vídeo e o balancer entre eles.

Quando uma origem cai, o app não pode ficar sem nada para tocar. Aqui o servidor junta o que
sabe de cada provedor (as APIs de filme, série e canal) e de cada servidor de vídeo (os hosts
dos links do acervo e das listas), e devolve as fontes já em ordem:

- `saude.py`: o placar de cada provedor e servidor, com o disjuntor que tira da fila quem
  falhou seguido e põe de volta sozinho depois de uma pausa.
- `catalogo.py`: as APIs conhecidas (WarezCDN, VidFast, VidAPI, VidPlus) e o que cada uma cobre.
- `balancer.py`: consulta os provedores em paralelo, com tempo-limite e nova tentativa só em
  erro passageiro, e ordena o resultado pela saúde.

O placar aprende com duas coisas: a sonda que o servidor faz a cada poucos minutos e o relato
do player (/api/fontes/relato), que é o único que sabe se o vídeo tocou de verdade.
"""
