import firebaseAppletConfig from '../../firebase-applet-config.json';
import { logDebugError } from '../lib/debugLog';

export const APP_BUILD_VERSION = '1.2.0-20261213';

export type AppEnvironmentName = 'production' | 'preview' | 'development';

export interface ResolvedFirebaseRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId: string;
}

export interface RuntimeConfigValidationResult {
  ok: boolean;
  missingVars: string[];
  config: ResolvedFirebaseRuntimeConfig;
  apiBaseUrl: string;
  wsBaseUrl: string;
  environmentName: AppEnvironmentName;
}

function readEnvString(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const raw = env?.[key];
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

export function detectEnvironmentName(): AppEnvironmentName {
  const explicit = readEnvString('VITE_APP_ENV').toLowerCase();
  if (explicit === 'production' || explicit === 'preview' || explicit === 'development') {
    return explicit;
  }
  const isProd = (() => {
    try {
      return Boolean((import.meta as unknown as { env?: { PROD?: boolean } })?.env?.PROD);
    } catch {
      return false;
    }
  })();
  if (!isProd) return 'development';
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.includes('localhost') || host === '127.0.0.1') return 'development';
    if (host.includes('-git-') || host.startsWith('ais-dev-')) return 'preview';
  }
  return 'production';
}

export function getApiBaseUrl(): string {
  const configured = readEnvString('VITE_API_BASE_URL').replace(/\/+$/, '');
  return configured;
}

export function getWsBaseUrl(): string {
  const configured = readEnvString('VITE_WS_URL').replace(/\/+$/, '');
  return configured;
}

export function resolveRuntimeConfig(
  overrides?: Partial<Record<string, string>>
): RuntimeConfigValidationResult {
  const pick = (envKey: string, fallback: unknown): string => {
    if (overrides && typeof overrides[envKey] === 'string') {
      return overrides[envKey]!.trim();
    }
    const fromEnv = readEnvString(envKey);
    if (fromEnv) return fromEnv;
    return typeof fallback === 'string' ? fallback.trim() : '';
  };

  const config: ResolvedFirebaseRuntimeConfig = {
    apiKey: pick('VITE_FIREBASE_API_KEY', firebaseAppletConfig?.apiKey),
    authDomain: pick('VITE_FIREBASE_AUTH_DOMAIN', firebaseAppletConfig?.authDomain),
    projectId: pick('VITE_FIREBASE_PROJECT_ID', firebaseAppletConfig?.projectId),
    appId: pick('VITE_FIREBASE_APP_ID', firebaseAppletConfig?.appId),
    firestoreDatabaseId: pick(
      'VITE_FIREBASE_FIRESTORE_DB_ID',
      firebaseAppletConfig?.firestoreDatabaseId
    ),
    storageBucket: pick('VITE_FIREBASE_STORAGE_BUCKET', firebaseAppletConfig?.storageBucket),
    messagingSenderId: pick(
      'VITE_FIREBASE_MESSAGING_SENDER_ID',
      firebaseAppletConfig?.messagingSenderId
    ),
    measurementId: pick('VITE_FIREBASE_MEASUREMENT_ID', firebaseAppletConfig?.measurementId),
  };

  const requiredFields: Array<{ envName: string; value: string }> = [
    { envName: 'VITE_FIREBASE_API_KEY', value: config.apiKey },
    { envName: 'VITE_FIREBASE_AUTH_DOMAIN', value: config.authDomain },
    { envName: 'VITE_FIREBASE_PROJECT_ID', value: config.projectId },
    { envName: 'VITE_FIREBASE_APP_ID', value: config.appId },
    { envName: 'VITE_FIREBASE_FIRESTORE_DB_ID', value: config.firestoreDatabaseId },
  ];

  const missingVars = requiredFields
    .filter((f) => !f.value || /^MY_|^PLACEHOLDER|^remixed-project-id$/i.test(f.value))
    .map((f) => f.envName);

  const result: RuntimeConfigValidationResult = {
    ok: missingVars.length === 0,
    missingVars,
    config,
    apiBaseUrl: getApiBaseUrl(),
    wsBaseUrl: getWsBaseUrl(),
    environmentName: detectEnvironmentName(),
  };

  if (!result.ok) {
    logDebugError({
      channel: 'config',
      screen: 'App Config',
      message: `Missing required environment variable(s): ${missingVars.join(', ')}`,
    });
  }

  return result;
}

export const APP_RUNTIME_CONFIG = resolveRuntimeConfig();
