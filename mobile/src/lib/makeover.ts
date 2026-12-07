/**
 * Make Over: цветотипы (12 сезонов) с палитрами, тест с цветными рамками, кадры, контрольные дни, направления индекса образа.
 * Сервер хранит только идентификаторы — подписи и цвета живут здесь.
 */

export const CHECKPOINTS = [1, 14, 30, 60, 90] as const;
export type Checkpoint = (typeof CHECKPOINTS)[number];
export const MARK_CHECKPOINTS = [14, 30, 60, 90] as const;

export const CHECKPOINT_LABEL: Record<number, string> = {
  1: 'Точка А',
  14: 'WOW-эффект',
  30: 'Новый образ',
  60: 'Новые привычки',
  90: 'New Human',
};

export type Shot = 'front' | 'profile' | 'full';
export const SHOTS: { id: Shot; label: string; hint: string }[] = [
  { id: 'front', label: 'Анфас', hint: 'лицо прямо, волосы убраны, без макияжа' },
  { id: 'profile', label: 'Профиль', hint: 'голова повёрнута ровно в сторону' },
  { id: 'full', label: 'В полный рост', hint: 'стоя, руки вдоль тела' },
];

export const AREAS: { id: string; label: string }[] = [
  { id: 'hair', label: 'Волосы' },
  { id: 'skin', label: 'Кожа и уход' },
  { id: 'color', label: 'Цветотип и палитра' },
  { id: 'wardrobe', label: 'Гардероб' },
  { id: 'makeup', label: 'Макияж / груминг' },
  { id: 'posture', label: 'Осанка' },
  { id: 'gait', label: 'Походка' },
  { id: 'voice', label: 'Голос' },
  { id: 'presence', label: 'Самопрезентация' },
];
export const LEVELS = ['Пока нет', 'В процессе', 'Получилось'] as const;

export type Family = 'spring' | 'summer' | 'autumn' | 'winter';
export type Season = {
  id: string;
  name: string;
  family: Family;
  about: string;
  /** Цвет рамки в тесте — самый характерный для сезона */
  signature: string;
  palette: string[];
  avoid: string[];
  metals: string;
  hair: string;
  makeup: string;
};

export const SEASONS: Season[] = [
  {
    id: 'light-spring',
    name: 'Светлая весна',
    family: 'spring',
    about: 'Светлая, тёплая и чистая внешность: лёгкие, прозрачные и тёплые оттенки.',
    signature: '#FFB7A5',
    palette: ['#FFE5B4', '#FFB7A5', '#F7CAC9', '#B5E3D8', '#9ED9F0', '#F4D06F', '#C9E4A6', '#E8C39E', '#FFF4E0', '#A7C7E7'],
    avoid: ['#000000', '#4B0F2E', '#556B2F', '#708090'],
    metals: 'светлое золото',
    hair: 'золотистый блонд, медовый, светлая карамель',
    makeup: 'персиковые румяна, коралловая и тёплая розовая помада, светло-коричневые тени',
  },
  {
    id: 'warm-spring',
    name: 'Тёплая весна',
    family: 'spring',
    about: 'Главное — тепло: золотистые, сочные и солнечные оттенки.',
    signature: '#FF7F50',
    palette: ['#FF7F50', '#FFA500', '#FFD700', '#9ACD32', '#40E0D0', '#E9967A', '#C68E17', '#FFF8DC', '#D2691E', '#20B2AA'],
    avoid: ['#000000', '#C0C0C0', '#FF00FF', '#191970'],
    metals: 'золото, бронза',
    hair: 'золотисто-рыжий, медный, карамель',
    makeup: 'персик, коралл, тёплый бронзер',
  },
  {
    id: 'bright-spring',
    name: 'Яркая весна',
    family: 'spring',
    about: 'Контрастная и сияющая внешность: чистые, яркие, чуть тёплые цвета.',
    signature: '#FF6F61',
    palette: ['#FF4040', '#FF6F61', '#FFD300', '#00A86B', '#00BFFF', '#7B68EE', '#FF69B4', '#FFFFF0', '#1F3A93', '#2F2F2F'],
    avoid: ['#C8B6A6', '#8B8589', '#9E7B65', '#B4A7D6'],
    metals: 'золото; блестящее серебро тоже подходит',
    hair: 'тёплый каштан, золотой блонд с контрастом',
    makeup: 'яркий коралл, чистый розовый, чёткие брови',
  },
  {
    id: 'light-summer',
    name: 'Светлое лето',
    family: 'summer',
    about: 'Светлая, холодная и мягкая внешность: пастель с голубым подтоном.',
    signature: '#B0C4DE',
    palette: ['#E6E6FA', '#B0C4DE', '#F4C2C2', '#AFEEEE', '#D8BFD8', '#C1E1C1', '#F0F8FF', '#B5C7D3', '#DDA0DD', '#9FB6CD'],
    avoid: ['#FF8C00', '#000000', '#8B4513', '#FFD700'],
    metals: 'серебро, белое золото',
    hair: 'пепельный блонд, светло-русый',
    makeup: 'розовые румяна, нюдово-розовая помада, серо-коричневые тени',
  },
  {
    id: 'cool-summer',
    name: 'Холодное лето',
    family: 'summer',
    about: 'Главное — холод: прохладные, приглушённые и ягодные оттенки.',
    signature: '#4682B4',
    palette: ['#4682B4', '#6A5ACD', '#DB7093', '#B3446C', '#5F9EA0', '#708090', '#E0B0FF', '#2E8B57', '#F5F5F5', '#36454F'],
    avoid: ['#FF8C00', '#DAA520', '#8B4513', '#FFFF00'],
    metals: 'серебро, платина',
    hair: 'холодный русый, пепельно-каштановый',
    makeup: 'малиновый, ягодный, холодный розовый',
  },
  {
    id: 'soft-summer',
    name: 'Мягкое лето',
    family: 'summer',
    about: 'Мягкая, приглушённая внешность: пыльные, дымчатые прохладные цвета.',
    signature: '#B5838D',
    palette: ['#8E9AAF', '#A3B18A', '#B5838D', '#6D6875', '#9AA5B1', '#C9ADA7', '#5E6472', '#7A9E9F', '#E5E5E5', '#4A4E69'],
    avoid: ['#000000', '#FF4500', '#FFFF00', '#FF00FF'],
    metals: 'матовое серебро, белое золото',
    hair: 'холодный русый, светло-каштановый',
    makeup: 'пыльная роза, мягкие серо-коричневые тени',
  },
  {
    id: 'soft-autumn',
    name: 'Мягкая осень',
    family: 'autumn',
    about: 'Мягкая и тёплая внешность: природные, припылённые тёплые оттенки.',
    signature: '#A0785A',
    palette: ['#C8AD7F', '#A0785A', '#C08081', '#8A9A5B', '#6B8E7F', '#D2B48C', '#9C6644', '#E3C9A8', '#7D6B5D', '#5F7161'],
    avoid: ['#000000', '#FF00FF', '#00FFFF', '#FFFFFF'],
    metals: 'матовое золото, бронза',
    hair: 'тёплый русый, мягкая карамель',
    makeup: 'персиково-бежевый, тёплая роза, мягкий коричневый',
  },
  {
    id: 'warm-autumn',
    name: 'Тёплая осень',
    family: 'autumn',
    about: 'Главное — тепло: насыщенные пряные оттенки — ржавчина, горчица, олива.',
    signature: '#B7410E',
    palette: ['#B7410E', '#CC7722', '#808000', '#8B4513', '#DAA520', '#556B2F', '#E2725B', '#F5DEB3', '#008080', '#800000'],
    avoid: ['#FF69B4', '#000000', '#C0C0C0', '#E6E6FA'],
    metals: 'золото, медь, бронза',
    hair: 'медный, рыжий, золотисто-каштановый',
    makeup: 'терракота, кирпичная помада, бронзовые тени',
  },
  {
    id: 'deep-autumn',
    name: 'Тёмная осень',
    family: 'autumn',
    about: 'Глубокая и тёплая внешность: тёмные, насыщенные, тёплые цвета.',
    signature: '#7B3F00',
    palette: ['#3B2F2F', '#7B3F00', '#800020', '#B22222', '#355E3B', '#C9A227', '#014421', '#D2691E', '#F3E5AB', '#1C3D5A'],
    avoid: ['#FFC0CB', '#E6E6FA', '#C0C0C0', '#FFFFE0'],
    metals: 'античное золото, медь',
    hair: 'тёмный шоколад, тёплый каштан',
    makeup: 'кирпич, тёплая слива, бронза',
  },
  {
    id: 'deep-winter',
    name: 'Тёмная зима',
    family: 'winter',
    about: 'Глубокая и холодная внешность: тёмные, насыщенные, контрастные цвета.',
    signature: '#191970',
    palette: ['#000000', '#FFFFFF', '#8B0000', '#4B0082', '#006400', '#191970', '#800080', '#DC143C', '#2F4F4F', '#C0C0C0'],
    avoid: ['#F5DEB3', '#FFA07A', '#D2B48C', '#9ACD32'],
    metals: 'серебро, платина, белое золото',
    hair: 'холодный тёмный шоколад, чёрный',
    makeup: 'винный, ягодный, графитовые тени',
  },
  {
    id: 'cool-winter',
    name: 'Холодная зима',
    family: 'winter',
    about: 'Главное — холод: ледяные, чистые, синие и розовые оттенки.',
    signature: '#C2185B',
    palette: ['#0000CD', '#C2185B', '#00008B', '#50C878', '#E0115F', '#FFFFFF', '#000000', '#DDEEFF', '#7851A9', '#36454F'],
    avoid: ['#FF8C00', '#C68E17', '#F5DEB3', '#808000'],
    metals: 'серебро, платина',
    hair: 'холодный тёмный, пепельный, иссиня-чёрный',
    makeup: 'фуксия, холодный красный, серебристые тени',
  },
  {
    id: 'bright-winter',
    name: 'Яркая зима',
    family: 'winter',
    about: 'Самая контрастная внешность: чистые, яркие и ледяные цвета.',
    signature: '#0047AB',
    palette: ['#FF0000', '#FF1493', '#0047AB', '#00C78C', '#FFFF33', '#000000', '#FFFFFF', '#8A2BE2', '#00CED1', '#E0FFFF'],
    avoid: ['#C3B091', '#B5838D', '#A0785A', '#8E9AAF'],
    metals: 'серебро; блестящее золото тоже подходит',
    hair: 'тёмный с холодным отливом, контрастные оттенки',
    makeup: 'чистый красный, фуксия, чёткая стрелка',
  },
];

export const seasonById = (id: string | null | undefined) => SEASONS.find((s) => s.id === id) ?? null;

/** Тест: два вопроса по рамкам (тепло/холод, светлое/глубокое) → семейство, потом выбор из трёх сезонов семейства. */
export type DrapeRound = { a: { color: string; label: string }; b: { color: string; label: string } };
export const TEMPERATURE_ROUNDS: DrapeRound[] = [
  { a: { color: '#D4AF37', label: 'Золото' }, b: { color: '#C0C0C0', label: 'Серебро' } },
  { a: { color: '#FFB07C', label: 'Персик' }, b: { color: '#F4A6C8', label: 'Холодный розовый' } },
  { a: { color: '#E25822', label: 'Томатный' }, b: { color: '#C71585', label: 'Малиновый' } },
];
export const DEPTH_ROUNDS: DrapeRound[] = [
  { a: { color: '#F5E6CA', label: 'Сливочный' }, b: { color: '#3B2F2F', label: 'Тёмный шоколад' } },
  { a: { color: '#B0C4DE', label: 'Светло-голубой' }, b: { color: '#191970', label: 'Тёмно-синий' } },
  { a: { color: '#F4C2C2', label: 'Пудровый' }, b: { color: '#800020', label: 'Бордо' } },
];

export function familyOf(warm: boolean, light: boolean): Family {
  if (warm) return light ? 'spring' : 'autumn';
  return light ? 'summer' : 'winter';
}
export const FAMILY_LABEL: Record<Family, string> = { spring: 'Весна', summer: 'Лето', autumn: 'Осень', winter: 'Зима' };

/** Полезные материалы — вместо хаотичных уроков из соцсетей. */
export const RESOURCES: { title: string; subtitle: string; url: string }[] = [
  { title: 'Lisa Eldridge — школа макияжа', subtitle: 'естественный, вечерний и редакционный макияж', url: 'https://www.youtube.com/results?search_query=Lisa+Eldridge+tutorial' },
  { title: 'Alex Costa — мужской стиль', subtitle: 'стрижки, укладки, уход, гардероб', url: 'https://www.youtube.com/results?search_query=Alex+Costa+style' },
  { title: 'Pinterest — доска нового образа', subtitle: 'причёски, образы, аксессуары', url: 'https://www.pinterest.com/search/pins/?q=makeover%20inspiration' },
];

/** Визуальные направления образа (ИИ-разбор выбирает одно). */
export const STYLE_DIRECTIONS: Record<string, { name: string; about: string }> = {
  'quiet-luxury': { name: 'Quiet Luxury', about: 'спокойная дорогая классика: качество, крой, сдержанные цвета' },
  'clean-aesthetic': { name: 'Clean Aesthetic', about: 'свежесть и простота: светлые базовые вещи, ухоженность без лишнего' },
  'dark-feminine': { name: 'Dark Feminine', about: 'глубокие цвета, выразительность, загадка' },
  'avant-garde': { name: 'Avant-garde', about: 'смелые формы и акценты, образ как высказывание' },
  'masculine-power': { name: 'Masculine Power', about: 'сила и собранность: чёткий силуэт, структура, минимум деталей' },
  'modern-gentleman': { name: 'Modern Gentleman', about: 'современная классика: аккуратность, хорошая посадка, детали' },
};

export const AI_CONFIDENCE: Record<string, string> = { low: 'низкая уверенность', medium: 'средняя уверенность', high: 'высокая уверенность' };
export const AI_TRAITS = {
  undertone: { warm: 'тёплый', cool: 'холодный', neutral: 'нейтральный' } as Record<string, string>,
  contrast: { low: 'низкий', medium: 'средний', high: 'высокий' } as Record<string, string>,
  depth: { light: 'светлая', medium: 'средняя', deep: 'глубокая' } as Record<string, string>,
  chroma: { soft: 'мягкая', medium: 'средняя', bright: 'яркая' } as Record<string, string>,
};
