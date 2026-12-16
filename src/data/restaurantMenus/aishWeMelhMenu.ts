import { SeedProductEntry } from '../baseSeedProducts';

const AISH_MERCHANT_ID = 'matrouh-rest-aish-we-melh';
const AISH_MERCHANT_NAME = 'مطعم عيش وملح';

function aishItem(
  slug: string,
  name: string,
  menuCategory: string,
  basePrice: number,
  imageUrl: string,
  description: string,
  options?: {
    isBestSeller?: boolean;
    unitLabel?: string;
  }
): SeedProductEntry {
  return {
    id: `aish_melh_${slug}`,
    name,
    description,
    category: 'restaurants_cafes',
    menuCategory,
    merchantId: AISH_MERCHANT_ID,
    merchantShopName: AISH_MERCHANT_NAME,
    basePrice,
    costPrice: Math.round(basePrice * 0.72),
    stock: 100,
    unitLabel: options?.unitLabel ?? 'رغيف',
    imageUrl,
    isBestSeller: Boolean(options?.isBestSeller),
    isOnOffer: false,
    active: true,
    soldCount: options?.isBestSeller ? 165 : 58,
  };
}

/**
 * Complete verified menu for مطعم عيش وملح (3AISH & MEL7 — 01029525830)
 * 26 items across 4 sections:
 * - سندوتشات لحوم وفراخ (11)
 * - سندوتشات البرجر (5)
 * - جبن وبيض وبطاطس (8)
 * - سندوتشات حلو بالكريمة (2)
 */
export const AISH_WE_MELH_MENU_PRODUCTS: SeedProductEntry[] = [
  // ── 1. سندوتشات لحوم وفراخ (11 — عيش فينو طازج) ──
  aishItem(
    'liver_alexandrian',
    'رغيف كبده اسكندراني',
    'سندوتشات لحوم وفراخ',
    20,
    '/assets/menus/abu-hamama/sub-liver.webp',
    'رغيف فينو طازج محشو كبدة إسكندراني ساخنة متبلة بالفلفل الأخضر والثوم والكمون على طريقة عيش وملح.',
    { isBestSeller: true }
  ),
  aishItem(
    'chicken_pane',
    'رغيف فراخ بانيه',
    'سندوتشات لحوم وفراخ',
    30,
    '/src/assets/images/fino_pane_sub_1797413346256.jpg',
    'رغيف فينو طازج محشو فراخ بانيه ذهبية مقرمشة وساخنة مع الخس والمخلل والصوص.',
    { isBestSeller: true }
  ),
  aishItem(
    'kebab_halla',
    'رغيف كباب حلة',
    'سندوتشات لحوم وفراخ',
    25,
    '/assets/restaurants/ezzat-sandwiches/kebab_halla.webp',
    'رغيف فينو طازج محشو كباب حلة ساخن بقطع اللحم الطرية المتبلة وصوص البصل المكرمل.',
    { isBestSeller: true }
  ),
  aishItem(
    'sausage_alexandrian',
    'رغيف سجق إسكندراني',
    'سندوتشات لحوم وفراخ',
    25,
    '/assets/menus/abu-hamama/sub-sausage.webp',
    'رغيف فينو طازج محشو سجق إسكندراني بلدي ساخن بالخلطة والفلفل والطماطم.',
    { isBestSeller: true }
  ),
  aishItem(
    'fried_kofta',
    'رغيف كفتة محمرة',
    'سندوتشات لحوم وفراخ',
    30,
    '/src/assets/images/fino_kofta_sub_1797413345018.jpg',
    'رغيف فينو طازج محشو كفتة لحم بلدي محمرة ساخنة بالطحينة والبقدونس بتوابل عيش وملح الخاصة.'
  ),
  aishItem(
    'sosis',
    'رغيف سوسيس',
    'سندوتشات لحوم وفراخ',
    25,
    '/assets/menus/abu-hamama/sub-sausage.webp',
    'رغيف فينو طازج محشو سوسيس مشوح ساخن بالفلفل والصوص.'
  ),
  aishItem(
    'brain_pane',
    'رغيف مخ بانيه',
    'سندوتشات لحوم وفراخ',
    35,
    '/src/assets/images/fino_pane_sub_1797413346256.jpg',
    'رغيف فينو طازج محشو مخ بانيه مقلي مقرمش من الخارج وطري من الداخل بخلطة مميزة.',
    { isBestSeller: true }
  ),
  aishItem(
    'chicken_crispy',
    'رغيف فراخ كرسبي',
    'سندوتشات لحوم وفراخ',
    30,
    '/src/assets/images/fino_pane_sub_1797413346256.jpg',
    'رغيف فينو طازج محشو قطع فراخ كرسبي مقرمشة بتتبيلة لذيذة مع الخس والمخلل والمايونيز.',
    { isBestSeller: true }
  ),
  aishItem(
    'shawarma_beef',
    'شاورما لحمة',
    'سندوتشات لحوم وفراخ',
    30,
    '/src/assets/images/fino_shawarma_sub_1797413345121.jpg',
    'سندوتش فينو أو كيزر طازج محشو شاورما لحمة متبلة ومشوية ساخنة مع الطحينة والبقدونس والطماطم.',
    { isBestSeller: true, unitLabel: 'سندوتش' }
  ),
  aishItem(
    'shawarma_chicken',
    'شاورما فراخ',
    'سندوتشات لحوم وفراخ',
    30,
    '/src/assets/images/fino_shish_sub_1797413344557.jpg',
    'سندوتش فينو أو كيزر طازج محشو شاورما فراخ ساخنة متبلة بتوابل الشاورما الأصلية مع الصوص.',
    { isBestSeller: true, unitLabel: 'سندوتش' }
  ),
  aishItem(
    'shish_tawook',
    'شيش طاووك',
    'سندوتشات لحوم وفراخ',
    30,
    '/src/assets/images/fino_shish_sub_1797413344557.jpg',
    'سندوتش فينو طازج محشو شيش طاووك مشوي بقطع صدور الدجاج المتبلة والفلفل الألوان والصوص.',
    { unitLabel: 'سندوتش' }
  ),

  // ── 2. سندوتشات البرجر (5 — عيش كيزر بالسمسم) ──
  aishItem(
    'burger_plain',
    'رغيف بورجر سادة',
    'سندوتشات البرجر',
    30,
    '/assets/menus/arous-el-sham/burger-beef.webp',
    'رغيف كيزر طازج محشو برجر لحم مشوي ساخن مع الخس والطماطم والصوص.'
  ),
  aishItem(
    'burger_egg',
    'رغيف بورجر بالبيض',
    'سندوتشات البرجر',
    40,
    '/assets/menus/arous-el-sham/burger-beef.webp',
    'رغيف كيزر طازج محشو برجر لحم مشوي ساخن مع بيضة مقلية طازجة وصوص غني.'
  ),
  aishItem(
    'burger_cheese',
    'رغيف بورجر بالجبنه',
    'سندوتشات البرجر',
    40,
    '/assets/menus/arous-el-sham/burger-cheese-beef.webp',
    'رغيف كيزر طازج محشو برجر لحم مشوي ساخن مغطى بشريحة جبنة سايحة لذيذة.',
    { isBestSeller: true }
  ),
  aishItem(
    'burger_max',
    'رغيف بورجر ماكس',
    'سندوتشات البرجر',
    50,
    '/assets/menus/arous-el-sham/burger-double-cheese-beef.webp',
    'رغيف كيزر طازج محشو برجر ماكس مشبع بإضافات غنية من الجبنة والبيض والصوصات الخاصة.',
    { isBestSeller: true }
  ),
  aishItem(
    'burger_chicken',
    'رغيف بورجر فراخ',
    'سندوتشات البرجر',
    30,
    '/assets/menus/arous-el-sham/burger-chicken.webp',
    'رغيف كيزر طازج محشو برجر فراخ مقرمش ساخن مع خس وطماطم وصوص مايونيز.'
  ),

  // ── 3. جبن وبيض وبطاطس (8) ──
  aishItem(
    'eggs_pastrami',
    'رغيف بيض بالبسطرمة',
    'جبن وبيض وبطاطس',
    20,
    '/assets/menus/abu-hamama/sub-eggs-pastrami.webp',
    'رغيف بيض طازج مقلي بالبسطرمة البلدي ساخن ولذيذ.',
    { isBestSeller: true }
  ),
  aishItem(
    'roumy_cheese_premium',
    'رغيف جبنة رومى ممتاز',
    'جبن وبيض وبطاطس',
    20,
    '/assets/restaurants/ezzat-sandwiches/cold_cheese.webp',
    'رغيف جبنة رومي ممتازة طازجة في عيش فينو طري.'
  ),
  aishItem(
    'white_cheese_tomato',
    'رغيف جبنه بيضاء بالطماطم',
    'جبن وبيض وبطاطس',
    15,
    '/assets/menus/abu-hamama/sub-cheese-tomato.webp',
    'رغيف جبنة بيضاء طازجة مع شرائح الطماطم الطازجة للفطار أو العشاء.'
  ),
  aishItem(
    'triangle_nesto_cheese',
    'رغيف جبنه مثلثات نستون',
    'جبن وبيض وبطاطس',
    15,
    '/assets/restaurants/ezzat-sandwiches/cold_cheese.webp',
    'رغيف جبنة مثلثات نستون كريمية ناعمة في عيش طازج.'
  ),
  aishItem(
    'kiri_cheese',
    'رغيف جبنه كيرى',
    'جبن وبيض وبطاطس',
    15,
    '/assets/restaurants/ezzat-sandwiches/cold_cheese.webp',
    'رغيف جبنة كيري كريمي غنية في عيش طازج.'
  ),
  aishItem(
    'fried_cheese',
    'جبنه مقلية',
    'جبن وبيض وبطاطس',
    20,
    '/assets/restaurants/ezzat-sandwiches/fried_cheese.webp',
    'سندوتش جبنة مقلية مقرمشة من الخارج وسايحة من الداخل.',
    { isBestSeller: true, unitLabel: 'سندوتش' }
  ),
  aishItem(
    'fries_sandwich',
    'سندوتش بطاطس',
    'جبن وبيض وبطاطس',
    15,
    '/assets/menus/abu-hamama/sub-fries-fino.webp',
    'سندوتش بطاطس محمرة مقرمشة وساخنة بتتبيلة خفيفة.',
    { unitLabel: 'سندوتش' }
  ),
  aishItem(
    'fries_packet',
    'باكت بطاطس',
    'جبن وبيض وبطاطس',
    25,
    '/assets/menus/abu-hamama/side-fries-packet.webp',
    'باكت بطاطس محمرة مقرمشة ساخنة حجم مشبع.',
    { unitLabel: 'باكت' }
  ),

  // ── 4. سندوتشات حلو بالكريمة (2) ──
  aishItem(
    'sweet_cream_sandwich',
    'رغيف حلو ( عسل - مربى - حلاوة بالكريمة )',
    'سندوتشات حلو بالكريمة',
    15,
    '/assets/restaurants/ezzat-sandwiches/sakalance_cream.webp',
    'رغيف حلو بالكريمة الطازجة (اختر عسل أو مربى أو حلاوة بالكريمة واكتب اختيارك في الملاحظات).'
  ),
  aishItem(
    'cocktail_cream',
    'رغيف كوكتيل بالكريمة',
    'سندوتشات حلو بالكريمة',
    25,
    '/assets/restaurants/ezzat-sandwiches/sakalance_cream.webp',
    'رغيف كوكتيل بالكريمة الغني (عسل ومربى وحلاوة بالكريمة الطازجة — سكلانس).',
    { isBestSeller: true }
  ),
];
