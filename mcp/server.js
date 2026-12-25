// Servidor MCP de Astra Studio. Sin dependencias. Requiere Node 18+ y la variable ASTRA_KEY.
const http = require('http');
const KEY = process.env.ASTRA_KEY || '';
if (KEY.length < 16) { console.error('Define ASTRA_KEY con 16 caracteres o más'); process.exit(1); }
const APP = process.env.APP_URL || 'https://joserperaza874-hue.github.io/astra-studio/';
let queue = [], nextId = 1, agent = '';
const waiting = new Map();

// Este código se ejecuta dentro de la app
function client(key) {
  let cfg = { on: true, edit: true, del: true };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('astra-mcp'))); } catch (e) {}
  const url = location.origin + '/mcp/' + key;
  const log = [];
  let status = 'Conectando...', shown = false;

  const btn = document.createElement('button');
  btn.textContent = 'MCP';
  document.querySelector('#top b').after(btn);
  const box = document.createElement('div');
  box.style.cssText = 'display:none;position:fixed;inset:5%;z-index:20;background:#1b1c26;border:1px solid #555;border-radius:10px;padding:14px;overflow:auto';
  box.innerHTML = '<h3>MCP Server</h3><p id="ms"></p><p><button id="mon"></button> <button id="medit"></button> <button id="mdel"></button></p><p>Endpoint URL</p><p id="murl" style="word-break:break-all;background:#363850;padding:8px;border-radius:6px"></p><p><button id="mshow">Mostrar</button> <button id="mcopy">Copiar URL</button> <button id="mclose" class="on">Listo</button></p><p>Deja Astra Studio en pantalla mientras la IA trabaja.</p><p>Actividad</p><pre id="mlog" style="white-space:pre-wrap"></pre>';
  document.body.append(box);
  const el = id => box.querySelector('#' + id);
  const paint = () => {
    el('ms').textContent = cfg.on ? status : 'Apagado';
    [['mon', 'on', 'Servidor'], ['medit', 'edit', 'Crear y editar'], ['mdel', 'del', 'Borrar']].forEach(([id, k, n]) => { el(id).textContent = n + ': ' + (cfg[k] ? 'Sí' : 'No'); el(id).className = cfg[k] ? 'on' : ''; });
    el('murl').textContent = shown ? url : location.origin + '/mcp/********';
    el('mlog').textContent = log.join('\n') || 'Sin actividad';
  };
  [['mon', 'on'], ['medit', 'edit'], ['mdel', 'del']].forEach(([id, k]) => el(id).onclick = () => { cfg[k] = !cfg[k]; try { localStorage.setItem('astra-mcp', JSON.stringify(cfg)); } catch (e) {} paint(); });
  btn.onclick = () => { box.style.display = 'block'; paint(); };
  el('mclose').onclick = () => { box.style.display = 'none'; };
  el('mshow').onclick = () => { shown = !shown; paint(); };
  el('mcopy').onclick = () => navigator.clipboard.writeText(url).then(() => { el('mcopy').textContent = 'Copiada'; });

  const run = ({ tool, args: a }) => {
    if (tool === 'list_objects') return objs.map(o => { const d = data(o); delete d.verts; delete d.keys; return d; });
    if (!cfg[tool === 'delete_object' ? 'del' : 'edit']) return 'Permiso desactivado en Astra Studio';
    let o = objs.find(x => x.name === a.name);
    if (tool !== 'add_object' && !o) return 'No existe el objeto ' + a.name;
    push();
    if (tool === 'delete_object') { select(null); scene.remove(o); objs = objs.filter(x => x !== o); }
    else {
      if (tool === 'add_object') o = make({ type: a.type, name: uniq(a.name || names[a.type]) });
      if (a.position) o.position.fromArray(a.position);
      if (a.rotation) o.rotation.set(...a.rotation.map(v => v * Math.PI / 180));
      if (a.scale) o.scale.fromArray(a.scale);
      if (a.color) { o.userData.mat.color.set(a.color); if (o.userData.light) o.userData.light.color.set(a.color); }
    }
    refresh(); save();
    return 'Hecho: ' + o.name;
  };
  const poll = async () => {
    if (cfg.on) try {
      const r = await (await fetch('/poll/' + key)).json();
      status = 'Conectado al servidor. Cliente: ' + (r.agent || 'ninguno todavía');
      for (const c of r.commands) {
        let result;
        try { result = run(c); } catch (e) { result = 'Error: ' + e.message; }
        log.unshift(new Date().toLocaleTimeString() + ' ' + c.tool); log.length = Math.min(log.length, 20);
        await fetch('/result/' + key, { method: 'POST', body: JSON.stringify({ id: c.id, result }) });
      }
    } catch (e) { status = 'Sin conexión con el servidor'; }
    if (box.style.display !== 'none') paint();
    setTimeout(poll, 1000);
  };
  poll();
}

const vec = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
const props = { name: { type: 'string' }, position: vec, rotation: { ...vec, description: 'grados' }, scale: vec, color: { type: 'string', description: '#rrggbb' } };
const tool = (name, description, properties, required = []) => ({ name, description, inputSchema: { type: 'object', properties, required } });
const TOOLS = [
  tool('list_objects', 'Lista los objetos de la escena', {}),
  tool('add_object', 'Añade un objeto (eje Z hacia arriba)', { type: { type: 'string', enum: ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'light'] }, ...props }, ['type']),
  tool('update_object', 'Cambia posición, rotación, escala o color', props, ['name']),
  tool('delete_object', 'Borra un objeto', { name: props.name }, ['name']),
];

const callApp = (name, args) => new Promise(resolve => {
  const id = nextId++;
  const timer = setTimeout(() => { waiting.delete(id); queue = queue.filter(c => c.id !== id); resolve('La app no respondió. Ábrela desde /app/, con MCP encendido y en pantalla.'); }, 20000);
  waiting.set(id, r => { clearTimeout(timer); waiting.delete(id); resolve(r); });
  queue.push({ id, tool: name, args: args || {} });
});

http.createServer((req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' }); res.end(body); };
  const [, route, key] = req.url.split('?')[0].split('/');
  if (key !== KEY) return send(404, '{}');
  let body = '';
  req.on('data', d => { body += d; if (body.length > 1e6) req.destroy(); });
  req.on('end', async () => {
    try {
      if (route === 'app') {
        const html = await (await fetch(APP + 'index.html')).text();
        const script = `<script>addEventListener('load',()=>(${client.toString()})(${JSON.stringify(KEY)}))</script>`;
        return send(200, html.replace('</body>', () => script + '</body>'), 'text/html');
      }
      if (route === 'poll') { const commands = queue; queue = []; return send(200, JSON.stringify({ commands, agent })); }
      if (route === 'result') { const m = JSON.parse(body); waiting.get(m.id)?.(m.result); return send(200, '{}'); }
      if (route !== 'mcp' || req.method !== 'POST') return send(405, '{}');
      const m = JSON.parse(body);
      if (m.id === undefined) return send(202, '');
      const reply = x => send(200, JSON.stringify({ jsonrpc: '2.0', id: m.id, ...x }));
      if (m.method === 'initialize') {
        agent = m.params?.clientInfo?.name || 'IA';
        return reply({ result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'astra-studio', version: '1.1.0' } } });
      }
      if (m.method === 'ping') return reply({ result: {} });
      if (m.method === 'tools/list') return reply({ result: { tools: TOOLS } });
      if (m.method === 'tools/call') {
        const r = await callApp(m.params.name, m.params.arguments);
        return reply({ result: { content: [{ type: 'text', text: JSON.stringify(r) }] } });
      }
      reply({ error: { code: -32601, message: 'Método no soportado' } });
    } catch (e) { send(400, JSON.stringify({ error: e.message })); }
  });
}).listen(process.env.PORT || 3000);
