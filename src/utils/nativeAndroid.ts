import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

export const EXIT_CONFIRM_EVENT = 'sanad:exit-confirm';
export const EXIT_CONFIRM_DISMISS_EVENT = 'sanad:exit-confirm-dismiss';
export const GO_HOME_EVENT = 'sanad:go-home';
export const EXIT_CONFIRM_WINDOW_MS = 3500;

let nativeExitConfirmUntilMs = 0;

export const isNativePlatform = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

export const cancelNativeExitConfirm = (): void => {
  nativeExitConfirmUntilMs = 0;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXIT_CONFIRM_DISMISS_EVENT));
  }
};

export const triggerNativeExitApp = (): void => {
  nativeExitConfirmUntilMs = 0;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXIT_CONFIRM_DISMISS_EVENT));
  }
  if (isNativePlatform()) {
    CapApp.exitApp().catch(() => {});
  }
};

export const initNativeAndroidBridge = (): void => {
  if (!isNativePlatform()) return;

  StatusBar.setBackgroundColor({ color: '#13202C' }).catch(() => {});
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});

  window.setTimeout(() => {
    SplashScreen.hide().catch(() => {});
  }, 300);

  CapApp.addListener('backButton', ({ canGoBack }) => {
    // 1. Give open modals, drawers, and sub-views (e.g. Pharmacy department) first priority
    const backEvent = new CustomEvent('sanad:hardware-back', { cancelable: true });
    window.dispatchEvent(backEvent);
    if (backEvent.defaultPrevented) {
      nativeExitConfirmUntilMs = 0;
      return;
    }

    const hash = (window.location.hash || '').trim();
    const isHomeHash = hash === '' || hash === '#' || hash === '#/';

    // 2. If not on the Home page, go back to the previous page or directly to Home
    if (!isHomeHash) {
      if (nativeExitConfirmUntilMs > 0) {
        cancelNativeExitConfirm();
      }
      if (canGoBack) {
        window.history.back();
        return;
      }
      window.dispatchEvent(new CustomEvent(GO_HOME_EVENT));
      return;
    }

    // 3. On the Home page: require double-back press within EXIT_CONFIRM_WINDOW_MS to exit
    const now = Date.now();
    if (nativeExitConfirmUntilMs > now) {
      nativeExitConfirmUntilMs = 0;
      window.dispatchEvent(new CustomEvent(EXIT_CONFIRM_DISMISS_EVENT));
      CapApp.exitApp().catch(() => {});
      return;
    }

    nativeExitConfirmUntilMs = now + EXIT_CONFIRM_WINDOW_MS;
    window.dispatchEvent(
      new CustomEvent(EXIT_CONFIRM_EVENT, {
        detail: { expiresAt: nativeExitConfirmUntilMs },
      })
    );
  }).catch(() => {});
};
