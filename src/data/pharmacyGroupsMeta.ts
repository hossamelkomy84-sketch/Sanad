export type PharmacyGroupId =
  | 'shop_by_symptoms'
  | 'vitamins_supplements'
  | 'daily_care'
  | 'sexual_health'
  | 'hair_care'
  | 'mother_baby'
  | 'painkillers'
  | 'cold_flu'
  | 'allergy'
  | 'digestive'
  | 'dermatology'
  | 'smoking_cessation'
  | 'diabetes'
  | 'cardiology'
  | 'antibiotics'
  | 'oral_care'
  | 'womens_health'
  | 'eye_drops'
  | 'hemorrhoids'
  | 'insomnia'
  | 'asthma'
  | 'bones'
  | 'ear_drops'
  | 'psychiatric'
  | 'urology'
  | 'vaccines'
  | 'devices_care';

export interface PharmacySubCategoryMeta {
  id: string;
  labelAr: string;
  groupId: PharmacyGroupId;
  iconKey: string;
  accentBg: string;
  accentText: string;
}

export interface PharmacyGroupMeta {
  id: PharmacyGroupId;
  labelAr: string;
  shortDescAr: string;
  iconKey: string;
  gradient: string;
  badgeBg: string;
  badgeText: string;
  subCategories: PharmacySubCategoryMeta[];
}

export const PHARMACY_DEVICES_SUB_LABEL = 'أجهزة طبية وعناية صحية';

export const PHARMACY_GROUPS: PharmacyGroupMeta[] = [
  {
    id: 'shop_by_symptoms',
    labelAr: 'تسوق حسب الأعراض',
    shortDescAr: 'البرد والكحة، الصداع والألم، إدارة الوزن، مناعة الأطفال، دعم المناعة، جفاف العين، والجهاز الهضمي',
    iconKey: 'shop_by_symptoms_pulse',
    gradient: 'from-emerald-600 to-teal-700',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    subCategories: [
      { id: 'sym_cold_cough', labelAr: 'البرد والكحة', groupId: 'shop_by_symptoms', iconKey: 'symptom_cold_thermometer', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'sym_headache_pain', labelAr: 'الصداع والألم', groupId: 'shop_by_symptoms', iconKey: 'symptom_headache_bolt', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'sym_weight', labelAr: 'إدارة الوزن', groupId: 'shop_by_symptoms', iconKey: 'symptom_weight_scale', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'sym_kids_immunity', labelAr: 'مناعة الأطفال', groupId: 'shop_by_symptoms', iconKey: 'symptom_kids_shield', accentBg: 'bg-pink-100', accentText: 'text-pink-700' },
      { id: 'sym_immunity_boost', labelAr: 'دعم المناعة', groupId: 'shop_by_symptoms', iconKey: 'symptom_immune_spark', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
      { id: 'sym_dry_eye', labelAr: 'جفاف العين', groupId: 'shop_by_symptoms', iconKey: 'symptom_eye_moisture', accentBg: 'bg-cyan-100', accentText: 'text-cyan-700' },
      { id: 'sym_digestive', labelAr: 'الجهاز الهضمي', groupId: 'shop_by_symptoms', iconKey: 'symptom_stomach_calm', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
    ],
  },
  {
    id: 'vitamins_supplements',
    labelAr: 'الفيتامينات والمكملات الغذائية',
    shortDescAr: 'فيتامينات متعددة، فيتامين د والكالسيوم والعظام، الأعصاب والمخ والتركيز، المناعة والحديد والأنيميا، وفيتامينات الشعر والبشرة والخصوبة',
    iconKey: 'vitamins_care_capsule',
    gradient: 'from-amber-500 to-orange-600',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    subCategories: [
      { id: 'vs_multi', labelAr: 'فيتامينات متعددة', groupId: 'vitamins_supplements', iconKey: 'multi_vitamins_spark', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'vs_bone', labelAr: 'فيتامين د والكالسيوم والعظام', groupId: 'vitamins_supplements', iconKey: 'bone_vitd_sun', accentBg: 'bg-orange-100', accentText: 'text-orange-700' },
      { id: 'vs_nerve', labelAr: 'الأعصاب والمخ والتركيز', groupId: 'vitamins_supplements', iconKey: 'brain_nerve_pulse', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'vs_immune', labelAr: 'المناعة والحديد والأنيميا', groupId: 'vitamins_supplements', iconKey: 'immune_iron_shield', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
      { id: 'vs_beauty', labelAr: 'فيتامينات الشعر والبشرة والخصوبة', groupId: 'vitamins_supplements', iconKey: 'hair_beauty_leaf', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
    ],
  },
  {
    id: 'daily_care',
    labelAr: 'العناية اليومية',
    shortDescAr: 'العناية بالجسم ومزيلات العرق، العناية بالفم والأسنان، العناية الشخصية والنسائية، الحلاقة وإزالة الشعر، ومعطرات الجو ومبيدات الحشرات',
    iconKey: 'daily_care_essentials',
    gradient: 'from-cyan-600 to-teal-700',
    badgeBg: 'bg-cyan-50',
    badgeText: 'text-cyan-700',
    subCategories: [
      { id: 'dc_body', labelAr: 'العناية بالجسم', groupId: 'daily_care', iconKey: 'daily_body_bottle', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
      { id: 'dc_oral', labelAr: 'العناية بالفم والأسنان', groupId: 'daily_care', iconKey: 'daily_tooth_sparkle', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'dc_personal', labelAr: 'العناية الشخصية والنسائية', groupId: 'daily_care', iconKey: 'daily_personal_leaf', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'dc_shaving', labelAr: 'الحلاقة وإزالة الشعر', groupId: 'daily_care', iconKey: 'daily_razor_glide', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'dc_home', labelAr: 'معطرات الجو ومبيدات الحشرات', groupId: 'daily_care', iconKey: 'daily_air_spray', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
    ],
  },
  {
    id: 'sexual_health',
    labelAr: 'الصحة الجنسية',
    shortDescAr: 'الواقي الذكري، الضعف الجنسي وأدوية الانتصاب، المزلقات والجل الحميمي، المكملات والخصوبة، ومنع الحمل وتنظيم الأسرة',
    iconKey: 'sexual_health_care',
    gradient: 'from-slate-700 to-indigo-800',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    subCategories: [
      { id: 'sh_condoms', labelAr: 'الواقي الذكري', groupId: 'sexual_health', iconKey: 'condom_shield', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'sh_ed', labelAr: 'الضعف الجنسي وأدوية الانتصاب', groupId: 'sexual_health', iconKey: 'vitality_bolt', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'sh_lubricants', labelAr: 'المزلقات والجل الحميمي', groupId: 'sexual_health', iconKey: 'intimate_gel_drop', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'sh_fertility', labelAr: 'المكملات والخصوبة', groupId: 'sexual_health', iconKey: 'fertility_capsules', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
      { id: 'sh_contraceptives', labelAr: 'منع الحمل وتنظيم الأسرة', groupId: 'sexual_health', iconKey: 'family_planning_pack', accentBg: 'bg-purple-100', accentText: 'text-purple-700' },
    ],
  },
  {
    id: 'hair_care',
    labelAr: 'العناية بالشعر',
    shortDescAr: 'شامبو الشعر، بلسم وماسك، معالجات الشعر وفروة الرأس، تصفيف الشعر والزيوت، والصبغات والحناء',
    iconKey: 'hair_care_sparkle',
    gradient: 'from-fuchsia-600 to-purple-700',
    badgeBg: 'bg-fuchsia-50',
    badgeText: 'text-fuchsia-700',
    subCategories: [
      { id: 'hc_shampoo', labelAr: 'شامبو الشعر', groupId: 'hair_care', iconKey: 'hair_shampoo_bottle', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'hc_cond_mask', labelAr: 'بلسم وماسك', groupId: 'hair_care', iconKey: 'hair_mask_jar', accentBg: 'bg-fuchsia-100', accentText: 'text-fuchsia-700' },
      { id: 'hc_treatments', labelAr: 'معالجات الشعر وفروة الرأس', groupId: 'hair_care', iconKey: 'hair_scalp_serum', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
      { id: 'hc_styling_oil', labelAr: 'تصفيف الشعر والزيوت', groupId: 'hair_care', iconKey: 'hair_styling_oil', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'hc_dyes', labelAr: 'الصبغات والحناء', groupId: 'hair_care', iconKey: 'hair_dye_brush', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
    ],
  },
  {
    id: 'mother_baby',
    labelAr: 'العناية بالأم والطفل',
    shortDescAr: 'حليب وطعام الأطفال، الحفاضات والمناديل المبللة، مستلزمات العناية بالطفل، ملحقات الطفل، والعناية بالأم',
    iconKey: 'mother_baby_care',
    gradient: 'from-pink-500 to-rose-600',
    badgeBg: 'bg-pink-50',
    badgeText: 'text-pink-700',
    subCategories: [
      { id: 'mb_formula_food', labelAr: 'حليب وطعام الأطفال', groupId: 'mother_baby', iconKey: 'baby_bottle_milk', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'mb_diapers_wipes', labelAr: 'الحفاضات والمناديل المبللة', groupId: 'mother_baby', iconKey: 'baby_diaper', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
      { id: 'mb_baby_care', labelAr: 'مستلزمات العناية بالطفل', groupId: 'mother_baby', iconKey: 'baby_lotion_care', accentBg: 'bg-violet-100', accentText: 'text-violet-700' },
      { id: 'mb_baby_accessories', labelAr: 'ملحقات الطفل', groupId: 'mother_baby', iconKey: 'baby_pacifier', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'mb_mom_care', labelAr: 'العناية بالأم', groupId: 'mother_baby', iconKey: 'mom_nursing_care', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
    ],
  },
  {
    id: 'painkillers',
    labelAr: 'المسكنات و مضاد الالتهاب وخوافض الحرارة',
    shortDescAr: 'مسكنات الألم، مضادات النقرس، الكمادات، الصداع النصفي، باسط العضلات، ومضادات التورم',
    iconKey: 'pain_relief',
    gradient: 'from-blue-700 to-indigo-800',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    subCategories: [
      { id: 'pain_gout', labelAr: 'مضادات النقرس', groupId: 'painkillers', iconKey: 'gout_joint', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'pain_analgesics', labelAr: 'المسكنات', groupId: 'painkillers', iconKey: 'analgesic_pill', accentBg: 'bg-blue-100', accentText: 'text-blue-700' },
      { id: 'pain_compresses', labelAr: 'الكمادات', groupId: 'painkillers', iconKey: 'cooling_pad', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'pain_migraine', labelAr: 'مسكنات الصداع النصفي', groupId: 'painkillers', iconKey: 'migraine_calm', accentBg: 'bg-violet-100', accentText: 'text-violet-700' },
      { id: 'pain_muscle', labelAr: 'مسكن وباسط للعضلات', groupId: 'painkillers', iconKey: 'muscle_relax', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'pain_swelling', labelAr: 'مضاد للتورمات والألتهابات', groupId: 'painkillers', iconKey: 'anti_swelling', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
    ],
  },
  {
    id: 'cold_flu',
    labelAr: 'أدوية البرد والانفلونزا',
    shortDescAr: 'علاج نزلات البرد والسعال، احتقان الأنف، غسول الأنف، الجيوب الأنفية، واحتقان الحلق',
    iconKey: 'cold_flu_shield',
    gradient: 'from-sky-600 to-blue-700',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
    subCategories: [
      { id: 'cold_flu_meds', labelAr: 'أدوية البرد والانفلونزا', groupId: 'cold_flu', iconKey: 'cold_flu_shield', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'cold_cough', labelAr: 'علاج السعال', groupId: 'cold_flu', iconKey: 'cough_syrup', accentBg: 'bg-cyan-100', accentText: 'text-cyan-700' },
      { id: 'cold_nasal_congestion', labelAr: 'علاج احتقان الأنف', groupId: 'cold_flu', iconKey: 'nasal_decongest', accentBg: 'bg-blue-100', accentText: 'text-blue-700' },
      { id: 'cold_nasal_wash', labelAr: 'غسول للأنف', groupId: 'cold_flu', iconKey: 'nasal_wash', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
      { id: 'cold_sinus', labelAr: 'علاج الجيوب الأنفية', groupId: 'cold_flu', iconKey: 'sinus_relief', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'cold_throat', labelAr: 'علاج احتقان الحلق', groupId: 'cold_flu', iconKey: 'throat_soothe', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
    ],
  },
  {
    id: 'allergy',
    labelAr: 'مضادات الحساسية',
    shortDescAr: 'أدوية الحساسية التي لا تسبب النعاس ومضادات الحساسية المسببة للنعاس',
    iconKey: 'allergy_shield',
    gradient: 'from-purple-600 to-indigo-700',
    badgeBg: 'bg-purple-50',
    badgeText: 'text-purple-700',
    subCategories: [
      { id: 'allergy_non_drowsy', labelAr: 'لا يسبب النعاس', groupId: 'allergy', iconKey: 'allergy_awake', accentBg: 'bg-purple-100', accentText: 'text-purple-700' },
      { id: 'allergy_drowsy', labelAr: 'يسبب النعاس', groupId: 'allergy', iconKey: 'allergy_drowsy', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
    ],
  },
  {
    id: 'digestive',
    labelAr: 'الصحة الهضمية',
    shortDescAr: 'مضادات الإسهال والقيء، القرحة والحموضة، التقلصات، الملينات، وأدوية الكبد',
    iconKey: 'digestive_stomach',
    gradient: 'from-teal-600 to-cyan-700',
    badgeBg: 'bg-teal-50',
    badgeText: 'text-teal-700',
    subCategories: [
      { id: 'dig_diarrhea', labelAr: 'مضاد للإسهال', groupId: 'digestive', iconKey: 'anti_diarrhea', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
      { id: 'dig_nausea', labelAr: 'مضاد للقيء والغثيان', groupId: 'digestive', iconKey: 'anti_nausea', accentBg: 'bg-cyan-100', accentText: 'text-cyan-700' },
      { id: 'dig_ulcer_acid', labelAr: 'مضادات القرحة والحموضة', groupId: 'digestive', iconKey: 'antacid_relief', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'dig_spasm', labelAr: 'مضاد للتقلصات', groupId: 'digestive', iconKey: 'anti_spasm', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
      { id: 'dig_laxatives', labelAr: 'الملينات', groupId: 'digestive', iconKey: 'laxative_flow', accentBg: 'bg-green-100', accentText: 'text-green-700' },
      { id: 'dig_liver', labelAr: 'أدوية أمراض الكبد', groupId: 'digestive', iconKey: 'liver_care', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
    ],
  },
  {
    id: 'dermatology',
    labelAr: 'أدوية الجلدية',
    shortDescAr: 'علاج حب الشباب، مسكنات موضعية، تساقط الشعر، الالتهابات، المرطبات، والجروح والحروق',
    iconKey: 'derm_skin',
    gradient: 'from-rose-500 to-pink-600',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    subCategories: [
      { id: 'derm_acne', labelAr: 'علاج حب الشباب', groupId: 'dermatology', iconKey: 'derm_acne', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'derm_topical_pain', labelAr: 'مسكنات موضعية', groupId: 'dermatology', iconKey: 'derm_topical_pain', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'derm_hair_loss', labelAr: 'علاج تساقط الشعر', groupId: 'dermatology', iconKey: 'derm_hair', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'derm_scars', labelAr: 'إزالة آثار الجروح والحروق', groupId: 'dermatology', iconKey: 'derm_scar', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'derm_inflammation', labelAr: 'علاج الالتهابات والإصابات الجلدية', groupId: 'dermatology', iconKey: 'derm_inflam', accentBg: 'bg-pink-100', accentText: 'text-pink-700' },
      { id: 'derm_moisturizers', labelAr: 'مرطبات الجلد', groupId: 'dermatology', iconKey: 'derm_moisturizer', accentBg: 'bg-cyan-100', accentText: 'text-cyan-700' },
      { id: 'derm_wounds_burns', labelAr: 'أدوية علاج الجروح والحروق الموضعية', groupId: 'dermatology', iconKey: 'derm_burn', accentBg: 'bg-orange-100', accentText: 'text-orange-700' },
    ],
  },
  {
    id: 'smoking_cessation',
    labelAr: 'الإقلاع عن التدخين',
    shortDescAr: 'بخاخات ولصقات وعلكة طبية للمساعدة على الإقلاع عن التدخين',
    iconKey: 'no_smoking',
    gradient: 'from-emerald-600 to-green-700',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    subCategories: [
      { id: 'smoking_quit_all', labelAr: 'الإقلاع عن التدخين', groupId: 'smoking_cessation', iconKey: 'no_smoking', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
    ],
  },
  {
    id: 'diabetes',
    labelAr: 'أدوية السكري',
    shortDescAr: 'أقراص تنظيم السكر بالدم، أقلام الحقن، وأنواع الأنسولين المبردة',
    iconKey: 'diabetes_drop',
    gradient: 'from-blue-600 to-indigo-700',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    subCategories: [
      { id: 'diabetes_meds', labelAr: 'أدوية السكري', groupId: 'diabetes', iconKey: 'diabetes_pills', accentBg: 'bg-blue-100', accentText: 'text-blue-700' },
      { id: 'diabetes_insulin', labelAr: 'الأنسولين', groupId: 'diabetes', iconKey: 'insulin_pen', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
    ],
  },
  {
    id: 'cardiology',
    labelAr: 'أدوية القلب والدم والضغط المرتفع',
    shortDescAr: 'الذبحة الصدرية، تجلط الدم، الكوليسترول، مدرات البول، وضغط الدم',
    iconKey: 'cardio_heart',
    gradient: 'from-red-600 to-rose-700',
    badgeBg: 'bg-red-50',
    badgeText: 'text-red-700',
    subCategories: [
      { id: 'cardio_angina', labelAr: 'الذبحة الصدرية', groupId: 'cardiology', iconKey: 'cardio_angina', accentBg: 'bg-red-100', accentText: 'text-red-700' },
      { id: 'cardio_arrhythmia', labelAr: 'علاج عدم انتظام ضربات القلب', groupId: 'cardiology', iconKey: 'cardio_ecg', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'cardio_clot', labelAr: 'علاج تجلط الدم', groupId: 'cardiology', iconKey: 'blood_drop_shield', accentBg: 'bg-red-100', accentText: 'text-red-700' },
      { id: 'cardio_circulation', labelAr: 'اضطرابات الدورة الدموية', groupId: 'cardiology', iconKey: 'circulation_flow', accentBg: 'bg-orange-100', accentText: 'text-orange-700' },
      { id: 'cardio_diuretics', labelAr: 'مدرات البول', groupId: 'cardiology', iconKey: 'diuretic_drop', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'cardio_failure', labelAr: 'علاج ضعف عضلة القلب', groupId: 'cardiology', iconKey: 'heart_strength', accentBg: 'bg-pink-100', accentText: 'text-pink-700' },
      { id: 'cardio_cholesterol', labelAr: 'علاج الكوليسترول المرتفع بالدم', groupId: 'cardiology', iconKey: 'cholesterol_gauge', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'cardio_hypotension', labelAr: 'أدوية انخفاض ضغط الدم', groupId: 'cardiology', iconKey: 'bp_up_arrow', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'cardio_blood_other', labelAr: 'اضطرابات الدم الأخرى', groupId: 'cardiology', iconKey: 'blood_cells', accentBg: 'bg-red-100', accentText: 'text-red-700' },
    ],
  },
  {
    id: 'antibiotics',
    labelAr: 'المضادات الحيوية',
    shortDescAr: 'مضادات البكتريا، الفطريات، الأميبا، ومضادات الفيروسات',
    iconKey: 'antibiotic_capsule',
    gradient: 'from-violet-600 to-purple-700',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-700',
    subCategories: [
      { id: 'abx_bacteria', labelAr: 'مضادات البكتريا', groupId: 'antibiotics', iconKey: 'bacteria_shield', accentBg: 'bg-violet-100', accentText: 'text-violet-700' },
      { id: 'abx_fungi', labelAr: 'مضادات الفطريات', groupId: 'antibiotics', iconKey: 'antifungal_rx', accentBg: 'bg-purple-100', accentText: 'text-purple-700' },
      { id: 'abx_amoeba', labelAr: 'مضادات الأميبا', groupId: 'antibiotics', iconKey: 'amoeba_rx', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'abx_virus', labelAr: 'مضادات الفيروسات', groupId: 'antibiotics', iconKey: 'antiviral_shield', accentBg: 'bg-fuchsia-100', accentText: 'text-fuchsia-700' },
    ],
  },
  {
    id: 'oral_care',
    labelAr: 'مطهرات الفم',
    shortDescAr: 'غسول وبخاخات الفم، مسكنات آلام الفم، وعلاج الفطريات والقرح',
    iconKey: 'oral_sparkle',
    gradient: 'from-cyan-600 to-sky-700',
    badgeBg: 'bg-cyan-50',
    badgeText: 'text-cyan-700',
    subCategories: [
      { id: 'oral_fungi', labelAr: 'فطريات الفم', groupId: 'oral_care', iconKey: 'oral_drop', accentBg: 'bg-cyan-100', accentText: 'text-cyan-700' },
      { id: 'oral_pain', labelAr: 'مسكنات آلام الفم', groupId: 'oral_care', iconKey: 'oral_relief', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'oral_ulcer', labelAr: 'علاج قرح الفم', groupId: 'oral_care', iconKey: 'oral_spray', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
      { id: 'oral_wash', labelAr: 'غسول للفم', groupId: 'oral_care', iconKey: 'mouthwash_bottle', accentBg: 'bg-blue-100', accentText: 'text-blue-700' },
    ],
  },
  {
    id: 'womens_health',
    labelAr: 'صحة المرأة',
    shortDescAr: 'علاج فطريات المهبل، غسول المناطق الحميمية، ورعاية المرأة',
    iconKey: 'woman_care',
    gradient: 'from-pink-600 to-rose-700',
    badgeBg: 'bg-pink-50',
    badgeText: 'text-pink-700',
    subCategories: [
      { id: 'women_fungi', labelAr: 'علاج فطريات المهبل', groupId: 'womens_health', iconKey: 'woman_remedy', accentBg: 'bg-pink-100', accentText: 'text-pink-700' },
      { id: 'women_wash', labelAr: 'غسول المناطق الحميمية', groupId: 'womens_health', iconKey: 'intimate_wash', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'women_wellness', labelAr: 'رعاية المرأة', groupId: 'womens_health', iconKey: 'woman_heart', accentBg: 'bg-fuchsia-100', accentText: 'text-fuchsia-700' },
    ],
  },
  {
    id: 'eye_drops',
    labelAr: 'قطرات العين',
    shortDescAr: 'علاج عدوى العين، الجفاف، الحساسية، وأدوية الجلوكوما',
    iconKey: 'eye_care',
    gradient: 'from-blue-600 to-cyan-700',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    subCategories: [
      { id: 'eye_infection', labelAr: 'علاج عدوى العين', groupId: 'eye_drops', iconKey: 'eye_antibiotic', accentBg: 'bg-blue-100', accentText: 'text-blue-700' },
      { id: 'eye_dryness', labelAr: 'قطرات جفاف العين', groupId: 'eye_drops', iconKey: 'eye_tear', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'eye_allergy', labelAr: 'أدوية حساسية العين', groupId: 'eye_drops', iconKey: 'eye_allergy_shield', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
      { id: 'eye_glaucoma', labelAr: 'أدوية الجلوكوما', groupId: 'eye_drops', iconKey: 'eye_pressure', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
    ],
  },
  {
    id: 'hemorrhoids',
    labelAr: 'أدوية البواسير والالتهابات الشرجية',
    shortDescAr: 'أقراص، دهانات ومراهم، وحقن مقوية للأوعية',
    iconKey: 'pill',
    gradient: 'from-sky-600 to-blue-700',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
    subCategories: [
      { id: 'hem_tablets', labelAr: 'أقراص لعلاج البواسير والالتهابات الشرجية', groupId: 'hemorrhoids', iconKey: 'tablets', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'hem_creams', labelAr: 'دهان لعلاج البواسير والالتهابات الشرجية', groupId: 'hemorrhoids', iconKey: 'ointment', accentBg: 'bg-cyan-100', accentText: 'text-cyan-700' },
      { id: 'hem_injections', labelAr: 'حقن لعلاج البواسير والالتهابات الشرجية', groupId: 'hemorrhoids', iconKey: 'syringe', accentBg: 'bg-blue-100', accentText: 'text-blue-700' },
    ],
  },
  {
    id: 'insomnia',
    labelAr: 'أدوية الأرق',
    shortDescAr: 'مكملات الميلاتونين والتركيبات الطبيعية لنوم هادئ',
    iconKey: 'moon',
    gradient: 'from-indigo-600 to-violet-700',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    subCategories: [
      { id: 'insomnia_natural', labelAr: 'أدوية طبيعية للأرق', groupId: 'insomnia', iconKey: 'moon_leaf', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
    ],
  },
  {
    id: 'asthma',
    labelAr: 'أدوية الربو',
    shortDescAr: 'بخاخات الاستنشاق ومضادات الالتهاب وموسعات الشعب',
    iconKey: 'wind',
    gradient: 'from-teal-600 to-emerald-700',
    badgeBg: 'bg-teal-50',
    badgeText: 'text-teal-700',
    subCategories: [
      { id: 'asthma_anti_inflam', labelAr: 'مضادات الالتهاب الخاصة بالربو', groupId: 'asthma', iconKey: 'inhaler', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
      { id: 'asthma_bronchodilators', labelAr: 'موسعات الشعب الهوائية', groupId: 'asthma', iconKey: 'lungs', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
    ],
  },
  {
    id: 'bones',
    labelAr: 'أدوية أمراض العظام',
    shortDescAr: 'حقن المفاصل وأدوية دعم العظام والهشاشة',
    iconKey: 'bone',
    gradient: 'from-amber-600 to-orange-700',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    subCategories: [
      { id: 'bones_arthritis_inj', labelAr: 'علاج التهاب المفاصل بالحقن', groupId: 'bones', iconKey: 'joint_inj', accentBg: 'bg-amber-100', accentText: 'text-amber-700' },
      { id: 'bones_osteoporosis', labelAr: 'أدوية هشاشة العظام', groupId: 'bones', iconKey: 'bone_care', accentBg: 'bg-orange-100', accentText: 'text-orange-700' },
    ],
  },
  {
    id: 'ear_drops',
    labelAr: 'قطرات الأذن',
    shortDescAr: 'قطرات مضادة للالتهاب وتنظيف الأذن',
    iconKey: 'droplet',
    gradient: 'from-cyan-600 to-teal-700',
    badgeBg: 'bg-cyan-50',
    badgeText: 'text-cyan-700',
    subCategories: [
      { id: 'ear_anti_inflam', labelAr: 'مضاد لالتهاب الأذن', groupId: 'ear_drops', iconKey: 'ear_drop', accentBg: 'bg-cyan-100', accentText: 'text-cyan-700' },
    ],
  },
  {
    id: 'psychiatric',
    labelAr: 'أدوية الأمراض النفسية',
    shortDescAr: 'أدوية الزهايمر والاضطرابات النفسية والعصبية',
    iconKey: 'brain',
    gradient: 'from-purple-600 to-fuchsia-700',
    badgeBg: 'bg-purple-50',
    badgeText: 'text-purple-700',
    subCategories: [
      { id: 'psych_alzheimer', labelAr: 'أدوية الزهايمر', groupId: 'psychiatric', iconKey: 'memory', accentBg: 'bg-purple-100', accentText: 'text-purple-700' },
      { id: 'psych_disorders', labelAr: 'أدوية الاضطرابات النفسية', groupId: 'psychiatric', iconKey: 'mind_care', accentBg: 'bg-fuchsia-100', accentText: 'text-fuchsia-700' },
    ],
  },
  {
    id: 'urology',
    labelAr: 'أدوية أمراض المسالك البولية',
    shortDescAr: 'البروستاتا، الكلى، حصوات الكلى، وعلاج التبول اللاإرادي',
    iconKey: 'urology',
    gradient: 'from-blue-600 to-indigo-700',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    subCategories: [
      { id: 'uro_prostate', labelAr: 'أدوية البروستاتا', groupId: 'urology', iconKey: 'prostate', accentBg: 'bg-blue-100', accentText: 'text-blue-700' },
      { id: 'uro_kidney', labelAr: 'أدوية الكلى', groupId: 'urology', iconKey: 'kidney', accentBg: 'bg-sky-100', accentText: 'text-sky-700' },
      { id: 'uro_kidney_stones', labelAr: 'علاج حصوات الكلى', groupId: 'urology', iconKey: 'stones', accentBg: 'bg-teal-100', accentText: 'text-teal-700' },
      { id: 'uro_incontinence', labelAr: 'علاج التبول اللاإرادي', groupId: 'urology', iconKey: 'bladder', accentBg: 'bg-indigo-100', accentText: 'text-indigo-700' },
    ],
  },
  {
    id: 'vaccines',
    labelAr: 'الأمصال واللقاحات',
    shortDescAr: 'أمصال الإنفلونزا واللقاحات الوقائية المبردة',
    iconKey: 'shield',
    gradient: 'from-rose-600 to-red-700',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    subCategories: [
      { id: 'vac_respiratory', labelAr: 'أمصال الجهاز التنفسي', groupId: 'vaccines', iconKey: 'vaccine_resp', accentBg: 'bg-rose-100', accentText: 'text-rose-700' },
      { id: 'vac_other', labelAr: 'لقاحات أخرى', groupId: 'vaccines', iconKey: 'vaccine_shield', accentBg: 'bg-red-100', accentText: 'text-red-700' },
    ],
  },
  {
    id: 'devices_care',
    labelAr: 'أجهزة طبية وعناية صحية',
    shortDescAr: 'أجهزة استنشاق البخار، موازين ذكية، ومستلزمات العناية اليومية',
    iconKey: 'heart_pulse',
    gradient: 'from-emerald-600 to-teal-700',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    subCategories: [
      { id: 'devices_care_all', labelAr: PHARMACY_DEVICES_SUB_LABEL, groupId: 'devices_care', iconKey: 'stethoscope', accentBg: 'bg-emerald-100', accentText: 'text-emerald-700' },
    ],
  },
];

export const PHARMACY_SUB_TO_GROUP: Record<string, PharmacyGroupId> = PHARMACY_GROUPS.reduce(
  (acc, g) => {
    for (const sub of g.subCategories) {
      acc[sub.labelAr] = g.id;
    }
    return acc;
  },
  {} as Record<string, PharmacyGroupId>
);
