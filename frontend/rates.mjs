const names = {stake:"Stake", burn:"Burn", refine:"Refine"};
const empty = {stake:"No staked GEM", burn:"No burned GEM", refine:"No unrefined GEM"};
const day = 86400;
const clock = new Intl.DateTimeFormat("en-GB", {hour:"2-digit", minute:"2-digit", timeZone:"UTC"});
const decimal = new Intl.NumberFormat("en-US", {minimumFractionDigits:2, maximumFractionDigits:2});
const compact = new Intl.NumberFormat("en-US", {notation:"compact", maximumSignificantDigits:3});
const rendered = new WeakMap();

function percent(value) {
  if (!Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.01) return "<0.01%";
  if (value >= 1e12) return value.toExponential(1).replace("+","")+"%";
  return (value >= 1000 ? compact : decimal).format(value)+"%";
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function duration(seconds) {
  if (seconds < 60) return seconds+"s";
  if (seconds < 3600) return Math.floor(seconds/60)+"m";
  return Math.floor(seconds/360)/10+"h";
}

function intervalChart(area, name, points) {
  const plot = element("div", "apr-plot");
  plot.setAttribute("role", "toolbar");
  plot.setAttribute("aria-label", name+" APR. Use arrow keys to inspect each four-hour interval.");
  const label = "4h samples · UTC";
  const caption = element("span", "apr-caption", label);
  const max = Math.max(...points.map(p => p.apr ?? 0));
  const bars = points.map((point, i) => {
    const bar = element("button", "apr-bucket");
    bar.type = "button";
    bar.tabIndex = i === points.length-1 ? 0 : -1;
    const when = clock.format(point.time*1000);
    const value = Number.isFinite(point.apr) ? percent(point.apr) : "No data";
    bar.setAttribute("aria-label", name+" APR, 4 hours ending "+
      new Date(point.time*1000).toISOString().slice(0,16).replace("T"," ")+" UTC, "+value);
    if (point.apr == null) bar.classList.add("apr-missing");
    else bar.style.setProperty("--height", (max ? 100*point.apr/max : 0)+"%");
    bar.dataset.caption = when+" · "+value;
    bar.onpointerenter = () => { caption.textContent = bar.dataset.caption; };
    bar.onfocus = () => {
      for (const button of bars) button.tabIndex = button === bar ? 0 : -1;
      caption.textContent = bar.dataset.caption;
    };
    bar.onclick = () => bar.focus({preventScroll:true});
    bar.onblur = () => { caption.textContent = label; };
    bar.onkeydown = event => {
      const next = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:bars.length-1}[event.key];
      if (next == null) return;
      event.preventDefault();
      bars[next]?.focus({preventScroll:true});
    };
    return bar;
  });
  plot.onpointerleave = () => {
    caption.textContent = plot.contains(document.activeElement) ?
      document.activeElement.dataset.caption : label;
  };
  plot.append(...bars);
  area.append(plot,caption);
}

// The app repaints balances frequently. Keep the existing chart and keyboard
// focus until a new APR snapshot arrives.
export function renderApr(node, kind, result) {
  const previous = rendered.get(node);
  if (previous?.kind === kind && previous.result === result) return;
  const item = result?.[kind];
  const name = names[kind];
  const seconds = result?.seconds;
  const observed = item?.points?.filter(point => Number.isFinite(point.apr)) ?? [];
  const chart = observed.length >= 2 && observed.some(point => point.apr > 0);
  const message = result == null ? "Loading…" : ({
    empty:empty[kind], "no-quote":"No price available", new:"Just launched",
    unavailable:"History missing", ready:seconds < day ? "Since launch" : "Past 24h"
  }[item?.status] || "Unavailable");
  const content = element("div", "apr-content");
  const summary = element("div", "apr-summary");
  const heading = element("div", "apr-heading", name+" APR");
  const area = element("div", "apr-detail");
  if (item?.status === "ready") {
    heading.append(element("span", "apr-period", duration(seconds)));
    summary.title = (seconds < day ? "Since launch" : "Trailing 24 hours") +
      " · Updated " + clock.format(result.asOf*1000) + " UTC";
  }
  const showReason = chart && item.apr == null;
  const value = showReason ? element("span", "apr-reason", message) :
    element("strong", "apr-number", percent(item?.apr));
  summary.append(heading,value);
  if (chart) intervalChart(area,name,item.points);
  else {
    area.append(element("span", "apr-caption", message));
    if (item?.status === "ready")
      area.append(element("span", "apr-caption", "As of "+clock.format(result.asOf*1000)+" UTC"));
  }
  content.append(summary,area);
  node.dataset.kind = kind;
  node.dataset.status = item?.status || (result == null ? "loading" : "unavailable");
  node.replaceChildren(content);
  rendered.set(node,{kind,result});
}
