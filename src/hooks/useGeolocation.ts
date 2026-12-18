"use client";

import { useState, useCallback } from "react";

export type GeoState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "granted"; lat: number; lng: number }
  | { status: "denied"; error: string };

/**
 * Ask the browser for the visitor's position. Call it only from a user action,
 * for a saved "Near me", or when `isLocationAllowed`.
 * Resolves with the coordinates; rejects with an Error whose message is ready
 * to show.
 */
export function getBrowserLocation(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Geolocation is not supported by your browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition( // NOSONAR - only for "Near me": on a click, the saved choice, or once already allowed
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      (error) =>
        reject(
          new Error(
            error.code === error.PERMISSION_DENIED
              ? "Location access denied — check browser settings."
              : "Unable to determine your location.",
          ),
        ),
      { timeout: 10000, maximumAge: 5 * 60 * 1000 }, // 5-min cache
    );
  });
}

/** Whether the visitor already lets this site see their position, so asking for it shows no prompt. */
export async function isLocationAllowed(): Promise<boolean> {
  try {
    const { state } = await navigator.permissions.query({ name: "geolocation" });
    return state === "granted";
  } catch {
    return false; // the browser can't say
  }
}

/**
 * Browser Geolocation API hook.
 * Returns [state, requestLocation].
 * Location is only requested when the caller runs requestLocation(), never by the hook itself.
 */
export function useGeolocation(): [GeoState, () => void] {
  const [state, setState] = useState<GeoState>({ status: "idle" });

  const requestLocation = useCallback(() => {
    setState({ status: "loading" });
    getBrowserLocation().then(
      ({ lat, lng }) => setState({ status: "granted", lat, lng }),
      (error: Error) => setState({ status: "denied", error: error.message }),
    );
  }, []);

  return [state, requestLocation];
}
