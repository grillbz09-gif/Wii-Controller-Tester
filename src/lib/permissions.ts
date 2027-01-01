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

export function getStandaloneUrl(): string {
  if (typeof window === 'undefined') return '';
  return window.location.href;
}
