export type AdminToastType = 'success' | 'error' | 'warning' | 'info';

export interface AdminToastItem {
  id: string;
  title: string;
  message?: string;
  type: AdminToastType;
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
  timestamp: number;
}

export interface AdminConfirmRequest {
  id: string;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  intent?: 'danger' | 'warning' | 'info';
  resolve: (confirmed: boolean) => void;
}

type ToastListener = (toast: AdminToastItem) => void;
type ConfirmListener = (req: AdminConfirmRequest) => void;

const toastListeners = new Set<ToastListener>();
const confirmListeners = new Set<ConfirmListener>();

export const subscribeAdminToasts = (fn: ToastListener): (() => void) => {
  toastListeners.add(fn);
  return () => toastListeners.delete(fn);
};

export const subscribeAdminConfirms = (fn: ConfirmListener): (() => void) => {
  confirmListeners.add(fn);
  return () => confirmListeners.delete(fn);
};

export const emitAdminToast = (
  title: string,
  message?: string,
  type: AdminToastType = 'success',
  options?: { durationMs?: number; actionLabel?: string; onAction?: () => void }
): string => {
  const cleanTitle = String(title || 'Notification').trim();
  const cleanMessage = message !== undefined && message !== null ? String(message).trim() : undefined;
  const item: AdminToastItem = {
    id: `ztoast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    message: cleanMessage || undefined,
    type,
    durationMs: options?.durationMs ?? (type === 'error' ? 6000 : 4800),
    actionLabel: options?.actionLabel,
    onAction: options?.onAction,
    timestamp: Date.now(),
  };
  toastListeners.forEach((fn) => fn(item));
  return item.id;
};

/**
 * Classifies single-string status messages into the unified Design 1 toast format.
 */
export const classifyStatusToast = (
  rawMsg: string
): { title: string; message?: string; type: AdminToastType } => {
  const clean = String(rawMsg || '').trim();
  const lower = clean.toLowerCase();

  let type: AdminToastType = 'success';
  if (
    lower.includes('error') ||
    lower.includes('failed') ||
    lower.includes('unable') ||
    lower.includes('denied') ||
    lower.includes('invalid') ||
    lower.includes('blocked') ||
    lower.includes('missing')
  ) {
    type = 'error';
  } else if (
    lower.includes('warning') ||
    lower.includes('select at least') ||
    lower.includes('required') ||
    lower.includes('pending') ||
    lower.includes('not allowed')
  ) {
    type = 'warning';
  } else if (
    lower.includes('refreshing') ||
    lower.includes('syncing') ||
    lower.includes('loading') ||
    lower.includes('copied') ||
    lower.includes('checking') ||
    lower.includes('sending') ||
    lower.includes('started')
  ) {
    type = 'info';
  }

  const defaultTitle =
    type === 'error'
      ? 'Action Failed'
      : type === 'warning'
      ? 'Attention Required'
      : type === 'info'
      ? 'Status Update'
      : 'Action Completed';

  return {
    title: defaultTitle,
    message: clean,
    type,
  };
};

export const emitAdminStatusToast = (rawMsg: string): string => {
  const { title, message, type } = classifyStatusToast(rawMsg);
  return emitAdminToast(title, message, type);
};

export const emitAdminConfirm = (opts: {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  intent?: 'danger' | 'warning' | 'info';
}): Promise<boolean> => {
  if (confirmListeners.size === 0 && typeof window !== 'undefined') {
    return Promise.resolve(window.confirm(`${opts.title}\n\n${opts.message}`));
  }

  return new Promise<boolean>((resolve) => {
    const req: AdminConfirmRequest = {
      id: `zconf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: opts.title,
      message: opts.message,
      confirmText: opts.confirmText || 'Confirm Action',
      cancelText: opts.cancelText || 'Cancel',
      intent: opts.intent || 'danger',
      resolve,
    };
    confirmListeners.forEach((fn) => fn(req));
  });
};
