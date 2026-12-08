import { create } from 'zustand';

export type ToastTone = 'ok' | 'warn' | 'bad' | 'info';
interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
}

interface UiState {
  theme: 'light' | 'dark';
  toasts: Toast[];
  setTheme(t: 'light' | 'dark'): void;
  push(text: string, tone: ToastTone): void;
  dismiss(id: number): void;
}

const initialTheme = (): 'light' | 'dark' => {
  try {
    const t = localStorage.getItem('theme');
    if (t === 'light' || t === 'dark') return t;
  } catch {
    /* */
  }
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
};

let seq = 0;
export const useUi = create<UiState>((set) => ({
  theme: initialTheme(),
  toasts: [],
  setTheme: (theme) => {
    try {
      localStorage.setItem('theme', theme);
    } catch {
      /* */
    }
    set({ theme });
  },
  push: (text, tone) => {
    const id = ++seq;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'bad' ? 7000 : 3500);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = (text: string, tone: ToastTone = 'info') => useUi.getState().push(text, tone);
