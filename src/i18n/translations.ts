export interface LanguageInfo {
  code: string;
  label: string;
}

export const SUPPORTED_LANGUAGES: LanguageInfo[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ja', label: '日本語' },
  { code: 'hi', label: 'हिन्दी' },
];

type Dict = {
  tagline: string;
  subtitle: string;
  openWorkspace: string;
  nav: {
    overview: string;
    image_intelligence: string;
    dataset_studio: string;
    annotation_center: string;
    task_factory: string;
    ground_truth: string;
    eval_arena: string;
    benchmark_explorer: string;
    error_detective: string;
    research_assistant: string;
    experiment_history: string;
    reports: string;
    settings: string;
    landing: string;
  };
};

const TRANSLATIONS: Record<string, Dict> = {
  en: {
    tagline: 'Beyond Seeing. Towards Understanding.',
    subtitle: 'Real-World Visual Intelligence & Model Evaluation Lab',
    openWorkspace: 'Open Research Lab',
    nav: {
      overview: 'Overview',
      image_intelligence: 'Image Intelligence',
      dataset_studio: 'Dataset Studio',
      annotation_center: 'Annotation Center',
      task_factory: 'Visual Task Factory',
      ground_truth: 'Ground Truth Manager',
      eval_arena: 'Model Evaluation Arena',
      benchmark_explorer: 'Benchmark Explorer',
      error_detective: 'Error Detective',
      research_assistant: 'Research Assistant',
      experiment_history: 'Experiment History',
      reports: 'Reports',
      settings: 'Settings',
      landing: 'Landing Overview',
    },
  },
  es: {
    tagline: 'Más allá de ver. Hacia la comprensión.',
    subtitle: 'Laboratorio de Inteligencia Visual y Evaluación de Modelos',
    openWorkspace: 'Abrir Laboratorio',
    nav: {
      overview: 'Resumen',
      image_intelligence: 'Inteligencia Visual',
      dataset_studio: 'Estudio de Datos',
      annotation_center: 'Centro de Anotación',
      task_factory: 'Fábrica de Tareas',
      ground_truth: 'Verdad de Campo',
      eval_arena: 'Arena de Modelos',
      benchmark_explorer: 'Explorador Benchmark',
      error_detective: 'Detective de Errores',
      research_assistant: 'Asistente IA',
      experiment_history: 'Historial de Experimentos',
      reports: 'Informes',
      settings: 'Configuración',
      landing: 'Inicio',
    },
  },
  fr: {
    tagline: 'Au-delà de voir. Vers la compréhension.',
    subtitle: 'Laboratoire d’Intelligence Visuelle & Évaluation de Modèles',
    openWorkspace: 'Ouvrir le Labo',
    nav: {
      overview: 'Vue d’ensemble',
      image_intelligence: 'Intelligence Image',
      dataset_studio: 'Studio Données',
      annotation_center: 'Centre d’Annotation',
      task_factory: 'Fabrique de Tâches',
      ground_truth: 'Vérité Terrain',
      eval_arena: 'Arène d’Évaluation',
      benchmark_explorer: 'Explorateur Benchmark',
      error_detective: 'Détective d’Erreurs',
      research_assistant: 'Assistant Recherche',
      experiment_history: 'Historique Expériences',
      reports: 'Rapports',
      settings: 'Paramètres',
      landing: 'Accueil',
    },
  },
  de: {
    tagline: 'Über das Sehen hinaus. Zum Verstehen.',
    subtitle: 'Reales Labor für Visuelle Intelligenz & Modellevaluierung',
    openWorkspace: 'Labor öffnen',
    nav: {
      overview: 'Übersicht',
      image_intelligence: 'Bildintelligenz',
      dataset_studio: 'Datensatz-Studio',
      annotation_center: 'Annotationszentrum',
      task_factory: 'Aufgabenfabrik',
      ground_truth: 'Ground-Truth-Manager',
      eval_arena: 'Evaluierungsarena',
      benchmark_explorer: 'Benchmark-Explorer',
      error_detective: 'Fehlerdetektiv',
      research_assistant: 'Forschungsassistent',
      experiment_history: 'Experimentverlauf',
      reports: 'Berichte',
      settings: 'Einstellungen',
      landing: 'Startseite',
    },
  },
  ja: {
    tagline: '見ることを超えて。理解へ。',
    subtitle: '実世界ビジュアルインテリジェンス＆モデル評価ラボ',
    openWorkspace: 'ラボを開く',
    nav: {
      overview: '概要',
      image_intelligence: '画像インテリジェンス',
      dataset_studio: 'データセットスタジオ',
      annotation_center: 'アノテーションセンター',
      task_factory: 'タスクファクトリー',
      ground_truth: '正解ラベル管理',
      eval_arena: 'モデル評価アリーナ',
      benchmark_explorer: 'ベンチマーク分析',
      error_detective: 'エラー検出ラボ',
      research_assistant: '研究アシスタント',
      experiment_history: '実験履歴',
      reports: 'レポート出力',
      settings: '設定',
      landing: 'トップページ',
    },
  },
  hi: {
    tagline: 'देखने से परे। समझ की ओर।',
    subtitle: 'रियल-वर्ल्ड विज़ुअल इंटेलिजेंस और मॉडल मूल्यांकन लैब',
    openWorkspace: 'रिसर्च लैब खोलें',
    nav: {
      overview: 'अवलोकन',
      image_intelligence: 'इमेज इंटेलिजेंस',
      dataset_studio: 'डेटासेट स्टूडियो',
      annotation_center: 'एनोटेशन केंद्र',
      task_factory: 'विज़ुअल टास्क फैक्ट्री',
      ground_truth: 'ग्राउंड ट्रुथ मैनेजर',
      eval_arena: 'मॉडल मूल्यांकन एरिना',
      benchmark_explorer: 'बेंचमार्क एक्सप्लोरर',
      error_detective: 'एरर डिटेक्टिव',
      research_assistant: 'शोध सहायक',
      experiment_history: 'प्रयोग इतिहास',
      reports: 'रिपोर्ट्स',
      settings: 'सेटिंग्स',
      landing: 'मुख्य पृष्ठ',
    },
  },
};

export function getT(lang: string): Dict {
  return TRANSLATIONS[lang] || TRANSLATIONS.en;
}

export const INFRA_CATEGORY_LABELS: Record<string, string> = {
  potholes: 'Potholes',
  road_cracks: 'Road Cracks',
  damaged_sidewalks: 'Damaged Sidewalks',
  blocked_pedestrian_ramps: 'Blocked Pedestrian Ramps',
  faded_road_markings: 'Faded Road Markings',
  surface_deterioration: 'Surface Deterioration',
  damaged_pedestrian_infrastructure: 'Damaged Pedestrian Infrastructure',
};

export const CATEGORY_LABELS: Record<string, string> = {
  ...INFRA_CATEGORY_LABELS,
  infra_classification: 'Task A · Classification',
  infra_detection: 'Task B · Object Detection',
  infra_severity: 'Task C · Severity Estimation',
  infra_spatial: 'Task D · Spatial Reasoning',
  infra_comparison: 'Task E · Visual Comparison',
  object_counting: 'Object Counting',
  spatial_reasoning: 'Spatial Reasoning',
  shape_recognition: 'Shape Recognition',
  visual_pattern: 'Visual Pattern',
  chart_interpretation: 'Chart Interpretation',
  diagram_reasoning: 'Diagram Reasoning',
  multi_object_relationship: 'Multi-Object Relationship',
  visual_sequence: 'Visual Sequence',
};
