import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { PrivyProvider, useLogin, usePrivy, useWallets } from "@privy-io/react-auth";
import { ink, inkSepolia } from "viem/chains";
import { connectEmbedded, findEmbedded } from "./session.mjs";

// Each public build supports exactly one network. Only loaded on user action.
const network = INKMINE_MAINNET ? ink : inkSepolia;
const config = {
  loginMethods: ["email"],
  appearance: {theme: "dark", accentColor: "#B895FF", walletChainType: "ethereum-only"},
  defaultChain: network,
  supportedChains: [network],
  embeddedWallets: {ethereum: {createOnLogin: "users-without-wallets"}, showWalletUIs: true},
};
const appId = "cmyaeoizv00t80gjsqq8gaypx";
let host, root, pending, session, lost, logout;

function closeRoot() {
  const previous = root, element = host;
  root = host = logout = undefined;
  queueMicrotask(() => { previous?.unmount(); element?.remove(); });
}

function settle(request, value, error) {
  if (!request || pending !== request) return;
  clearTimeout(request.timer);
  pending = undefined;
  if (!value) closeRoot();
  if (error) request.reject(error);
  else request.resolve(value);
}

function Auth({request}) {
  const auth = usePrivy();
  const list = useWallets();
  const {login} = useLogin({
    onError(code) {
      settle(request, null, code === "exited_auth_flow" ? null : Error("Email sign-in failed. Try again or use a browser wallet."));
    },
  });
  useEffect(() => {
    logout = auth.logout;
    if (!auth.ready) return;
    const wallet = auth.authenticated && list.ready && findEmbedded(auth.user, list.wallets);
    if (session && (!auth.authenticated || auth.user?.id !== session.user ||
        (list.ready && wallet?.address !== session.address))) {
      session = undefined;
      const notify = lost;
      closeRoot();
      notify?.();
      return;
    }
    if (pending !== request || request.busy) return;
    if (!auth.authenticated) {
      if (request.started) return;
      request.started = true;
      clearTimeout(request.timer);
      request.timer = setTimeout(() => settle(request, null, Error("Sign-in timed out.")), 300000);
      try { login(); } catch { settle(request, null, Error("Could not open email sign-in.")); }
      return;
    }
    if (!request.waiting) {
      request.waiting = true;
      clearTimeout(request.timer);
      request.timer = setTimeout(() => settle(request, null, Error("Email wallet unavailable. Retry or use a browser wallet.")), 30000);
    }
    if (!wallet) return;
    request.busy = true;
    connectEmbedded(wallet, network.id).then(result => {
      if (pending !== request) return;
      session = {user: auth.user.id, address: result.address};
      settle(request, result);
    }).catch(() => settle(request, null, Error("Could not connect the email wallet to " + network.name + ".")));
  });
  return null;
}

export function connect() {
  if (pending || session) throw Error("An email session is already open.");
  return new Promise((resolve, reject) => {
    const request = pending = {resolve, reject};
    request.timer = setTimeout(() => settle(request, null, Error("Privy unavailable. Retry or use a browser wallet.")), 20000);
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host, {onUncaughtError() { settle(request, null, Error("Privy could not start.")); }});
    root.render(<PrivyProvider appId={appId} config={config}><Auth request={request} /></PrivyProvider>);
  });
}

export function onSessionLost(listener) {
  lost = listener;
  if (!session) queueMicrotask(() => lost?.());
  return () => { if (listener === lost) lost = undefined; };
}

export async function disconnect() {
  if (!session) return;
  session = undefined;
  try { await logout?.(); }
  finally { closeRoot(); }
}
