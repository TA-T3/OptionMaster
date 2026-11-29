import { useCallback, useEffect, useState } from "react";
import {
  AppRoute,
  buildAppUrl,
  parseAppLocation,
  ParsedLocation,
  RouteQuery,
} from "../utils/routerUtils";

interface NavigateOptions {
  replace?: boolean;
}

export function useAppRouter() {
  const [locationState, setLocationState] = useState<ParsedLocation>(() => {
    if (typeof window === "undefined") {
      return { route: "/", query: {}, isFallback: false };
    }
    return parseAppLocation(window.location.pathname, window.location.search);
  });
  const [popstateTick, setPopstateTick] = useState(0);

  // Normalize invalid paths cleanly to "/" via replaceState on initial load
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (locationState.isFallback) {
      const cleanUrl = buildAppUrl("/", locationState.query);
      window.history.replaceState(null, "", cleanUrl);
      setLocationState((prev) => ({ ...prev, isFallback: false }));
    }
  }, [locationState.isFallback, locationState.query]);

  // Listen to browser Back / Forward buttons
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const next = parseAppLocation(window.location.pathname, window.location.search);
      if (next.isFallback) {
        window.history.replaceState(null, "", buildAppUrl("/", next.query));
      }
      setLocationState({ ...next, isFallback: false });
      setPopstateTick((t) => t + 1);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigate = useCallback(
    (toRoute: AppRoute, nextQuery?: RouteQuery, options?: NavigateOptions) => {
      if (typeof window === "undefined") return;
      const mergedQuery: RouteQuery =
        nextQuery !== undefined ? nextQuery : locationState.query;
      const targetUrl = buildAppUrl(toRoute, mergedQuery);
      const currentUrl = window.location.pathname + window.location.search;

      if (targetUrl !== currentUrl) {
        if (options?.replace) {
          window.history.replaceState(null, "", targetUrl);
        } else {
          window.history.pushState(null, "", targetUrl);
        }
      }
      setLocationState(
        parseAppLocation(
          toRoute,
          targetUrl.includes("?") ? `?${targetUrl.split("?")[1]}` : ""
        )
      );
    },
    [locationState.query]
  );

  // Sync ?u=...&o=... in-place without polluting browser history
  const syncQuery = useCallback((nextQuery: RouteQuery) => {
    if (typeof window === "undefined") return;
    const current = parseAppLocation(window.location.pathname, window.location.search);
    const targetUrl = buildAppUrl(current.route, nextQuery);
    const currentUrl = window.location.pathname + window.location.search;
    if (targetUrl !== currentUrl) {
      window.history.replaceState(null, "", targetUrl);
      setLocationState(
        parseAppLocation(
          current.route,
          targetUrl.includes("?") ? `?${targetUrl.split("?")[1]}` : ""
        )
      );
    }
  }, []);

  return {
    route: locationState.route,
    query: locationState.query,
    popstateTick,
    navigate,
    syncQuery,
  };
}
