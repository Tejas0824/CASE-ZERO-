import { useCallback, useState } from 'react';
import { placesQuotaCircuit } from '../utils/placesResilience.ts';

export interface UseHyderabadAutocompleteResult {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  error: string | null;
  quotaLimited: boolean;
  retry: () => void;
  resetSession: () => void;
}

/**
 * Zero-auto-call compatibility hook retained only if an explicit opt-in Places
 * autocomplete trigger is ever added. Typing in the Hyderabad map search box
 * searches bundled hubs and live cases locally with zero Places API requests.
 */
export function useHyderabadAutocomplete(_inputString: string): UseHyderabadAutocompleteResult {
  const [quotaLimited, setQuotaLimited] = useState<boolean>(() => placesQuotaCircuit.isOpen());

  const retry = useCallback(() => {
    placesQuotaCircuit.reset();
    setQuotaLimited(false);
  }, []);

  const resetSession = useCallback(() => {
    setQuotaLimited(placesQuotaCircuit.isOpen());
  }, []);

  return {
    suggestions: [],
    isLoading: false,
    error: null,
    quotaLimited,
    retry,
    resetSession,
  };
}
