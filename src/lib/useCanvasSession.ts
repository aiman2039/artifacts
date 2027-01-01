import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Role, WsClientMessage, WsServerMessage } from "../../shared/api";
import type { CanvasDoc } from "../../shared/doc";
import { applyOps } from "../../shared/doc";
import { ApiFailure, getCanvas, getEvents, undoCanvas } from "./api";

export type Connection = "connecting" | "live" | "reconnecting" | "private" | "missing" | "error";

/** An interaction recorded on the canvas. The fingerprint ties it to the block's content. */
export type Answer = { data: unknown; ts: number; fingerprint: string };

export type SessionOptions = { canvasId: string; key?: string | null; share?: string | null };

export type Session = {
  doc: CanvasDoc | null;
  role: Role | null;
  connection: Connection;
  error: string | null;
  answers: Record<string, Answer>;
  emit: (name: string, blockId: string, data: unknown, fingerprint: string) => void;
  /** True when there is a past state to go back to. */
  canUndo: boolean;
  /** Undo the last change. Resolves to an error message, or null on success. */
  undo: () => Promise<string | null>;
};

function fingerprintOf(block: unknown): string {
  return JSON.stringify(block);
}

export function useCanvasSession({ canvasId, key, share }: SessionOptions): Session {
  const [doc, setDoc] = useState<CanvasDoc | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [canUndo, setCanUndo] = useState(false);

  const docRef = useRef<CanvasDoc | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const queueRef = useRef<WsClientMessage[]>([]);
  const answersRef = useRef<Record<string, Answer>>({});

  docRef.current = doc;
  answersRef.current = answers;

  const credential = useMemo(() => ({ key, share }), [key, share]);

  useEffect(() => {
    if (!key && !share) {
      setConnection("private");
      return;
    }

    let cancelled = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;
    let attempt = 0;

    // The fingerprint is the block's JSON at the moment it was answered, so a
    // question the agent later rewrites stops counting as answered.
    const setAnswer = (current: CanvasDoc | null, blockId: string, data: unknown, ts: number, fp?: string) => {
      const block = current?.blocks.find((b) => b.id === blockId);
      if (!block) return;
      setAnswers((prev) => ({ ...prev, [blockId]: { data, ts, fingerprint: fp ?? fingerprintOf(block) } }));
    };

    const openSocket = () => {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams();
      if (key) params.set("key", key);
      if (share) params.set("share", share);
      const ws = new WebSocket(`${proto}//${window.location.host}/api/canvases/${canvasId}/ws?${params.toString()}`);
      socket = ws;
      socketRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setConnection("live");
        setError(null);
        // Anything the person clicked while we were disconnected.
        const queued = queueRef.current.splice(0);
        for (const message of queued) ws.send(JSON.stringify(message));
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "ping" } satisfies WsClientMessage));
        }, 40_000);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        let message: WsServerMessage;
        try {
          message = JSON.parse(event.data as string) as WsServerMessage;
        } catch {
          return;
        }
        if (message.t === "sync") {
          setDoc(message.doc);
          setRole(message.role);
          setConnection("live");
          setCanUndo(Boolean(message.canUndo));
        } else if (message.t === "ops") {
          setDoc((prev) => {
            if (!prev) return prev;
            const next = applyOps(prev, message.ops);
            return { ...next, version: message.version };
          });
          setCanUndo(Boolean(message.canUndo));
        } else if (message.t === "doc") {
          setDoc(message.doc);
          setCanUndo(Boolean(message.canUndo));
        } else if (message.t === "event") {
          setAnswer(docRef.current, message.event.blockId, message.event.data, message.event.ts, message.event.fp);
        } else if (message.t === "error") {
          setError(message.message);
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        window.clearInterval(pingTimer);
        setConnection("reconnecting");
        const delay = Math.min(8000, 600 * 2 ** attempt);
        attempt += 1;
        retryTimer = window.setTimeout(openSocket, delay);
      };

      ws.onerror = () => ws.close();
    };

    (async () => {
      try {
        const snapshot = await getCanvas(canvasId, credential);
        if (cancelled) return;
        setDoc(snapshot.doc);
        setRole(snapshot.role);
        setConnection("live");
        setCanUndo(Boolean(snapshot.canUndo));

        // Replay what was already clicked, so a reload does not look unanswered.
        // Latest event per block wins, in seq order.
        try {
          const history = await getEvents(canvasId, credential);
          if (cancelled) return;
          for (const event of history.events) {
            setAnswer(snapshot.doc, event.blockId, event.data, event.ts, event.fp);
          }
        } catch {
          // History is a nicety; the live socket below still works without it.
        }

        openSocket();
      } catch (cause) {
        if (cancelled) return;
        if (cause instanceof ApiFailure) {
          if (cause.code === "private" || cause.status === 401 || cause.status === 403) {
            setConnection("private");
            setError("This canvas is private. Open the full link your agent gave you, including the part after #.");
          } else if (cause.status === 404) {
            setConnection("missing");
            setError("No canvas with that id. It may have expired or been deleted.");
          } else {
            setConnection("error");
            setError(cause.message);
          }
        } else {
          setConnection("error");
          setError("Could not reach the canvas.");
        }
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      if (socket) {
        socket.onclose = null;
        socket.onmessage = null;
        socket.close();
      }
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [canvasId, key, share, credential]);

  const emit = useCallback((name: string, blockId: string, data: unknown, fingerprint: string) => {
    setAnswers((prev) => ({ ...prev, [blockId]: { data, ts: Date.now(), fingerprint } }));
    const message: WsClientMessage = { t: "emit", name, blockId, data };
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    } else {
      queueRef.current.push(message);
    }
  }, []);

  const undo = useCallback(async (): Promise<string | null> => {
    if (!key) return "Only the canvas key can undo changes.";
    try {
      const result = await undoCanvas(canvasId, key);
      setDoc(result.doc);
      setCanUndo(result.canUndo);
      return null;
    } catch (cause) {
      return cause instanceof Error ? cause.message : "Could not undo that change.";
    }
  }, [canvasId, key]);

  return { doc, role, connection, error, answers, emit, canUndo, undo };
}

export { fingerprintOf };
