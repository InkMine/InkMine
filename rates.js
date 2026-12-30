const names = {stake:"Stake", burn:"Burn", refine:"Refine"};
const empty = {stake:"No staked GEM", burn:"No burned GEM", refine:"No unrefined GEM"};
const day = 86400;
const date = new Intl.DateTimeFormat("en-US", {month:"short", day:"numeric", timeZone:"UTC"});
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

function progress(area, seconds) {
  const meter = element("progress", "apr-progress");
  meter.max = day;
  meter.value = seconds;
  const minutes = Math.ceil((day-seconds)/60);
  const left = (minutes >= 60 ? Math.floor(minutes/60)+"h " : "") +
    (minutes%60 ? minutes%60+"m " : "") + "left";
  meter.setAttribute("aria-label", "First 24 hours of history, "+left);
  area.append(meter, element("span", "apr-caption", "APR in "+left.replace(" left","")));
}

function dailyChart(area, name, points) {
  const plot = element("div", "apr-plot");
  plot.setAttribute("role", "toolbar");
  plot.setAttribute("aria-label", name+" daily APR. Use arrow keys to inspect each day.");
  const caption = element("span", "apr-caption", "Daily APR");
  const max = Math.max(...points.map(p => p.apr ?? 0));
  const bars = points.map((point, i) => {
    const bar = element("button", "apr-day");
    bar.type = "button";
    bar.tabIndex = i === points.length-1 ? 0 : -1;
    const when = date.format(point.time*1000);
    const value = Number.isFinite(point.apr) ? percent(point.apr) : "No data";
    bar.setAttribute("aria-label", name+" daily APR, 24 hours ending "+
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
    bar.onblur = () => { caption.textContent = "Daily APR"; };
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
      document.activeElement.dataset.caption : "Daily APR";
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
  const warming = seconds < day && (item?.status === "warming" || item?.status === "empty");
  const hasDays = item?.points?.some(point => Number.isFinite(point.apr));
  const message = result == null ? "Loading…" : ({
    empty:empty[kind], "no-quote":"No test quote", ready:"No daily data",
    unavailable:"History missing"
  }[item?.status] || "Unavailable");
  const content = element("div", "apr-content");
  const summary = element("div", "apr-summary");
  const heading = element("div", "apr-heading", name+" APR");
  const area = element("div", "apr-detail");
  if (warming || item?.status === "ready") {
    const period = warming ? "24h" : seconds >= 7*day ? "7d" : Math.floor(seconds/3600)+"h";
    heading.append(element("span", "apr-period", period));
  }
  const showReason = (hasDays || warming) && item.apr == null && item.status !== "warming";
  const value = showReason ? element("span", "apr-reason", message) :
    element("strong", "apr-number", percent(item?.apr));
  summary.append(heading,value);
  if (warming) progress(area,seconds);
  else if (hasDays) dailyChart(area,name,item.points);
  else area.append(element("span", "apr-caption", message));
  content.append(summary,area);
  node.dataset.kind = kind;
  node.dataset.status = item?.status || (result == null ? "loading" : "unavailable");
  node.replaceChildren(content);
  rendered.set(node,{kind,result});
}
