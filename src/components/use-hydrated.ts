import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False until the page's scripts run. Submit buttons stay disabled until then,
 * because the browser would otherwise send the form itself: the input is lost,
 * and could end up in the address bar.
 */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
