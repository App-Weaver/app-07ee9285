"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HouseRulesPokerApp } from "@/components/house-rules-poker-app";
import {
  createHubBridge,
  isEmbeddedInHub,
  setHubAuthToken,
  type HubAuthSession,
} from "@/lib/hub-bridge";
import { HubNavigationProvider } from "./navigation";

export function HubApp() {
  const [pathname, setPathname] = useState("/");
  const [hubSession, setHubSession] = useState<HubAuthSession | null>(null);
  const embedded = useMemo(() => isEmbeddedInHub(), []);
  const bridgeRef = useRef<ReturnType<typeof createHubBridge> | null>(null);

  useEffect(() => {
    let active = true;
    const bridge = createHubBridge({
      onAuthChange(session) {
        if (!active) return;
        setHubAuthToken(session?.accessToken ?? null);
        setHubSession(session);
      },
    });
    bridgeRef.current = bridge;

    void bridge.getAuthSession().then((session) => {
      if (!active) return;
      setHubAuthToken(session?.accessToken ?? null);
      setHubSession(session);
    });

    return () => {
      active = false;
      bridge.destroy();
      bridgeRef.current = null;
    };
  }, []);

  const navigate = useCallback((href: string) => {
    const [rawPath = "/"] = href.split("?");
    setPathname(rawPath || "/");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
    }
  }, []);

  return (
    <HubNavigationProvider value={navigate}>
      {pathname === "/auth" ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#06241B] p-8 text-center text-slate-100">
          <p className="text-sm text-slate-300">
            {hubSession
              ? `Signed in via Game Hub as ${hubSession.user.name || hubSession.user.email}. Manage your account from the Game Hub lobby.`
              : "Sign in from the Game Hub lobby to sync your progress across devices."}
          </p>
          <div className="flex items-center gap-2">
            {embedded && (
              <button
                type="button"
                onClick={() => bridgeRef.current?.exitToHub()}
                className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-medium"
              >
                Open Game Hub Lobby
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate("/")}
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950"
            >
              Back to Table
            </button>
          </div>
        </main>
      ) : (
        <HouseRulesPokerApp
          initialUser={
            hubSession
              ? {
                  id: hubSession.user.id,
                  email: hubSession.user.email ?? "",
                  name: hubSession.user.name ?? "Player",
                }
              : null
          }
          initialTab={pathname === "/rules" ? "rules" : "solo"}
        />
      )}
    </HubNavigationProvider>
  );
}
