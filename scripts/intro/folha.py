# Folha de quadros da intro: python3 scripts/intro/folha.py <pasta de quadros do video.cjs a 60 fps> saida.png
import sys, glob
from PIL import Image, ImageDraw, ImageFont, ImageChops

# Ritmo da intro ([tempo de roteiro, tempo real]), igual a RITMO em src/ovion/intro/roteiro.ts.
# Antes do roteiro vem a chegada da época (PRELUDIO em src/ovion/intro/chegada.ts).
RITMO = [(0, 0), (1.44, 1.08), (2.5, 1.76), (3.64, 2.72), (4.7, 3.42)]
PRELUDIO = 0.82
def real(t):
    for (r0, t0), (r1, t1) in zip(RITMO, RITMO[1:]):
        if t <= r1 or (r1, t1) == RITMO[-1]:
            return PRELUDIO + t0 + (t - r0) * (t1 - t0) / (r1 - r0)
    return PRELUDIO + t
d = sys.argv[1]
saida = sys.argv[2]
# (tempo de roteiro, o que acontece); a folha mostra o tempo real.
QUADROS = [
 (0.0,'A palavra está lá; o "i" sem pingo'),
 (0.2,'O Mochi entra pulando, feliz (^ ^)'),
 (0.44,'Esticado, chegando no "n"'),
 (0.47,'Pousa: amassa, pisca, o "n" afunda'),
 (0.58,'Agacha (antecipação)'),
 (0.77,'Arco por cima, inclinado para a frente'),
 (0.95,'Quica no "o"'),
 (1.26,'Pulo até o "i"'),
 (1.46,'Pousa no "i": a perna amassa'),
 (1.6,'Olha para baixo, curioso (um olho maior)'),
 (1.86,'Olha para cima: falta o pingo! "!"'),
 (2.08,'Pulinho de teste: boing'),
 (2.42,'Agacha fundo, olhar decidido'),
 (2.62,'Salto alto, rindo (> <), mãos abertas'),
 (2.78,'Mortal no ar'),
 (3.08,'Pancada: o "i" amassa, as letras pulam'),
 (3.22,'A perna devolve: fica tonto (@ @)'),
 (3.31,'Sobe com o impulso'),
 (3.46,'Trava no lugar do pingo: luz e faíscas'),
 (3.75,'Olha para você e pisca'),
 (4.0,'Pulinho de alegria'),
 (4.4,'Acena: marca pronta, ovion'),
]
F = '/usr/share/fonts/opentype/inter/'
def fonte(peso, tam):
    for n in [f'Inter-{peso}.otf', 'Inter-Regular.otf']:
        try: return ImageFont.truetype(F + n, tam)
        except OSError: pass
    return ImageFont.load_default()
CORTE = (160, 0, 1760, 900)
CW, CH = 600, 338
COLS, GAP, MARGEM = 4, 28, 60
LEG = 92
linhas = (len(QUADROS) + COLS - 1) // COLS
TOPO = 210
PAINEL_H = 338
largura = MARGEM * 2 + COLS * CW + (COLS - 1) * GAP
altura = TOPO + linhas * (CH + LEG + GAP) + 80 + 2 * (PAINEL_H + 70) + MARGEM
folha = Image.new('RGB', (largura, altura), (11, 9, 26))
dw = ImageDraw.Draw(folha)
dw.text((MARGEM, 56), 'Intro do Ovion · quadros-chave', font=fonte('Bold', 54), fill=(245, 243, 255))
dw.text((MARGEM, 128), 'Ao entrar no perfil · 3,4 s a 60 quadros por segundo · o Mochi, de chapéu OVION, pula nas letras, amassa o "i" e vira o pingo dele',
        font=fonte('Regular', 26), fill=(196, 181, 253))
def quadro(t):
    q = round(t * 60)
    return Image.open(f'{d}/{q:04d}.png').convert('RGB')
for k, (t_roteiro, nome) in enumerate(QUADROS):
    t = real(t_roteiro)
    c, l = k % COLS, k // COLS
    x = MARGEM + c * (CW + GAP)
    y = TOPO + l * (CH + LEG + GAP)
    im = quadro(t).crop(CORTE).resize((CW, CH), Image.LANCZOS)
    folha.paste(im, (x, y))
    dw.rectangle((x, y, x + CW - 1, y + CH - 1), outline=(60, 45, 110), width=2)
    dw.rounded_rectangle((x + 14, y + 14, x + 66, y + 50), radius=10, fill=(124, 58, 237))
    num = f'{k + 1:02d}'
    dw.text((x + 40, y + 32), num, font=fonte('Bold', 22), fill='white', anchor='mm')
    dw.text((x, y + CH + 14), nome, font=fonte('SemiBold', 25), fill=(245, 243, 255))
    dw.text((x, y + CH + 50), f'{t:.2f} s · quadro {round(t * 60)}'.replace('.', ','), font=fonte('Regular', 21), fill=(167, 139, 250))
# Trilhas (o caminho do Mochi, um a cada 3 quadros)
y = TOPO + linhas * (CH + LEG + GAP) + 40
def trilha(a, b, passo):
    base = quadro(a)
    for q in range(round(a * 60), round(b * 60) + 1, passo):
        base = ImageChops.lighter(base, Image.open(f'{d}/{q:04d}.png').convert('RGB'))
    return base
pw = (largura - 2 * MARGEM - GAP) // 2
alto_max = 0
for n_, (titulo, a, b) in enumerate([('Chegada e caminho dos pulos (0 a 3 s, um Mochi a cada 3 quadros)', 0.0, 3.01), ('Pancada, impulso e o pingo no lugar (3 a 4,2 s)', 3.01, 4.24)]):
    x = MARGEM + n_ * (pw + GAP)
    dw.text((x, y), titulo, font=fonte('SemiBold', 26), fill=(245, 243, 255))
    im = trilha(a, b, 3).crop((160, 0, 1760, 720))
    im = im.resize((pw, round(pw * im.height / im.width)), Image.LANCZOS)
    folha.paste(im, (x, y + 46))
    dw.rectangle((x, y + 46, x + pw - 1, y + 46 + im.height - 1), outline=(60, 45, 110), width=2)
    alto_max = max(alto_max, im.height)
y += 46 + alto_max + 20
folha = folha.crop((0, 0, largura, y + MARGEM - 20))
folha.save(saida, optimize=True)
print(folha.size)
