// Use EIP-6963 when available. Do not render untrusted wallet icons, URLs or HTML.
export function walletPicker(dialog) {
  const providers = new Map();
  function announce(event) {
    const {provider,info} = event.detail || {};
    if (typeof provider?.request !== "function" || !info || typeof info.name !== "string") return;
    providers.set(provider, info.name.slice(0,48));
  }
  window.addEventListener("eip6963:announceProvider",announce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  let active = null;
  const privy = () => typeof window.inkMinePrivy?.connect === "function" ? window.inkMinePrivy : null;
  return {
    async pick(current) {
      const bridge = privy();
      const choices = new Map(providers);
      if (!choices.size && window.ethereum) choices.set(window.ethereum,"Browser wallet");
      if (!current && choices.size===1 && !bridge) return {provider:choices.keys().next().value};
      const list=dialog.querySelector(".wallets");
      list.replaceChildren();
      const options = [];
      function add(name, choice) {
        const btn=document.createElement("button");
        btn.value=String(options.length);
        btn.textContent=name;
        options.push(choice);
        list.append(btn);
      }
      if (bridge) add("Sign in with Privy", {bridge});
      for (const [provider,name] of choices) add(name,{provider});
      if (current) add("Disconnect",{disconnect:true});
      dialog.querySelector("p").textContent = current ? "Connected · "+current : choices.size || bridge ?
        "Choose a wallet for Ink Sepolia." : "Open InkMine in a wallet browser or install an Ethereum wallet.";
      const choice=await new Promise(resolve=>{
        dialog.returnValue="cancel";
        dialog.onclose=()=>resolve(options[dialog.returnValue] || null);
        dialog.showModal();
      });
      if (choice?.bridge) choice.provider=await choice.bridge.connect();
      if (choice && !choice.disconnect && !choice.provider?.request) throw Error("Wallet unavailable");
      return choice;
    },
    watch(choice,changed) {
      this.clear();
      const events=["accountsChanged","chainChanged","disconnect"];
      for(const event of events) choice.provider.on?.(event,changed);
      active={choice,detach:()=>{for(const event of events) choice.provider.removeListener?.(event,changed);}};
    },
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
