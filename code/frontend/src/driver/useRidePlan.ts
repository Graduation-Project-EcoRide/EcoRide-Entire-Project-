import { useAppState } from "../state/AppStateContext";
import type { RideDraft } from "../types";

/**
 * The draft the ride steps change (pick start, destination, stops, route, details): the ride being offered, or the ride being
 * edited (`ridePlanFor`). Both live in the app state, so every step keeps its values when the driver goes back or leaves.
 */
export function useRidePlan(): { draft: RideDraft; setDraft: (draft: RideDraft) => void; forEdit: boolean } {
  const { ridePlanFor, rideDraft, setRideDraft, rideEdit, setRideEdit } = useAppState();
  if (ridePlanFor === "edit" && rideEdit) {
    return { draft: rideEdit.draft, setDraft: (draft) => setRideEdit((current) => (current ? { ...current, draft } : current)), forEdit: true };
  }
  return { draft: rideDraft, setDraft: setRideDraft, forEdit: false };
}
