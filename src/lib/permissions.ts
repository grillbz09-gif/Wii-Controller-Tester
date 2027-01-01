export const GITHUB_REPO_URL = 'https://github.com/grillbz09-gif/Wii-Controller-Tester';
export const GITHUB_PAGES_URL = 'https://grillbz09-gif.github.io/Wii-Controller-Tester/';

export interface PolicyStatus {
  inIframe: boolean;
  hidAllowed: boolean;
  usbAllowed: boolean;
}

interface PermissionsPolicyLike {
  allowsFeature?(feature: string): boolean;
  features?(): string[];
}

export function getPermissionsPolicyStatus(): PolicyStatus {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { inIframe: false, hidAllowed: true, usbAllowed: true };
  }

  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }

  const doc = document as Document & {
    permissionsPolicy?: PermissionsPolicyLike;
    featurePolicy?: PermissionsPolicyLike;
  };
  const policy = doc.permissionsPolicy || doc.featurePolicy;

  const checkFeature = (name: string): boolean => {
    try {
      if (policy && typeof policy.allowsFeature === 'function') {
        return policy.allowsFeature(name);
      }
    } catch {
      // Fallback to assumption when API is unavailable
    }
    return true;
  };

  return {
    inIframe,
    hidAllowed: checkFeature('hid'),
    usbAllowed: checkFeature('usb'),
  };
}

export function isPermissionsPolicyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /permissions?\s*policy|feature policy|disallowed by/i.test(msg);
}

export const GITHUB_PAGES_SETTINGS_URL = 'https://github.com/grillbz09-gif/Wii-Controller-Tester/settings/pages';

export function getStandaloneUrl(): string {
  return GITHUB_PAGES_URL;
}

export function isRunningOnGithubPages(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('github.io');
}
