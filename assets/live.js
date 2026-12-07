// Tells you when something new arrives. The socket carries only an id;
// nothing private rides it, and the page reloads to read it the normal way.
(() => {
  let tries = 0;
  function connect() {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live`);
    ws.onopen = () => { tries = 0; };
    ws.onmessage = () => show();
    ws.onclose = () => setTimeout(connect, Math.min(30_000, 1000 * 2 ** tries++));
  }
  function show() {
    if (document.getElementById("live-notice")) return;
    const p = document.createElement("p");
    p.id = "live-notice";
    p.className = "notice";
    p.setAttribute("role", "status");
    const a = document.createElement("a");
    a.href = location.pathname + location.search;
    a.textContent = "Something new is here. Show it";
    p.append(a);
    document.querySelector("main")?.prepend(p);
  }
  connect();
})();
