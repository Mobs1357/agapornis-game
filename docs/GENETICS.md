# Genética no Agapornis Life

Fonte única de verdade no código: `src/genetics/genes.js` (cada loco tem `mode`, `confidence` e `note`).
Este documento resume o que o jogo modela, de onde vem cada regra e **onde há incerteza**.

## Fontes consultadas

- **[W]** Wikipedia — *Rosy-faced lovebird colour genetics*
- **[WB]** Watchbird (American Federation of Aviculture) — artigo sobre mutações do peach-faced lovebird
- **[CN]** Clínica Nido — *Agapornis mutations: roseicollis*
- Biologia reprodutiva: Animal Diversity Web e Wikipedia (*Rosy-faced lovebird*)

Foram lidas só essas páginas. **Não substituem** a literatura especializada nem a palavra de criadores
experientes; onde as fontes divergem isso está marcado abaixo.

## Mecânica de herança (fato, não incerteza)

- Autossômico: 2 alelos por loco, cada gameta leva 1 ao acaso (50/50 em heterozigotos).
- Ligado ao sexo (cromossomo Z): em aves **o macho é ZZ e a fêmea é ZW**.
  - Macho pode ser *visual* (2 cópias), **portador** (1 cópia, não expressa) ou normal.
  - Fêmea tem 1 só cópia: **nunca é portadora** — ou expressa a mutação ou não a tem.
  - Pai visual × mãe normal → todas as filhas normais, todos os filhos portadores.
  - Pai normal × mãe visual → todas as filhas normais, todos os filhos portadores.
  - Pai portador × mãe visual → 25% de cada: macho visual, macho portador, fêmea visual, fêmea normal.
- Estas relações estão nos testes (`tests/genetics.test.js`) com probabilidades **exatas**, e uma simulação
  Monte Carlo (40 mil filhotes) confere que o sorteio converge para elas.

## Locos modelados

| Loco | Herança no jogo | Confiança | Observação |
|---|---|---|---|
| Série de cor (Verde / Aqua / Turquesa) | autossômica, alelos múltiplos; Verde dominante; Aqua e Turquesa entre si = Seagreen | média | [WB] antigo trata "Whitefaced" como dominante; **modelo não usado** |
| Fator escuro | autossômica, incompleta: 1 cópia = Jade/Médio, 2 = Oliva/Escuro | alta | |
| Fator violeta | autossômica, incompleta (simples/duplo) | média | intensidade visual é só aproximação |
| Pied dominante | autossômica dominante | média | sem diferença simples/duplo nas fontes; o Pied **recessivo** (Dark-Eyed Clear) não foi incluído |
| Orange-face | autossômica **recessiva** | **baixa** | **Divergência**: [CN] e [WB] dizem recessivo; [W] agrupa com os co-dominantes. Adotado: recessivo (2 de 3 fontes) |
| Dilute (Edged Dilute) | autossômica recessiva | **baixa** | só uma fonte [W] |
| Ino (Lutino) | recessiva ligada ao sexo | alta | em série azul o nome do jogo é "Ino Aqua/Turquesa" ([WB] chama Creamino); nomes para Aqua/Turquesa + Ino são do jogo |
| Cinnamon (Canela) | recessiva ligada ao sexo | alta | existem formas americana/australiana; o jogo usa uma só |
| Opaline | recessiva ligada ao sexo | média | ausente em [WB] |
| Pallid | recessiva ligada ao sexo | **baixa** | [W] lista "Pallid (Australian Cinnamon)", sugerindo sobreposição de nomenclatura com Cinnamon. Tratado como loco independente |

## Premissas de modelagem (simplificações assumidas)

1. Locos autossômicos segregam de forma **independente** (ligação não modelada: sem dados para a espécie).
2. Locos no Z recombinam livremente (50%): sem taxas de crossing-over publicadas.
3. Nenhuma combinação é letal ou reduz viabilidade (as fontes não dão dados confiáveis); consanguinidade
   gera só um **aviso**, sem depressão endogâmica.
4. **Alelismo entre Ino, Cinnamon e Pallid não é modelado.** Na prática, mutações ligadas ao Z próximas
   podem ser alélicas ou ligadas, o que mudaria cruzamentos com duas delas.
5. As cores na tela são aproximações cosméticas.
6. O jogador vê o genótipo completo das aves que possui (simplificação de jogo; criadores reais inferem pelo pedigree).
   Ofertas do mercado só mostram genótipo/portadores quando "certificadas".

## Biologia reprodutiva usada

Valores com **FONTE** vêm da literatura consultada; valores de **JOGO** são regras inventadas para jogabilidade
(`src/sim/config.js` marca cada um).

| Parâmetro | Valor | Origem |
|---|---|---|
| Incubação | 23 dias | FONTE (~23) |
| Ninhada | 4–6 ovos, 1 a cada 2 dias | FONTE |
| Saída do ninho | ~43 dias | FONTE |
| Desmame | ~14 dias após sair do ninho | FONTE |
| Vida | 15–25 anos | FONTE |
| Idade mínima de reprodução | 240 dias | **JOGO** (fontes só indicam pareamento possível a partir de ~2 meses) |
| Fertilidade dos ovos | 90% | **JOGO** |
| Intervalo entre ninhadas, vínculo do casal, doenças, preços, velocidade do tempo | — | **JOGO** |
| Reprodução sazonal | não modelada (qualquer época) | simplificação |
