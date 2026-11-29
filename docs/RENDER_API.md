# Contrato do renderizador 3D (`src/render/*`)

Este documento é o contrato entre a simulação (`src/sim`, `src/genetics`, `src/ui`) e o renderizador.
O renderizador **não conhece regras do jogo**: ele só recebe *snapshots* e desenha.
Sem dependências externas (sem Three.js, sem CDN): WebGL 1 puro, funciona offline.

## Convenções

- Eixo Y para cima. Origem no centro do chão do viveiro. Unidades ≈ metros.
- Chão em `y = 0`; limites `x ∈ [-width/2, width/2]`, `z ∈ [-depth/2, depth/2]`, teto em `y = height`.
- Cores: `[r, g, b]` com floats 0–1.
- Módulos puros (sem DOM/WebGL) devem rodar em Node para teste: `math.js`, `meshes.js`, `rig.js`,
  `behavior.js`, `camera-math.js`. Só `gl.js`, `renderer.js` e `gestures.js` tocam DOM/WebGL.
- Qualquer aleatoriedade usa um PRNG injetável (`rng()` → [0,1)), para testes determinísticos.

## Snapshot do viveiro

```js
{
  id: 'aviary-1',
  version: 3,                 // incrementa quando geometria/objetos mudam (renderer reconstrói só então)
  width: 10, depth: 8, height: 5,
  objects: [
    { id, type, x, y, z, rotY }   // rotY em radianos
  ]
}
```

`type` ∈ `perch` (poleiro horizontal, comprimento 1.6, centrado em x,y,z, alinhado por rotY),
`nest` (caixa-ninho; campo extra `eggs: 0..8`), `feeder` (comedouro), `waterer` (bebedouro),
`toy` (balanço/brinquedo), `branch` (galho natural, poleiro grande).

## Snapshot de ave

```js
{
  id: 'bird-7',
  sex: 'M' | 'F',
  stage: 'chick' | 'nestling' | 'fledgling' | 'juvenile' | 'adult',
  ageDays: 120,
  nestId: null | 'nest-1',      // chick/nestling ficam no ninho; fêmea chocando também
  appearance: {
    body, belly, mask, rump, wing, tail,   // cores [r,g,b]
    eye, beak, feet,                        // cores
    pied: 0 | 1 | 2,                        // 0 nenhuma; 1 manchas amarelas; 2 mais extensas
    opaline: false                          // true → máscara se espalha pela cabeça/dorso
  },
  flags: { sick, hungry, thirsty, brooding, selected }
}
```

- `chick` e `nestling`: desenhadas pequenas dentro do ninho (`nestId`), com escala crescente por `ageDays`
  (chick = pouca plumagem/rosado, nestling = plumagem parcial). Não andam nem voam.
- `fledgling`/`juvenile`/`adult`: comportamento livre. `adult` escala 1.0; `juvenile` ≈ 0.9; `fledgling` ≈ 0.8.
- `brooding: true` → ave permanece no ninho em animação `rest`.
- `hungry` → tende a ir ao comedouro (`eat`); `thirsty` → ao bebedouro (`drink`); `sick` → fica
  em poleiro/chão em `rest`, penas eriçadas (visual), sem voar.

## API de `Renderer` (`src/render/renderer.js`)

```js
import { Renderer } from './render/renderer.js';

const r = new Renderer(canvas, {
  rng: Math.random,            // opcional
  onPick({ kind, id }) {},     // toque em ave/objeto (kind: 'bird'|'object')
  onPickEmpty() {},            // toque em espaço vazio
  onPlace({ x, z }) {},        // toque enquanto em modo colocação
});

r.supported            // false se WebGL indisponível (nesse caso nada desenha; UI mostra aviso)
r.setAviary(snapshot)  // reconstrói malhas estáticas só se version mudou; reenquadra câmera se id mudou
r.setBirds(list)       // upsert/remoção por id; preserva estado visual (posição, animação) dos ids existentes
r.setSelected(id|null) // anel/realce na ave
r.setPlacementMode({ type, rotY } | null) // fantasma do objeto sob o dedo; tap → onPlace
r.update(dt)           // dt em segundos (clamp interno ≤ 0.05): behavior + animação + câmera
r.render()
r.resize()             // lê clientWidth/Height, DPR limitado a 2
r.pickAt(clientX, clientY)     // → { kind, id } | null
r.screenToFloor(clientX, clientY) // → { x, z } | null (interseção com y=0)
r.focusOn(id)          // câmera suave até a ave
r.resetCamera()
r.birdVisualState(id)  // → { x, y, z, anim } (para testes/depuração)
r.destroy()
r.start()/r.stop()     // loop requestAnimationFrame próprio (update+render)
```

### Câmera por gestos (`gestures.js` + `camera-math.js`)

Pointer Events com `touch-action: none`:
- 1 dedo/mouse arrastando → órbita (yaw/pitch, pitch limitado, ex.: 8°–85°).
- 2 dedos: pinça → zoom (distância limitada); arrasto paralelo → pan (limitado ao viveiro).
- Roda do mouse → zoom (desktop).
- Toque rápido (< 250 ms, < 8 px) → pick/place. Toque duplo em ave → `focusOn`. Toque duplo no vazio → `resetCamera`.
- Inércia suave (amortecimento) na órbita. Nada pode lançar exceção com pointercancel/lostpointercapture.

## Animações (`rig.js`, puro)

Cada ave tem um rig procedural. `pose(anim, t, params)` devolve ângulos de juntas
(corpo: bob/pitch/roll; cabeça; asas: dobra/abertura/flap; pernas; cauda). Animações obrigatórias:

| anim | descrição |
|---|---|
| `idle` | respiração, olhar em volta, cauda balança de leve |
| `walk` | passos alternados, bob do corpo, cabeça com leve vai-e-vem |
| `takeoff` | agacha, impulso, asas abrem e começam flap (≈0.35 s) |
| `fly` | flap contínuo (~9–11 Hz visual), corpo inclinado, pernas recolhidas, cauda aberta |
| `land` | flare: corpo inclina para cima, asas abertas freando, pernas estendidas (≈0.4 s) → `idle` |
| `rest` | penas eriçadas, olhos fechados, uma perna recolhida, cabeça recolhida |
| `eat` / `drink` | cabeça desce e sobe em ritmo, corpo estável |

Transições devem ser contínuas (sem “pulo” de pose): `rig.blend(poseA, poseB, k)`.

## `behavior.js` (puro)

Máquina de estados por ave: `idle → walk → takeoff → fly → land → (idle|rest|eat|drink)`.
Alvos: poleiros (pousar no topo, y do objeto), chão, comedouro, bebedouro, ninho (entrada).
Garantias testáveis: posição sempre dentro dos limites do viveiro; `y ≥ 0`; ave só pousa em alvo
existente; ave `sick`/`brooding`/`chick`/`nestling` nunca voa; se um objeto-alvo é removido, a ave
escolhe outro alvo sem erro; `step(dt)` é determinístico dado o `rng`.

## Desempenho

Meta: 60 fps com até 24 aves em celular intermediário. Sem sombras em tempo real (usar disco de sombra
escuro sob a ave), sombreamento *flat* por face, malhas pequenas (ave ≤ ~350 triângulos), poucos
`drawElements` (uma malha por parte, matrizes via uniform). Tratar `webglcontextlost/restored`.
