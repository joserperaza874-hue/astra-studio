// Servidor MCP de Astra Studio. Sin dependencias. Requiere Node 18+ y la variable ASTRA_KEY.
const http = require('http');
const KEY = process.env.ASTRA_KEY || '';
if (KEY.length < 16) { console.error('Define ASTRA_KEY con 16 caracteres o más'); process.exit(1); }
const APP = process.env.APP_URL || 'https://joserperaza874-hue.github.io/astra-studio/';
let queue = [], nextId = 1;
const waiting = new Map();

// Este código se ejecuta dentro de la app
function client(key) {
  const run = ({ tool, args: a }) => {
    if (tool === 'list_objects') return objs.map(o => { const d = data(o); delete d.verts; delete d.keys; return d; });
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
    try {
      for (const c of await (await fetch('/poll/' + key)).json()) {
        let result;
        try { result = run(c); } catch (e) { result = 'Error: ' + e.message; }
        await fetch('/result/' + key, { method: 'POST', body: JSON.stringify({ id: c.id, result }) });
      }
    } catch (e) {}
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
  const timer = setTimeout(() => { waiting.delete(id); queue = queue.filter(c => c.id !== id); resolve('La app no respondió. Ábrela desde /app/ y déjala en pantalla.'); }, 20000);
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
        const script = `<base href="${APP}"><script>addEventListener('load',()=>{const fetch0=window.fetch;const fetch=(u,o)=>fetch0(location.origin+u,o);(${client.toString()})(${JSON.stringify(KEY)})})</script>`;
        return send(200, html.replace('</body>', () => script.replace(`<base href="${APP}">`, '') + '</body>'), 'text/html');
      }
      if (route === 'poll') { const q = queue; queue = []; return send(200, JSON.stringify(q)); }
      if (route === 'result') { const m = JSON.parse(body); waiting.get(m.id)?.(m.result); return send(200, '{}'); }
      if (route !== 'mcp' || req.method !== 'POST') return send(405, '{}');
      const m = JSON.parse(body);
      if (m.id === undefined) return send(202, '');
      const reply = x => send(200, JSON.stringify({ jsonrpc: '2.0', id: m.id, ...x }));
      if (m.method === 'initialize') return reply({ result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'astra-studio', version: '1.0.0' } } });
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
