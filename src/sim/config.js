// Constantes do jogo. Cada valor indica se vem de FONTE biológica ou é regra de JOGO.
// Fontes: Animal Diversity Web (A. roseicollis), Wikipedia (Rosy-faced lovebird), VCA/PetPlace.

export const DAY_SECONDS = 60; // JOGO: 1 dia de jogo = 60 s reais

// --- Ciclo reprodutivo ---
export const INCUBATION_DAYS = 23; // FONTE: ~23 dias (média 23,3)
export const LAY_INTERVAL_DAYS = 2; // FONTE: 1 ovo a cada 2 dias
export const CLUTCH_MIN = 4; // FONTE: 4–6 ovos (até 8 em cativeiro)
export const CLUTCH_MAX = 6;
export const FERTILITY = 0.9; // JOGO: sem número confiável nas fontes
export const FLEDGE_DAY = 43; // FONTE: sai do ninho com ~43 dias
export const WEAN_DAY = 57; // FONTE: ~2 semanas dependente após deixar o ninho
export const CHICK_UNTIL = 14; // JOGO: fase "filhote" (pouca plumagem) até 14 dias
export const ADULT_DAY = 240; // JOGO (incerto): idade mínima p/ reprodução. FONTE diz só que pareamento pode começar aos ~2 meses.
export const REST_AFTER_CLUTCH = 14; // JOGO: descanso do casal entre ninhadas
export const MIN_BOND_DAYS = 3; // JOGO: tempo de vínculo antes da postura

// --- Vida ---
export const LIFESPAN_MIN_DAYS = 15 * 365; // FONTE: 15–25 anos em cativeiro
export const LIFESPAN_MAX_DAYS = 25 * 365;

// --- Necessidades (0 = saciado, 100 = crítico) ---
export const HUNGER_PER_DAY = 35;
export const THIRST_PER_DAY = 45;
export const FOOD_PER_BIRD_DAY = 0.4; // unidades do comedouro
export const WATER_PER_BIRD_DAY = 0.5;
export const FEEDER_MAX = 10;
export const WATERER_MAX = 10;
export const CLEAN_LOSS_PER_BIRD = 3; // JOGO
export const SICK_DEATH_DAYS = 6; // JOGO: doente sem tratamento por tantos dias morre
export const CHICK_STARVE_HEALTH_LOSS = 25;

// --- Economia (valores de JOGO, não preços reais de mercado) ---
export const START_COINS = 600;
export const PRICES = {
  feed: 20, // pacote: 10 unidades de ração
  water: 0, // água é grátis, mas exige ação
  medicine: 60,
  cleaning: 15,
  perch: 40,
  nest: 90,
  feeder: 50,
  waterer: 50,
  toy: 70,
  branch: 60,
};
export const FEED_PACK_UNITS = 10;
export const AVIARY_COST_BASE = 400; // custo cresce 1.8x por viveiro extra
export const AVIARY_COST_GROWTH = 1.8;
export const AVIARY_UPGRADE_COST = 250; // +4 de capacidade
export const AVIARY_UPGRADE_STEP = 4;
export const AVIARY_START = { width: 10, depth: 8, height: 5, capacity: 8 };

export const MARKET_REFRESH_DAYS = 7;
export const MARKET_SIZE = 5;
export const SELL_BASE = 60; // preço-base de ave comum adulta

// Multiplicador de valor por traço visível (JOGO: raridade percebida, não dado real).
export const TRAIT_VALUE = {
  aqua: 1.6, turquoise: 2.0, seagreen: 2.2,
  dark1: 1.3, dark2: 1.6,
  violet1: 1.5, violet2: 2.0,
  pied: 1.7, orangeface: 1.8, dilute: 2.0,
  ino: 2.5, cinnamon: 1.8, opaline: 1.9, pallid: 2.1,
};

// Nível mínimo para a loja oferecer cada mutação.
export const UNLOCK_LEVEL = {
  series: 1, cinnamon: 2, dark: 2, violet: 3, pied: 3, opaline: 4, orangeface: 4, ino: 5, pallid: 6, dilute: 6,
};

export const XP = { hatch: 10, newPhenotype: 40, sale: 8, pair: 5, fledge: 15 };
export const xpForLevel = (level) => 80 * level * level; // XP acumulado para ALCANÇAR level+1
export const MAX_AVIARIES_BY_LEVEL = (level) => 1 + Math.floor(level / 2);

export const NAMES_M = ['Sol', 'Louro', 'Kiwi', 'Pico', 'Tango', 'Bento', 'Zeca', 'Rio', 'Mel', 'Teo', 'Duda', 'Nino'];
export const NAMES_F = ['Luna', 'Flor', 'Jade', 'Pipa', 'Nina', 'Cora', 'Bia', 'Lia', 'Mica', 'Ysa', 'Dora', 'Lola'];
