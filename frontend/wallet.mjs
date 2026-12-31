// Use EIP-6963 when available. Do not render untrusted wallet icons, URLs or HTML.
export function walletPicker(dialog, loadEmail = () => import("./privy.js")) {
  const providers = new Map();
  function announce(event) {
    const {provider,info} = event.detail || {};
    if (typeof provider?.request !== "function" || !info || typeof info.name !== "string") return;
    providers.set(provider, info.name.slice(0,48));
  }
  window.addEventListener("eip6963:announceProvider",announce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  let active = null;
  return {
    async pick(current, deployment) {
      const email = !deployment?.allowLocalMiner && (
        (deployment?.environment === "ink-sepolia" && deployment.chainId === 763373) ||
        (deployment?.environment === "ink-mainnet" && deployment.chainId === 57073 && deployment.ready === true));
      const choices = new Map(providers);
      if (!choices.size && window.ethereum) choices.set(window.ethereum,"Browser wallet");
      if (!current && choices.size===1 && !email) return {provider:choices.keys().next().value};
      const list=dialog.querySelector(".wallets");
      list.replaceChildren();
      const options = [];
      function add(name, choice) {
        const btn=document.createElement("button");
        btn.value=String(options.length);
        btn.textContent=name;
        if (choice.email) btn.className="emailLogin";
        options.push(choice);
        list.append(btn);
      }
      if (email && !active?.choice.bridge) add("Continue with email · Privy", {email:true});
      for (const [provider,name] of choices) add(name,{provider});
      if (current) add("Disconnect",{disconnect:true});
      dialog.querySelector("p").textContent = current ? "Connected · "+current : email ?
        "Use an email wallet on " + deployment.chainName + " or choose your browser wallet." : choices.size ?
        "Choose a wallet." : "Open InkMine in a wallet browser or install an Ethereum wallet.";
      const choice=await new Promise(resolve=>{
        dialog.returnValue="cancel";
        dialog.onclose=()=>resolve(options[dialog.returnValue] || null);
        dialog.showModal();
      });
      if (choice?.email) {
        try { choice.bridge=await loadEmail(); }
        catch { throw Error("Email sign-in unavailable. Retry or use a browser wallet."); }
        const wallet=await choice.bridge.connect();
        if (!wallet) return null;
        choice.address=wallet.address;
        choice.provider=wallet.provider;
      }
      if (choice && !choice.disconnect && !choice.provider?.request) throw Error("Wallet unavailable");
      return choice;
    },
    watch(choice,changed) {
      this.clear();
      const events=["accountsChanged","chainChanged","disconnect"];
      for(const event of events) choice.provider.on?.(event,changed);
      const stop=choice.bridge?.onSessionLost(()=>{
        // A remote logout has already closed the embedded session.
        this.clear();
        changed();
      });
      active={choice,detach:()=>{
        stop?.();
        for(const event of events) choice.provider.removeListener?.(event,changed);
      }};
    },
    hasEmail() { return Boolean(active?.choice.bridge); },
    clear() {
      active?.detach();
      active=null;
    },
    async disconnect() {
      const bridge=active?.choice.bridge;
      this.clear();
      await bridge?.disconnect?.();
    }
  };
}
