import { useEffect, useState } from "react";
import { CanvasView } from "./CanvasView";

const keyStorage = (canvasId: string) => `canvas.key.${canvasId}`;

/** The key arrives in the URL hash on first open, then lives in localStorage. */
function readKey(canvasId: string): string | null {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("k");
  if (fromHash) {
    try {
      localStorage.setItem(keyStorage(canvasId), fromHash);
    } catch {
      // Private mode: the key still works for this tab, it just will not persist.
    }
    return fromHash;
  }
  try {
    return localStorage.getItem(keyStorage(canvasId));
  } catch {
    return null;
  }
}

export function CanvasPage({ canvasId }: { canvasId: string }) {
  const [key] = useState(() => readKey(canvasId));

  // Take the key out of the address bar once stored: a screenshot or a shared
  // tab should not hand it over.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState({}, "", window.location.pathname);
  }, []);

  return <CanvasView canvasId={canvasId} canvasKey={key} mode="own" />;
}
