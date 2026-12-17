(() => {
  const byId = id => document.getElementById(id);
  const card = byId("brief"), quiet = byId("quiet"), toggle = byId("news-toggle");
  let item, inFlight = false, revision = 0, hiddenDay;
  try { hiddenDay = localStorage.getItem("news-hidden"); } catch {}
  function expanded(on) {
    byId("extra").hidden = !on;
    byId("moreText").textContent = on ? "收起" : "看影响";
    byId("more").setAttribute("aria-expanded", String(on));
  }
  function visibility() {
    card.hidden = !item || item.selected === hiddenDay;
    quiet.hidden = !item || !card.hidden;
  }
  function hide(on) {
    hiddenDay = on ? item.selected : "";
    try { localStorage.setItem("news-hidden", hiddenDay); } catch {}
    visibility();
    (on ? byId("undo") : byId("more")).focus();
  }
  byId("dismiss").onclick = () => hide(true);
  byId("undo").onclick = () => hide(false);
  byId("more").onclick = () => expanded(byId("extra").hidden);
  function display(news) {
    toggle.checked = news.enabled;
    toggle.disabled = false;
    if (item?.selected !== news.item?.selected) expanded(false);
    item = news.item;
    visibility();
    const offline = news.issue === "offline";
    byId("news-status").textContent = !news.enabled ? "已关闭" : news.due ? "正在更新…" :
      offline ? (item ? "离线 · 显示本地内容" : "暂时无法更新") : !item ? "暂无新消息" : "";
    if (!item) return;
    card.querySelector(".category").textContent = item.category;
    card.querySelector(".source").textContent = item.source + " · " + item.published + " 发布" +
      (item.selected !== news.day ? " · 往期选读 " + item.selected : offline ? " · 本地副本" : "");
    card.querySelector("h3").textContent = item.title;
    byId("news-summary").textContent = item.summary;
    byId("news-impact").textContent = item.impact;
    byId("news-link").href = item.url;
    byId("news-link").textContent = "查看 " + item.source + " 官方原文 ↗";
    byId("news-date").textContent = item.selected + " 选读 · 自动整理";
  }
  async function api(body) {
    let options = {};
    if (body) {
      const {key} = await (await fetch("/api/session")).json();
      options = { method:"POST",headers:{"Content-Type":"application/json","X-Panel-Key":key},body:JSON.stringify(body) };
    }
    const response = await fetch("/api/news",options);
    if (!response.ok) throw new Error();
    return response.json();
  }
  async function sync(setting) {
    if (setting === undefined && (inFlight || document.hidden)) return;
    const current = ++revision;
    inFlight = true;
    try {
      const news = await api(setting);
      if (revision !== current) return;
      display(news);
      if (news.due) {
        const next = await api({refresh:true});
        if (revision === current) {
          display(next);
          if (next.retry) setTimeout(() => sync(),12000);
        }
      }
    } catch {
      if (revision !== current) return;
      if (setting) toggle.checked = !setting.enabled;
      toggle.disabled = false;
      byId("news-status").textContent = setting ? "设置未保存" : "新闻暂时无法更新";
    } finally { if (revision === current) inFlight = false; }
  }
  toggle.onchange = () => {
    toggle.disabled = true;
    sync({enabled:toggle.checked});
  };
  document.addEventListener("visibilitychange", () => sync());
  setInterval(() => sync(), 10 * 60000);
  sync();
})();
