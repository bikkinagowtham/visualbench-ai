export interface ModelOption {
  id: string;
  label: string;
  provider: string;
  tier: 'standard' | 'paid';
  supportsVision: boolean;
  description: string;
  adapterType: 'gemini' | 'external_http';
}

export interface ExternalProviderConfig {
  id: string;
  label: string;
  provider: string;
  endpoint: string;
  apiKey: string;
}

const MODEL_CATALOG: Record<string, Omit<ModelOption, 'adapterType'>> = {
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    provider: 'Google Gemini',
    tier: 'standard',
    supportsVision: true,
    description: 'Balanced multimodal reasoning model for road infrastructure inspection, bounding-box detection, and benchmark evaluation.',
  },
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    provider: 'Google Gemini',
    tier: 'standard',
    supportsVision: true,
    description: 'Low-latency multimodal model suited for rapid visual classification and high-throughput screening.',
  },
  'gemini-4-neon': {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    provider: 'Google Gemini',
    tier: 'paid',
    supportsVision: true,
    description: 'High-depth STEM and complex visual reasoning model (requires paid API tier).',
  },
  'gemini-4-carbon': {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    provider: 'Google Gemini',
    tier: 'paid',
    supportsVision: true,
    description: 'Deep reasoning model for intricate multi-defect spatial analysis (requires paid API tier).',
  },
};

export function getExternalProviders(): ExternalProviderConfig[] {
  const raw = (process.env.ADDITIONAL_MODEL_API_KEYS || '').trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ExternalProviderConfig =>
          Boolean(item && typeof item.id === 'string' && typeof item.endpoint === 'string' && typeof item.apiKey === 'string'),
      )
      .map((item) => ({
        id: item.id.trim(),
        label: String(item.label || item.id).trim(),
        provider: String(item.provider || 'External Provider').trim(),
        endpoint: item.endpoint.trim(),
        apiKey: item.apiKey.trim(),
      }));
  } catch {
    return [];
  }
}

export function getSupportedModels(): ModelOption[] {
  const raw = process.env.VISUALBENCH_SUPPORTED_MODELS || 'gemini-4-hydrogen,gemini-3.1-flash-lite';
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const uniqueIds = Array.from(new Set(ids));
  const configured: ModelOption[] = uniqueIds.map((id) => {
    if (MODEL_CATALOG[id]) {
      return { ...MODEL_CATALOG[id], adapterType: 'gemini' };
    }
    return {
      id,
      label: id,
      provider: 'Configured Provider',
      tier: 'standard',
      supportsVision: true,
      description: 'Configured via environment VISUALBENCH_SUPPORTED_MODELS.',
      adapterType: 'gemini',
    };
  });

  const external = getExternalProviders().map((ext) => ({
    id: ext.id,
    label: ext.label,
    provider: ext.provider,
    tier: 'standard' as const,
    supportsVision: true,
    description: `External multimodal adapter (${ext.provider}) configured via ADDITIONAL_MODEL_API_KEYS.`,
    adapterType: 'external_http' as const,
  }));

  const combined = [...configured, ...external];
  return combined.length > 0 ? combined : [{ ...MODEL_CATALOG['gemini-4-hydrogen'], adapterType: 'gemini' }];
}

export function getDefaultModelId(): string {
  const supported = getSupportedModels();
  const envDefault = (process.env.VISUALBENCH_DEFAULT_MODEL || '').trim();
  if (envDefault && supported.some((m) => m.id === envDefault)) {
    return envDefault;
  }
  return supported[0].id;
}

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export const SERVER_CONFIG = {
  port: Number(process.env.PORT || 3000),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB hard cap
  allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'] as const,
  requestTimeoutMs: 45_000,
  aiRateLimitWindowMs: 60_000,
  aiRateLimitMaxRequests: 30,
};
