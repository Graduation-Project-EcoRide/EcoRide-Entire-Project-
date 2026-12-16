import { useEffect, useState } from "react";
import { previewRoute, type RoutePreview } from "../api/geo";

type Answer = { key: string; route: RoutePreview | null; error: unknown };

/**
 * The road route through the chosen places (`POST /geo/route`), asked again whenever a place changes. `points` is null while
 * the places are not all chosen. `loading` is true from the change until the answer arrives; `error` is the last refusal
 * (no route, outside Jordan, routing down).
 */
export function usePlannedRoute(points: { lng: number; lat: number }[] | null) {
  const key = points ? points.map((point) => `${point.lng},${point.lat}`).join("|") : "";
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!points) return;
    let active = true;
    previewRoute(points).then(
      (route) => {
        if (active) setAnswer({ key, route, error: null });
      },
      (error: unknown) => {
        if (active) setAnswer({ key, route: null, error });
      },
    );
    return () => {
      active = false;
    };
    // `key` stands for `points`: the effect runs again only when a coordinate changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!points) return { route: null, error: null, loading: false };
  const current = answer?.key === key ? answer : null;
  return { route: current?.route ?? null, error: current?.error ?? null, loading: current === null };
}
