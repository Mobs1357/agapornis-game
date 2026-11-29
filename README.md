# Agapornis Life

Jogo de criação de **agapornis (Agapornis roseicollis)** em 3D low-poly, para Android em **tela horizontal**.
Roda no navegador (HTML + JavaScript puro, WebGL, sem dependências nem build) e é empacotado como app
Android por uma casca WebView.

## Jogando

```bash
npm start            # servidor local em http://localhost:8080
```

Abra no Chrome do celular (ou desktop). Instale como app pelo menu do navegador (PWA, fullscreen/paisagem).

- **Câmera**: 1 dedo gira; pinça aproxima/afasta; 2 dedos arrastando movem; toque duplo numa ave foca; toque duplo no vazio reseta.
- **Toque numa ave**: cartão com saciedade, hidratação, saúde, felicidade, fenótipo, portadores; carinho, tratar, focar, linhagem, vender.
- **Barra inferior**: ração, água, limpeza e abas Aves · Criação · Loja · Linhagem · Genética · Menu.
- **Criação**: forme casais (macho+fêmea adultos), veja a **previsão genética exata** dos filhotes, escolha o ninho.
  Os ovos são postos a cada 2 dias, eclodem em 23 dias e os filhotes saem do ninho aos 43.
- **Loja**: suprimentos, objetos (colocados tocando no chão), mercado de aves, novos viveiros e ampliações.
- **Salvamento automático**: a cada dia de jogo, nascimento/venda/compra, 15 s, e ao sair. Há backup e exportar/importar no Menu.

## Estrutura

```
index.html, style.css, manifest.webmanifest, sw.js   # app web / PWA offline
src/main.js                 # integração: simulação + renderizador + UI + autosave
src/rng.js                  # PRNG determinístico (salvamento reprodutível)
src/genetics/               # genes, genótipos, fenótipos, previsão exata (Punnett)
src/sim/                    # regras: necessidades, casais, ninhos, ovos, crescimento, economia, mercado, pedigree, save
src/render/                 # WebGL1 próprio: malhas low-poly, rig/animações, comportamento, câmera, gestos
src/ui/                     # HUD, cartões, painéis (DOM seguro, sem innerHTML)
docs/GENETICS.md            # regras genéticas, fontes e incertezas
docs/RENDER_API.md          # contrato do renderizador
android/                    # projeto Android (WebView em paisagem) + scripts
tests/                      # unitários (node:test) e ponta a ponta (Chrome headless)
```

## Testes

```bash
npm test                                    # unitários: genética, simulação, renderização pura
NODE_PATH=/caminho/node_modules npm run test:e2e [pasta-screenshots]   # Chrome headless real (Playwright)
```

## Android

```bash
bash android/scripts/sync-web.sh
gradle -p android assembleDebug             # APK em android/app/build/outputs/apk/debug/
```

O workflow `.github/workflows/ci.yml` roda os testes e compila o APK. **O APK ainda não foi compilado nem
testado em aparelho** (ver abaixo).

## Limitações conhecidas

- O app Android (casca WebView) foi escrito mas **não foi compilado nem executado** em Android real/emulador.
- Desempenho em celular real não foi medido; os testes rodaram com WebGL por software.
- Sem áudio. Sem animação de filhotes dentro do ovo. Mãe começa a chocar "aparecendo" no ninho (sem voar até ele).
- Genética: ver incertezas em `docs/GENETICS.md` (Orange-face, Pallid, Dilute com baixa confiança; alelismo Ino/Cinnamon/Pallid não modelado).
- Valores econômicos e algumas regras biológicas (idade mínima de reprodução, fertilidade) são regras de jogo, não dados reais.
