import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { ActivePage } from '../components/StoreHeader';
import { SanadWaterTab } from '../components/SanadWaterTankerView';
import { CategoryId } from '../types';
import {
  parseHashRoute,
  resolveRouteHashAndTitle,
  saveLastRoute,
} from '../utils/appRouting';
import {
  EXIT_CONFIRM_DISMISS_EVENT,
  EXIT_CONFIRM_EVENT,
  EXIT_CONFIRM_WINDOW_MS,
  GO_HOME_EVENT,
  isNativePlatform,
} from '../utils/nativeAndroid';

interface SanadHistoryState {
  __sanadEntryKey?: string;
  __sanadRouteKey?: string;
  __sanadScrollY?: number;
  __sanadHomeGuard?: boolean;
}

interface NavStackEntry {
  entryKey: string;
  routeKey: string;
}

const ROUTE_SCROLL_STORAGE_KEY = 'sanad_route_scroll_positions_v1';
const MAX_STORED_SCROLL_ROUTES = 60;
const MAX_NAV_STACK_ENTRIES = 60;

function normalizeRouteKey(hash: string): string {
  const trimmed = (hash || '').trim();
  if (!trimmed || trimmed === '#' || trimmed === '#/') return '#/';
  return trimmed;
}

function getCurrentWindowScrollY(): number {
  if (typeof window === 'undefined') return 0;
  const raw =
    window.scrollY ??
    window.pageYOffset ??
    document.documentElement?.scrollTop ??
    document.body?.scrollTop ??
    0;
  return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
}

/**
 * Forces a truly synchronous, zero-animation scroll jump even when CSS
 * `html { scroll-behavior: smooth }` is enabled or on Android WebViews
 * that ignore `{ behavior: 'instant' }`.
 */
function scrollWindowInstant(top: number): void {
  if (typeof window === 'undefined') return;
  const safeTop = Math.max(0, Math.round(top));
  const docEl = document.documentElement;
  const prevInlineBehavior = docEl ? docEl.style.scrollBehavior : '';
  try {
    if (docEl) {
      docEl.style.scrollBehavior = 'auto';
    }
    window.scrollTo(0, safeTop);
    if (docEl) {
      docEl.scrollTop = safeTop;
    }
    if (document.body && document.body.scrollTop !== 0 && safeTop === 0) {
      document.body.scrollTop = 0;
    }
  } finally {
    if (docEl) {
      docEl.style.scrollBehavior = prevInlineBehavior;
    }
  }
}

function loadPersistedScrollMap(): Map<string, number> {
  const map = new Map<string, number>();
  if (typeof window === 'undefined') return map;
  try {
    const raw =
      window.localStorage.getItem(ROUTE_SCROLL_STORAGE_KEY) ||
      window.sessionStorage.getItem(ROUTE_SCROLL_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return map;
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        map.set(normalizeRouteKey(k), Math.round(v));
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return map;
}

function persistScrollMap(map: Map<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(map.entries()).slice(-MAX_STORED_SCROLL_ROUTES);
    const obj: Record<string, number> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    const serialized = JSON.stringify(obj);
    window.localStorage.setItem(ROUTE_SCROLL_STORAGE_KEY, serialized);
    window.sessionStorage.setItem(ROUTE_SCROLL_STORAGE_KEY, serialized);
  } catch {
    // Ignore quota or privacy mode errors
  }
}

function readHistoryState(stateObj?: unknown): SanadHistoryState {
  const candidate =
    stateObj !== undefined
      ? stateObj
      : typeof window !== 'undefined'
        ? window.history.state
        : null;
  if (candidate && typeof candidate === 'object') {
    return candidate as SanadHistoryState;
  }
  return {};
}

interface UseAppHashRoutingParams {
  activePage: ActivePage;
  selectedCategory: CategoryId | 'all';
  selectedMerchantId: string | 'all';
  onlyOffers: boolean;
  initialGroupCode: string | null;
  openWaterDriverPortal?: boolean;
  isContentReady?: boolean;
  lang: string;
  isEn: boolean;
  isApprovedMerchant: boolean;
  isCourierOrSupervisor: boolean;
  setActivePage: (page: ActivePage) => void;
  setSelectedCategory: (cat: CategoryId | 'all') => void;
  setSelectedMerchantId: (id: string | 'all') => void;
  setOnlyOffers: (v: boolean) => void;
  setCartOpen: (v: boolean) => void;
  setInitialGroupCode: (code: string | null) => void;
  setSanadWaterInitialTab: (tab: SanadWaterTab) => void;
}

export interface UseAppHashRoutingReturn {
  /**
   * Navigates back in history to the nearest matching entry on the stack
   * (restoring exact scroll position and avoiding duplicate history entries).
   * Otherwise executes `fallbackNavigate` and restores the last saved scroll position
   * for `targetHash`.
   */
  goBackOrNavigate: (targetHash: string | null, fallbackNavigate: () => void) => void;
}

export function useAppHashRouting({
  activePage,
  selectedCategory,
  selectedMerchantId,
  onlyOffers,
  initialGroupCode,
  openWaterDriverPortal = false,
  isContentReady = true,
  lang,
  isEn,
  isApprovedMerchant,
  isCourierOrSupervisor,
  setActivePage,
  setSelectedCategory,
  setSelectedMerchantId,
  setOnlyOffers,
  setCartOpen,
  setInitialGroupCode,
  setSanadWaterInitialTab,
}: UseAppHashRoutingParams): UseAppHashRoutingReturn {
  const routeMountedRef = useRef(false);
  const entrySeqRef = useRef(1);
  const activeEntryKeyRef = useRef<string>('');
  const activeRouteKeyRef = useRef<string>('#/');
  const liveScrollYRef = useRef<number>(0);

  // Per-history-entry and per-route scroll caches
  const entryScrollMapRef = useRef<Map<string, number>>(new Map());
  const routeScrollMapRef = useRef<Map<string, number>>(loadPersistedScrollMap());
  const navStackRef = useRef<NavStackEntry[]>([]);

  // Coordination flags between popstate/hashchange, in-app back, and layout effect
  const isPopNavigationRef = useRef(false);
  const pendingRestoreScrollYRef = useRef<number | null>(null);
  const pendingInitialScrollRestoreRef = useRef<number | null>(null);
  const restoreRouteScrollOnNextNavRef = useRef(false);
  const isRestoringScrollRef = useRef(false);
  const cancelRestoreCleanupRef = useRef<(() => void) | null>(null);
  const latestRouteRef = useRef({
    page: activePage,
    category: selectedCategory,
    merchantId: selectedMerchantId,
    onlyOffers,
    groupCode: initialGroupCode || undefined,
    openWaterDriverPortal,
  });
  latestRouteRef.current = {
    page: activePage,
    category: selectedCategory,
    merchantId: selectedMerchantId,
    onlyOffers,
    groupCode: initialGroupCode || undefined,
    openWaterDriverPortal,
  };

  // Web/PWA double-back-to-exit guard state (sitting on __sanadHomeGuard while armed)
  const webExitArmedRef = useRef(false);
  const webExitTimerRef = useRef<number>(0);

  const createEntryKey = useCallback((): string => {
    entrySeqRef.current += 1;
    return `se_${Date.now().toString(36)}_${entrySeqRef.current}`;
  }, []);

  const cancelActiveScrollRestore = useCallback(() => {
    if (cancelRestoreCleanupRef.current) {
      cancelRestoreCleanupRef.current();
      cancelRestoreCleanupRef.current = null;
    }
    isRestoringScrollRef.current = false;
  }, []);

  const saveScrollForRoute = useCallback((entryKey: string, routeKey: string, y: number) => {
    const safeY = Math.max(0, Math.round(y));
    if (entryKey) {
      entryScrollMapRef.current.set(entryKey, safeY);
      if (entryScrollMapRef.current.size > 120) {
        const oldestKey = entryScrollMapRef.current.keys().next().value;
        if (oldestKey) entryScrollMapRef.current.delete(oldestKey);
      }
    }
    const normRoute = normalizeRouteKey(routeKey);
    routeScrollMapRef.current.set(normRoute, safeY);
    persistScrollMap(routeScrollMapRef.current);
  }, []);

  const rearmWebHomeGuard = useCallback(() => {
    if (isNativePlatform() || typeof window === 'undefined') return;
    window.clearTimeout(webExitTimerRef.current);
    webExitTimerRef.current = 0;
    if (!webExitArmedRef.current) return;
    webExitArmedRef.current = false;

    const currentState = readHistoryState();
    if (currentState.__sanadHomeGuard && activeRouteKeyRef.current === '#/') {
      const nextKey = activeEntryKeyRef.current || createEntryKey();
      activeEntryKeyRef.current = nextKey;
      const savedY = liveScrollYRef.current;
      navStackRef.current = [{ entryKey: nextKey, routeKey: '#/' }];
      try {
        window.history.pushState(
          {
            __sanadEntryKey: nextKey,
            __sanadRouteKey: '#/',
            __sanadScrollY: savedY,
          },
          '',
          window.location.pathname
        );
      } catch {
        // Ignore sandboxed history errors
      }
    }
  }, [createEntryKey]);

  const restoreScrollPosition = useCallback(
    (targetY: number) => {
      if (typeof window === 'undefined') return;
      cancelActiveScrollRestore();

      const safeTarget = Math.max(0, Math.round(targetY));
      isRestoringScrollRef.current = true;
      liveScrollYRef.current = safeTarget;

      // Apply immediately with instant behavior so html smooth scrolling never interferes
      scrollWindowInstant(safeTarget);

      // Guard BOTH top (0) and non-zero targets through lazy <Suspense> mounts and
      // image/layout shifts, while aborting instantaneously on any user scroll input.
      const maxDurationMs = safeTarget === 0 ? 750 : 1400;
      const stableDelayMs = safeTarget === 0 ? 280 : 220;

      let rafId = 0;
      let stableTimeoutId = 0;
      let maxTimeoutId = 0;
      let resizeObserver: ResizeObserver | null = null;
      let mutationObserver: MutationObserver | null = null;
      let finished = false;
      const startedAt = performance.now();

      const stop = () => {
        if (finished) return;
        finished = true;
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(stableTimeoutId);
        window.clearTimeout(maxTimeoutId);
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
        }
        if (mutationObserver) {
          mutationObserver.disconnect();
          mutationObserver = null;
        }
        window.removeEventListener('wheel', onUserInteract);
        window.removeEventListener('touchstart', onUserInteract);
        window.removeEventListener('pointerdown', onUserInteract);
        window.removeEventListener('keydown', onUserKey);
        isRestoringScrollRef.current = false;
        liveScrollYRef.current = getCurrentWindowScrollY();
        cancelRestoreCleanupRef.current = null;
      };

      const onUserInteract = () => {
        stop();
      };

      const onUserKey = (ev: KeyboardEvent) => {
        if (
          ev.key === 'ArrowUp' ||
          ev.key === 'ArrowDown' ||
          ev.key === 'PageUp' ||
          ev.key === 'PageDown' ||
          ev.key === 'Space' ||
          ev.key === ' ' ||
          ev.key === 'Home' ||
          ev.key === 'End'
        ) {
          stop();
        }
      };

      const reapplyIfDrifted = () => {
        if (finished) return;
        const currentY = getCurrentWindowScrollY();
        if (Math.abs(currentY - safeTarget) > 2) {
          scrollWindowInstant(safeTarget);
        }
      };

      const attemptScroll = () => {
        if (finished) return;
        const maxScroll = Math.max(
          0,
          (document.documentElement?.scrollHeight || document.body?.scrollHeight || 0) -
            window.innerHeight
        );
        scrollWindowInstant(safeTarget);
        const currentY = getCurrentWindowScrollY();
        const reached =
          safeTarget === 0
            ? currentY <= 2
            : maxScroll >= safeTarget - 2 && Math.abs(currentY - safeTarget) <= 4;

        if (reached) {
          if (!stableTimeoutId) {
            stableTimeoutId = window.setTimeout(() => {
              if (!finished) {
                scrollWindowInstant(safeTarget);
                stop();
              }
            }, stableDelayMs);
          }
        } else if (performance.now() - startedAt < maxDurationMs) {
          rafId = window.requestAnimationFrame(attemptScroll);
        } else {
          stop();
        }
      };

      window.addEventListener('wheel', onUserInteract, { passive: true });
      window.addEventListener('touchstart', onUserInteract, { passive: true });
      window.addEventListener('pointerdown', onUserInteract, { passive: true });
      window.addEventListener('keydown', onUserKey);

      const rootEl = document.getElementById('root') || document.documentElement;
      if (typeof ResizeObserver !== 'undefined' && rootEl) {
        resizeObserver = new ResizeObserver(() => {
          reapplyIfDrifted();
        });
        resizeObserver.observe(rootEl);
      }

      if (typeof MutationObserver !== 'undefined' && rootEl) {
        mutationObserver = new MutationObserver(() => {
          reapplyIfDrifted();
        });
        mutationObserver.observe(rootEl, { childList: true, subtree: true });
      }

      rafId = window.requestAnimationFrame(attemptScroll);
      maxTimeoutId = window.setTimeout(() => {
        if (!finished) {
          scrollWindowInstant(safeTarget);
          stop();
        }
      }, maxDurationMs + 50);

      cancelRestoreCleanupRef.current = stop;
    },
    [cancelActiveScrollRestore]
  );

  // Enable manual scroll restoration & continuously track live user scroll Y
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prevScrollRestoration =
      'scrollRestoration' in window.history ? window.history.scrollRestoration : undefined;
    try {
      if ('scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
      }
    } catch {
      // Ignore browser restrictions
    }

    let persistTimer = 0;
    const onScroll = () => {
      if (isRestoringScrollRef.current) return;
      const y = getCurrentWindowScrollY();
      liveScrollYRef.current = y;
      if (activeEntryKeyRef.current) {
        entryScrollMapRef.current.set(activeEntryKeyRef.current, y);
      }
      if (activeRouteKeyRef.current) {
        routeScrollMapRef.current.set(activeRouteKeyRef.current, y);
      }
      window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => {
        persistScrollMap(routeScrollMapRef.current);
      }, 180);
    };

    const flushCurrentPositionToStorage = () => {
      if (!isRestoringScrollRef.current && pendingInitialScrollRestoreRef.current === null) {
        const y = getCurrentWindowScrollY();
        liveScrollYRef.current = y;
        if (activeEntryKeyRef.current) {
          entryScrollMapRef.current.set(activeEntryKeyRef.current, y);
        }
        if (activeRouteKeyRef.current) {
          routeScrollMapRef.current.set(activeRouteKeyRef.current, y);
        }
        persistScrollMap(routeScrollMapRef.current);
      }
      saveLastRoute(latestRouteRef.current);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushCurrentPositionToStorage();
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushCurrentPositionToStorage);
    window.addEventListener('beforeunload', flushCurrentPositionToStorage);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushCurrentPositionToStorage);
      window.removeEventListener('beforeunload', flushCurrentPositionToStorage);
      window.clearTimeout(persistTimer);
      window.clearTimeout(webExitTimerRef.current);
      cancelActiveScrollRestore();
      try {
        if (prevScrollRestoration && 'scrollRestoration' in window.history) {
          window.history.scrollRestoration = prevScrollRestoration;
        }
      } catch {
        // Ignore
      }
    };
  }, [cancelActiveScrollRestore]);

  // Listen to explicit go-home event (from native Android deep-link back) & exit dismiss
  useEffect(() => {
    const onGoHome = () => {
      restoreRouteScrollOnNextNavRef.current = true;
      setSelectedMerchantId('all');
      setSelectedCategory('all');
      setOnlyOffers(false);
      setActivePage('store');
    };
    const onExitDismiss = () => {
      rearmWebHomeGuard();
    };
    window.addEventListener(GO_HOME_EVENT, onGoHome);
    window.addEventListener(EXIT_CONFIRM_DISMISS_EVENT, onExitDismiss);
    return () => {
      window.removeEventListener(GO_HOME_EVENT, onGoHome);
      window.removeEventListener(EXIT_CONFIRM_DISMISS_EVENT, onExitDismiss);
    };
  }, [rearmWebHomeGuard, setActivePage, setSelectedCategory, setSelectedMerchantId, setOnlyOffers]);

  // Listen to browser / hardware Back & Forward (popstate + hashchange deduplicated)
  useEffect(() => {
    const handleHistoryEvent = (source: 'popstate' | 'hashchange', popEvent?: PopStateEvent) => {
      const historyState = readHistoryState(popEvent?.state);
      const nextRouteKey = normalizeRouteKey(window.location.hash);

      // Web/PWA Double-Back-to-Exit Guard on Home
      if (!isNativePlatform() && source === 'popstate' && historyState.__sanadHomeGuard) {
        // First check if an open modal, drawer, or Pharmacy sub-department wants this Back press
        const overlayBackEvent = new CustomEvent('sanad:hardware-back', { cancelable: true });
        window.dispatchEvent(overlayBackEvent);
        if (overlayBackEvent.defaultPrevented) {
          const stayKey = activeEntryKeyRef.current || createEntryKey();
          const stayRoute = activeRouteKeyRef.current || '#/';
          const stayUrl = `${window.location.pathname}${stayRoute === '#/' ? '' : stayRoute}`;
          try {
            window.history.pushState(
              {
                __sanadEntryKey: stayKey,
                __sanadRouteKey: stayRoute,
                __sanadScrollY: liveScrollYRef.current,
              },
              '',
              stayUrl
            );
          } catch {
            // Ignore
          }
          return;
        }

        // If user came from a deep-linked non-home page and hit the Home guard, land on Home first!
        if (activeRouteKeyRef.current !== '#/') {
          const homeKey = createEntryKey();
          const homeScrollY = routeScrollMapRef.current.get('#/') ?? 0;
          activeEntryKeyRef.current = homeKey;
          activeRouteKeyRef.current = '#/';
          navStackRef.current = [{ entryKey: homeKey, routeKey: '#/' }];
          isPopNavigationRef.current = true;
          pendingRestoreScrollYRef.current = homeScrollY;
          isRestoringScrollRef.current = true;
          liveScrollYRef.current = homeScrollY;
          try {
            window.history.pushState(
              {
                __sanadEntryKey: homeKey,
                __sanadRouteKey: '#/',
                __sanadScrollY: homeScrollY,
              },
              '',
              window.location.pathname
            );
          } catch {
            // Ignore
          }
          setActivePage('store');
          setSelectedCategory('all');
          setSelectedMerchantId('all');
          setOnlyOffers(false);
          window.requestAnimationFrame(() => {
            if (isPopNavigationRef.current && pendingRestoreScrollYRef.current !== null) {
              const yToRestore = pendingRestoreScrollYRef.current;
              isPopNavigationRef.current = false;
              pendingRestoreScrollYRef.current = null;
              restoreScrollPosition(yToRestore);
            }
          });
          return;
        }

        // Already on Home: arm exit confirmation and remain on __sanadHomeGuard for 3.5s
        // so a second mobile Back press naturally exits the app/PWA!
        const expiresAt = Date.now() + EXIT_CONFIRM_WINDOW_MS;
        webExitArmedRef.current = true;
        window.clearTimeout(webExitTimerRef.current);
        window.dispatchEvent(
          new CustomEvent(EXIT_CONFIRM_EVENT, { detail: { expiresAt } })
        );
        webExitTimerRef.current = window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent(EXIT_CONFIRM_DISMISS_EVENT));
          rearmWebHomeGuard();
        }, EXIT_CONFIRM_WINDOW_MS);
        return;
      }

      // Deduplicate hashchange firing right after popstate for the exact same route
      if (source === 'hashchange' && nextRouteKey === activeRouteKeyRef.current) {
        return;
      }

      // Leaving any armed exit confirmation if navigating elsewhere
      if (webExitArmedRef.current) {
        webExitArmedRef.current = false;
        window.clearTimeout(webExitTimerRef.current);
        window.dispatchEvent(new CustomEvent(EXIT_CONFIRM_DISMISS_EVENT));
      }

      // Persist leaving route's scroll position BEFORE locking scroll tracking
      if (activeRouteKeyRef.current && !isRestoringScrollRef.current) {
        saveScrollForRoute(
          activeEntryKeyRef.current,
          activeRouteKeyRef.current,
          liveScrollYRef.current
        );
      }

      // Immediately pause onScroll recording so no in-flight scroll event from the leaving
      // page can corrupt the destination route's saved scroll position before React renders!
      cancelActiveScrollRestore();
      isRestoringScrollRef.current = true;

      const nextEntryKey = historyState.__sanadEntryKey || createEntryKey();

      // Priority: exact in-memory entry scroll -> history.state scroll -> route scroll cache -> 0
      let targetScrollY = 0;
      if (historyState.__sanadEntryKey && entryScrollMapRef.current.has(historyState.__sanadEntryKey)) {
        targetScrollY = entryScrollMapRef.current.get(historyState.__sanadEntryKey) ?? 0;
      } else if (typeof historyState.__sanadScrollY === 'number' && Number.isFinite(historyState.__sanadScrollY)) {
        targetScrollY = Math.max(0, Math.round(historyState.__sanadScrollY));
      } else if (routeScrollMapRef.current.has(nextRouteKey)) {
        targetScrollY = routeScrollMapRef.current.get(nextRouteKey) ?? 0;
      }

      // Keep internal nav stack synchronized with browser history back/forward
      const stack = navStackRef.current;
      const existingIdx = stack.findIndex((item) => item.entryKey === nextEntryKey);
      if (existingIdx >= 0) {
        navStackRef.current = stack.slice(0, existingIdx + 1);
      } else if (
        stack.length >= 2 &&
        stack[stack.length - 2].routeKey === nextRouteKey
      ) {
        navStackRef.current = stack.slice(0, -1);
      } else {
        navStackRef.current = [
          ...stack.slice(-(MAX_NAV_STACK_ENTRIES - 1)),
          { entryKey: nextEntryKey, routeKey: nextRouteKey },
        ];
      }

      activeEntryKeyRef.current = nextEntryKey;
      activeRouteKeyRef.current = nextRouteKey;
      isPopNavigationRef.current = true;
      pendingRestoreScrollYRef.current = targetScrollY;
      liveScrollYRef.current = targetScrollY;

      const next = parseHashRoute();
      setActivePage(next.page);
      setSelectedCategory(next.category);
      setSelectedMerchantId(next.merchantId);
      setOnlyOffers(Boolean(next.onlyOffers));
      if (next.openCart) {
        setCartOpen(true);
      }
      if (next.groupCode) {
        setInitialGroupCode(next.groupCode);
      }
      if (next.openWaterDriverPortal) {
        setSanadWaterInitialTab('driver_portal');
      }

      // Fallback in case React bails out because parsed state matched current state
      window.requestAnimationFrame(() => {
        if (isPopNavigationRef.current && pendingRestoreScrollYRef.current !== null) {
          const yToRestore = pendingRestoreScrollYRef.current;
          isPopNavigationRef.current = false;
          pendingRestoreScrollYRef.current = null;
          restoreScrollPosition(yToRestore);
        }
      });
    };

    const onPopState = (ev: PopStateEvent) => handleHistoryEvent('popstate', ev);
    const onHashChange = () => handleHistoryEvent('hashchange');

    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [
    cancelActiveScrollRestore,
    createEntryKey,
    rearmWebHomeGuard,
    restoreScrollPosition,
    saveScrollForRoute,
    setActivePage,
    setSelectedCategory,
    setSelectedMerchantId,
    setOnlyOffers,
    setCartOpen,
    setInitialGroupCode,
    setSanadWaterInitialTab,
  ]);

  // Synchronize URL hash, history stack, and scroll positions before browser paints
  useLayoutEffect(() => {
    const { targetHash, title } = resolveRouteHashAndTitle({
      activePage,
      selectedCategory,
      selectedMerchantId,
      onlyOffers,
      initialGroupCode,
      currentHash: window.location.hash,
      isApprovedMerchant,
      isCourierOrSupervisor,
      isEn,
    });

    const targetRouteKey = normalizeRouteKey(targetHash);
    const nextUrl = `${window.location.pathname}${targetHash}`;

    if (!routeMountedRef.current) {
      routeMountedRef.current = true;
      const existingState = readHistoryState();
      const initEntryKey = existingState.__sanadEntryKey || createEntryKey();
      const cachedRouteScrollY = routeScrollMapRef.current.get(targetRouteKey) ?? 0;
      const initScrollY =
        typeof existingState.__sanadScrollY === 'number' && existingState.__sanadScrollY > 0
          ? Math.max(0, Math.round(existingState.__sanadScrollY))
          : cachedRouteScrollY > 0
            ? cachedRouteScrollY
            : getCurrentWindowScrollY();

      activeEntryKeyRef.current = initEntryKey;
      activeRouteKeyRef.current = targetRouteKey;
      liveScrollYRef.current = initScrollY;
      navStackRef.current = [{ entryKey: initEntryKey, routeKey: targetRouteKey }];
      if (initScrollY > 0) {
        pendingInitialScrollRestoreRef.current = initScrollY;
      }

      try {
        if (!isNativePlatform() && !existingState.__sanadEntryKey) {
          // Seed a Home guard entry underneath the initial route so Back from deep link
          // goes to Home first, and Back on Home triggers the double-back exit confirmation!
          if (!existingState.__sanadHomeGuard) {
            window.history.replaceState(
              {
                __sanadHomeGuard: true,
                __sanadRouteKey: '#/',
                __sanadScrollY: 0,
              },
              '',
              window.location.pathname
            );
          }
          window.history.pushState(
            {
              __sanadEntryKey: initEntryKey,
              __sanadRouteKey: targetRouteKey,
              __sanadScrollY: initScrollY,
            },
            '',
            nextUrl
          );
        } else {
          window.history.replaceState(
            {
              ...existingState,
              __sanadEntryKey: initEntryKey,
              __sanadRouteKey: targetRouteKey,
              __sanadScrollY: initScrollY,
            },
            '',
            nextUrl
          );
        }
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    } else if (isPopNavigationRef.current) {
      // Coming from browser/hardware Back or Forward — restore exact saved scroll position
      const yToRestore =
        pendingRestoreScrollYRef.current ??
        routeScrollMapRef.current.get(targetRouteKey) ??
        0;
      isPopNavigationRef.current = false;
      pendingRestoreScrollYRef.current = null;
      activeRouteKeyRef.current = targetRouteKey;
      restoreScrollPosition(yToRestore);
    } else if (targetRouteKey !== activeRouteKeyRef.current) {
      // Programmatic route change inside the app
      if (webExitArmedRef.current) {
        webExitArmedRef.current = false;
        window.clearTimeout(webExitTimerRef.current);
        window.dispatchEvent(new CustomEvent(EXIT_CONFIRM_DISMISS_EVENT));
      }

      const prevEntryKey = activeEntryKeyRef.current;
      const prevRouteKey = activeRouteKeyRef.current;
      const savedPrevY = liveScrollYRef.current;

      // 1. Save the leaving route's exact scroll position BEFORE pushing the new route
      saveScrollForRoute(prevEntryKey, prevRouteKey, savedPrevY);
      try {
        const existingState = readHistoryState();
        if (!existingState.__sanadHomeGuard) {
          window.history.replaceState(
            {
              ...existingState,
              __sanadEntryKey: prevEntryKey,
              __sanadRouteKey: prevRouteKey,
              __sanadScrollY: savedPrevY,
            },
            '',
            window.location.href
          );
        } else {
          // User navigated forward right while sitting on the Home guard — re-seat Home on top first
          window.history.pushState(
            {
              __sanadEntryKey: prevEntryKey,
              __sanadRouteKey: '#/',
              __sanadScrollY: savedPrevY,
            },
            '',
            window.location.pathname
          );
        }
      } catch {
        // Ignore history restrictions
      }

      // 2. Decide destination scroll: restore saved Y if in-app Back fallback, else top (0)
      const shouldRestoreSaved = restoreRouteScrollOnNextNavRef.current;
      restoreRouteScrollOnNextNavRef.current = false;
      const destScrollY = shouldRestoreSaved
        ? (routeScrollMapRef.current.get(targetRouteKey) ?? 0)
        : 0;

      // 3. Push the new route entry cleanly
      const nextEntryKey = createEntryKey();
      activeEntryKeyRef.current = nextEntryKey;
      activeRouteKeyRef.current = targetRouteKey;
      navStackRef.current = [
        ...navStackRef.current.slice(-(MAX_NAV_STACK_ENTRIES - 1)),
        { entryKey: nextEntryKey, routeKey: targetRouteKey },
      ];

      try {
        window.history.pushState(
          {
            __sanadEntryKey: nextEntryKey,
            __sanadRouteKey: targetRouteKey,
            __sanadScrollY: destScrollY,
          },
          '',
          nextUrl
        );
      } catch {
        // Ignore history restrictions
      }

      // 4. Snap to destination scroll position cleanly and guard through Suspense mount
      restoreScrollPosition(destScrollY);
    }

    saveLastRoute({
      page: activePage,
      category: selectedCategory,
      merchantId: selectedMerchantId,
      onlyOffers,
      groupCode: initialGroupCode || undefined,
      openWaterDriverPortal,
    });

    document.title = title;

    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.rel = 'canonical';
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.href = canonicalUrl;

    let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.content = canonicalUrl;
  }, [
    activePage,
    selectedCategory,
    selectedMerchantId,
    onlyOffers,
    initialGroupCode,
    openWaterDriverPortal,
    lang,
    isEn,
    isApprovedMerchant,
    isCourierOrSupervisor,
    createEntryKey,
    restoreScrollPosition,
    saveScrollForRoute,
  ]);

  // Restore saved scroll position once main page content finishes mounting after splash/auth restore
  useEffect(() => {
    if (!isContentReady) return;
    if (pendingInitialScrollRestoreRef.current === null) return;
    const savedY = pendingInitialScrollRestoreRef.current;
    pendingInitialScrollRestoreRef.current = null;
    if (savedY > 0) {
      restoreScrollPosition(savedY);
    }
  }, [isContentReady, restoreScrollPosition]);

  const goBackOrNavigate = useCallback(
    (targetHash: string | null, fallbackNavigate: () => void) => {
      const stack = navStackRef.current;
      const normalizedTarget = targetHash ? normalizeRouteKey(targetHash) : null;

      if (stack.length >= 2) {
        if (!normalizedTarget) {
          try {
            window.history.back();
            return;
          } catch {
            // Fall through
          }
        } else {
          // Find the most recent matching target earlier in the stack and unwind cleanly to it
          for (let idx = stack.length - 2; idx >= 0; idx -= 1) {
            if (stack[idx].routeKey === normalizedTarget) {
              const delta = idx - (stack.length - 1);
              try {
                if (delta === -1) {
                  window.history.back();
                } else {
                  window.history.go(delta);
                }
                return;
              } catch {
                break;
              }
            }
          }
        }
      }

      // Target wasn't earlier in the history stack (e.g. deep link):
      // navigate via state and restore the saved scroll position for the destination route.
      restoreRouteScrollOnNextNavRef.current = true;
      fallbackNavigate();
    },
    []
  );

  return { goBackOrNavigate };
}
