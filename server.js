const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'db.json');

/* ================== БАЗА ================== */
let db;
function loadDB() {
  try {
    if (fs.existsSync(DB_FILE)) db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    else { db = { treasury: 1000000, commission: 5, adminPassword: 'admin123', users: [] }; saveDB(); }
  } catch {
    db = { treasury: 1000000, commission: 5, adminPassword: 'admin123', users: [] };
  }
}
function saveDB() { try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch(e){} }
loadDB();

/* ================== РЕДКОСТИ ================== */
const RARITIES = [
  { name: 'Обычный',     color: '#95a5a6', weight: 50   },
  { name: 'Необычный',   color: '#2ecc71', weight: 25   },
  { name: 'Редкий',      color: '#3498db', weight: 15   },
  { name: 'Эпический',   color: '#9b59b6', weight: 7    },
  { name: 'Легендарный', color: '#f1c40f', weight: 2.5  },
  { name: 'Мифический',  color: '#e74c3c', weight: 0.5  },
];
const rand = n => Math.floor(Math.random() * n);
const digits = n => Array.from({ length: n }, () => rand(10)).join('');
function pickRarity() {
  const total = RARITIES.reduce((s, r) => s + r.weight, 0);
  let r = Math.random() * total;
  for (const x of RARITIES) { r -= x.weight; if (r <= 0) return x; }
  return RARITIES[0];
}
function genCard() {
  return {
    number: '4' + digits(15),
    cvv: String(100 + rand(900)),
    expiry: String(1 + rand(12)).padStart(2, '0') + '/' + String(new Date().getFullYear() + 3).slice(-2)
  };
}
function genSim() {
  const r = pickRarity();
  const p = [String(100+rand(900)), String(100+rand(900)), String(100+rand(900)), String(10+rand(90)), String(10+rand(90))];
  return { number: '+7 ' + p.join(' '), rarity: r.name, color: r.color };
}

/* ================== РОУТЕР ================== */
const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const regex = new RegExp('^' + pattern.replace(/:[^/]+/g, m => { keys.push(m.slice(1)); return '([^/]+)'; }) + '$');
  routes.push({ method, regex, keys, handler });
}

/* ---------- ХЕЛПЕРЫ ---------- */
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise(resolve => {
    let data = '';
    req.on('data', c => data += c);
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}
function adminAuth(req) { return req.headers['x-admin-password'] === db.adminPassword; }
function userAuth(req) {
  const u = db.users.find(x => x.username === req.headers['x-username']);
  if (u && u.password === req.headers['x-user-password']) return u;
  return null;
}

/* ================== AUTH ================== */
route('POST', '/api/admin/login', async (req, res) => {
  const b = await readBody(req);
  if (b.password === db.adminPassword) json(res, 200, { ok: true });
  else json(res, 401, { error: 'Неверный пароль' });
});
route('POST', '/api/user/login', async (req, res) => {
  const b = await readBody(req);
  const u = db.users.find(x => x.username === b.username);
  if (!u || u.password !== b.password) return json(res, 401, { error: 'Неверные данные' });
  json(res, 200, { ok: true });
});

/* ================== АДМИН ================== */
route('GET', '/api/admin/state', async (req, res) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Неверный пароль админа' });
  json(res, 200, { treasury: db.treasury, commission: db.commission, users: db.users, rarities: RARITIES });
});
route('POST', '/api/admin/treasury', async (req, res) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const b = await readBody(req); const v = Number(b.value);
  if (isNaN(v) || v < 0) return json(res, 400, { error: 'Некорректно' });
  db.treasury = v; saveDB(); json(res, 200, { ok: true });
});
route('POST', '/api/admin/commission', async (req, res) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const b = await readBody(req); const v = Number(b.value);
  if (isNaN(v) || v < 0 || v > 100) return json(res, 400, { error: '0–100%' });
  db.commission = v; saveDB(); json(res, 200, { ok: true });
});
route('POST', '/api/admin/user', async (req, res) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const b = await readBody(req);
  if (!b.username || !b.password) return json(res, 400, { error: 'Заполните поля' });
  if (db.users.find(u => u.username === b.username)) return json(res, 400, { error: 'Логин занят' });
  db.users.push({
    id: Date.now() + Math.random().toString(36).slice(2),
    username: b.username, password: b.password,
    balance: Number(b.balance) || 0,
    card: genCard(), sim: null, createdAt: Date.now()
  });
  saveDB(); json(res, 200, { ok: true });
});
route('DELETE', '/api/admin/user/:id', async (req, res, params) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const i = db.users.findIndex(u => u.id === params.id);
  if (i < 0) return json(res, 404, { error: 'Не найден' });
  db.users.splice(i, 1); saveDB(); json(res, 200, { ok: true });
});
route('POST', '/api/admin/user/:id/password', async (req, res, params) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const u = db.users.find(x => x.id === params.id);
  if (!u) return json(res, 404, { error: 'Не найден' });
  const b = await readBody(req);
  if (!b.password) return json(res, 400, { error: 'Пусто' });
  u.password = b.password; saveDB(); json(res, 200, { ok: true });
});
route('POST', '/api/admin/user/:id/balance', async (req, res, params) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const u = db.users.find(x => x.id === params.id);
  if (!u) return json(res, 404, { error: 'Не найден' });
  const b = await readBody(req); const v = Number(b.value);
  if (isNaN(v)) return json(res, 400, { error: 'Некорректно' });
  u.balance = v; saveDB(); json(res, 200, { ok: true });
});
route('POST', '/api/admin/user/:id/card', async (req, res, params) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const u = db.users.find(x => x.id === params.id);
  if (!u) return json(res, 404, { error: 'Не найден' });
  u.card = genCard(); saveDB(); json(res, 200, { ok: true, card: u.card });
});
route('POST', '/api/admin/user/:id/sim', async (req, res, params) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const u = db.users.find(x => x.id === params.id);
  if (!u) return json(res, 404, { error: 'Не найден' });
  u.sim = genSim(); saveDB(); json(res, 200, { ok: true, sim: u.sim });
});
route('POST', '/api/admin/password', async (req, res) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const b = await readBody(req);
  if (!b.password) return json(res, 400, { error: 'Пусто' });
  db.adminPassword = b.password; saveDB(); json(res, 200, { ok: true });
});

/* ================== ПОЛЬЗОВАТЕЛЬ ================== */
route('GET', '/api/user/me', async (req, res) => {
  const u = userAuth(req);
  if (!u) return json(res, 401, { error: 'Неверные данные' });
  json(res, 200, {
    username: u.username, balance: u.balance, card: u.card, sim: u.sim,
    treasury: db.treasury, commission: db.commission
  });
});
route('POST', '/api/user/register-sim', async (req, res) => {
  const u = userAuth(req);
  if (!u) return json(res, 401, { error: 'Неверные данные' });
  if (u.sim) return json(res, 400, { error: 'SIM уже есть' });
  u.sim = genSim(); saveDB(); json(res, 200, { ok: true, sim: u.sim });
});
route('POST', '/api/user/transfer', async (req, res) => {
  const u = userAuth(req);
  if (!u) return json(res, 401, { error: 'Неверные данные' });
  const b = await readBody(req);
  const amt = Number(b.amount);
  if (!b.toUsername || isNaN(amt) || amt <= 0) return json(res, 400, { error: 'Некорректные данные' });
  const t = db.users.find(x => x.username === b.toUsername);
  if (!t) return json(res, 404, { error: 'Получатель не найден' });
  if (t.id === u.id) return json(res, 400, { error: 'Нельзя себе' });
  const fee = +(amt * db.commission / 100).toFixed(2);
  const total = +(amt + fee).toFixed(2);
  if (u.balance < total) return json(res, 400, { error: `Нужно ${total} (комиссия ${db.commission}%)` });
  u.balance = +(u.balance - total).toFixed(2);
  t.balance = +(t.balance + amt).toFixed(2);
  db.treasury = +(db.treasury + fee).toFixed(2);
  saveDB();
  json(res, 200, { ok: true, fee, total, newBalance: u.balance });
});

/* ================== HTML ================== */
const HTML = `<!DOCTYPE html>
<html lang="ru"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Банк</title><style>
:root{--bg:#0a0e14;--panel:#141a24;--panel2:#1a2230;--border:#243044;--text:#e6e6e6;--muted:#8892a0;--accent:#f5b400;--accent-h:#ffc933;--success:#22c55e;--danger:#ef4444;--radius:14px}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:var(--bg);color:var(--text);min-height:100vh;padding:16px;background-image:radial-gradient(circle at 20% 0%,#1a2230 0%,transparent 50%),radial-gradient(circle at 80% 100%,#1a2230 0%,transparent 50%)}
#app{max-width:1100px;margin:0 auto}
h1,h2,h3{font-weight:700}
.header{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;background:var(--panel);border-radius:var(--radius);border:1px solid var(--border);margin-bottom:16px;flex-wrap:wrap;gap:10px}
.logo{font-size:20px;font-weight:800;color:var(--accent)}
.logo span{color:var(--text)}
.card{background:var(--panel);border:1px solid var(--border);border-radius:var(--radius);padding:20px;margin-bottom:16px}
.card h2{font-size:16px;margin-bottom:14px;color:var(--muted);text-transform:uppercase;letter-spacing:1px}
.btn{background:var(--accent);color:#1a1a1a;border:none;padding:10px 18px;border-radius:10px;cursor:pointer;font-weight:700;font-size:14px;transition:.15s}
.btn:hover{background:var(--accent-h)}
.btn-sm{padding:6px 12px;font-size:12px;border-radius:8px}
.btn-secondary{background:var(--panel2);color:var(--text);border:1px solid var(--border)}
.btn-secondary:hover{background:var(--border)}
.btn-danger{background:var(--danger);color:#fff}
.btn-success{background:var(--success);color:#fff}
input,select{background:var(--panel2);border:1px solid var(--border);color:var(--text);padding:10px 12px;border-radius:10px;font-size:14px;width:100%;font-family:inherit}
input:focus{outline:2px solid var(--accent);border-color:transparent}
label{display:block;font-size:13px;color:var(--muted);margin-bottom:6px}
.field{margin-bottom:14px}
.grid{display:grid;gap:16px}
.grid-2{grid-template-columns:repeat(auto-fit,minmax(280px,1fr))}
.grid-3{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.tabs{display:flex;gap:6px;background:var(--panel2);padding:5px;border-radius:12px;margin-bottom:20px}
.tab{flex:1;padding:10px;text-align:center;border-radius:8px;cursor:pointer;font-weight:600;color:var(--muted);transition:.15s}
.tab.active{background:var(--accent);color:#1a1a1a}
.login-box{max-width:420px;margin:80px auto}
.login-box h1{text-align:center;margin-bottom:24px;font-size:32px;color:var(--accent)}
.hint{font-size:12px;color:var(--muted);margin-top:8px;text-align:center}
.balance{font-size:42px;font-weight:800;color:var(--accent);letter-spacing:-1px}
.balance small{font-size:18px;color:var(--muted);font-weight:500}
.bankcard{background:linear-gradient(135deg,#1e3a5f 0%,#0d1a2b 100%);border-radius:16px;padding:24px;min-height:180px;display:flex;flex-direction:column;justify-content:space-between;border:1px solid #2a4360;box-shadow:0 8px 24px rgba(0,0,0,.4);position:relative;overflow:hidden}
.bankcard::after{content:'';position:absolute;top:-50%;right:-20%;width:200px;height:200px;background:radial-gradient(circle,rgba(245,180,0,.15),transparent 70%);border-radius:50%}
.bc-top{display:flex;justify-content:space-between;align-items:center}
.bc-chip{width:40px;height:30px;background:linear-gradient(135deg,#f5b400,#c99600);border-radius:6px}
.bc-num{font-family:'Courier New',monospace;font-size:20px;letter-spacing:3px;margin:20px 0;color:#fff}
.bc-bot{display:flex;justify-content:space-between;font-size:12px;color:#8892a0}
.sim{background:var(--panel2);border:2px solid var(--border);border-radius:14px;padding:20px}
.sim-badge{display:inline-block;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:700;margin-bottom:10px}
.sim-num{font-family:'Courier New',monospace;font-size:20px;font-weight:700;letter-spacing:1px}
.user-row{background:var(--panel2);border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:12px}
.user-row .username{font-weight:700;font-size:16px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
.user-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;font-size:13px;margin-bottom:12px}
.user-info div{color:var(--muted)}
.user-info b{color:var(--text);display:block;margin-top:2px}
.modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:1000;padding:16px}
.modal{background:var(--panel);border:1px solid var(--border);border-radius:16px;padding:24px;max-width:420px;width:100%}
.modal h3{margin-bottom:18px}
.modal-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:20px}
.toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:14px 22px;font-weight:600;z-index:2000;animation:slideUp .3s;box-shadow:0 8px 24px rgba(0,0,0,.4)}
.toast.success{border-color:var(--success);color:var(--success)}
.toast.error{border-color:var(--danger);color:var(--danger)}
@keyframes slideUp{from{opacity:0;transform:translate(-50%,20px)}to{opacity:1;transform:translate(-50%,0)}}
.empty{text-align:center;padding:30px;color:var(--muted)}
</style></head><body><div id="app"></div><script>
let session=null,pollTimer=null,lastUsersJson='';
async function api(method,path,body){
  const headers={};
  if(session){if(session.type==='admin')headers['x-admin-password']=session.password;else{headers['x-username']=session.username;headers['x-user-password']=session.password}}
  if(body)headers['Content-Type']='application/json';
  const res=await fetch('/api'+path,{method,headers,body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.error||'Ошибка');
  return data;
}
function toast(msg,type='success'){const el=document.createElement('div');el.className='toast '+type;el.textContent=msg;document.body.appendChild(el);setTimeout(()=>el.remove(),2800)}
function money(n){return Number(n).toLocaleString('ru-RU')}
function openModal(title,fields,onSubmit){
  const o=document.createElement('div');o.className='modal-overlay';
  o.innerHTML='<div class="modal"><h3>'+title+'</h3><form>'+fields.map(f=>'<div class="field"><label>'+f.label+'</label><input name="'+f.name+'" type="'+(f.type||'text')+'" value="'+(f.value??'')+'" placeholder="'+(f.placeholder||'')+'"></div>').join('')+'<div class="modal-actions"><button type="button" class="btn btn-secondary" data-cancel>Отмена</button><button type="submit" class="btn">OK</button></div></form></div>';
  document.body.appendChild(o);
  o.querySelector('[data-cancel]').onclick=()=>o.remove();
  o.querySelector('form').onsubmit=async e=>{e.preventDefault();const data={};fields.forEach(f=>data[f.name]=o.querySelector('[name="'+f.name+'"]').value);try{await onSubmit(data);o.remove()}catch(err){toast(err.message,'error')}};
  o.querySelector('input')?.focus();
}
function renderLogin(){
  stopPolling();session=null;localStorage.removeItem('session');
  document.getElementById('app').innerHTML='<div class="login-box"><h1>🏦 БАНК</h1><div class="card"><div class="tabs"><div class="tab active" data-tab="user">Пользователь</div><div class="tab" data-tab="admin">Администратор</div></div><div id="loginForm"></div></div></div>';
  document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));t.classList.add('active');renderLoginForm(t.dataset.tab)});
  renderLoginForm('user');
}
function renderLoginForm(type){
  const el=document.getElementById('loginForm');
  if(type==='user'){
    el.innerHTML='<div class="field"><label>Логин</label><input id="uName" placeholder="Логин"></div><div class="field"><label>Пароль</label><input id="uPass" type="password" placeholder="Пароль"></div><button class="btn" style="width:100%" id="loginBtn">Войти</button><div class="hint">Логин и пароль выдаёт администратор</div>';
    el.querySelector('#loginBtn').onclick=async()=>{try{const username=el.querySelector('#uName').value.trim(),password=el.querySelector('#uPass').value;await api('POST','/user/login',{username,password});session={type:'user',username,password};localStorage.setItem('session',JSON.stringify(session));await loadUser()}catch(e){toast(e.message,'error')}};
  }else{
    el.innerHTML='<div class="field"><label>Пароль админа</label><input id="aPass" type="password" placeholder="admin123"></div><button class="btn" style="width:100%" id="loginBtn">Войти как админ</button><div class="hint">Пароль по умолчанию: <b>admin123</b></div>';
    el.querySelector('#loginBtn').onclick=async()=>{try{const password=el.querySelector('#aPass').value;await api('POST','/admin/login',{password});session={type:'admin',password};localStorage.setItem('session',JSON.stringify(session));await loadAdmin()}catch(e){toast(e.message,'error')}};
  }
}
async function loadUser(){try{const me=await api('GET','/user/me');renderUser(me);startPolling(loadUser)}catch(e){renderLogin();toast(e.message,'error')}}
function renderUser(me){
  const cardNum=me.card?me.card.number.replace(/(.{4})/g,'$1 ').trim():'—';
  const sim=me.sim;
  document.getElementById('app').innerHTML=
    '<div class="header"><div class="logo">🏦 БАНК <span>— '+me.username+'</span></div><button class="btn btn-secondary btn-sm" id="logoutBtn">Выйти</button></div>'+
    '<div class="grid grid-2"><div class="card"><h2>Баланс</h2><div class="balance">'+money(me.balance)+' <small>₽</small></div></div><div class="card"><h2>Комиссия</h2><div class="balance">'+me.commission+'%</div></div></div>'+
    '<div class="grid grid-2"><div class="card"><h2>Карта</h2><div class="bankcard"><div class="bc-top"><div class="bc-chip"></div><div style="color:#8892a0;font-weight:700">БАНК</div></div><div class="bc-num">'+(cardNum||'•••• •••• •••• ••••')+'</div><div class="bc-bot"><div>'+me.username.toUpperCase()+'</div><div>'+(me.card?me.card.expiry:'—')+'</div></div></div>'+(me.card?'<div class="user-info" style="margin-top:14px"><div>CVV<b>'+me.card.cvv+'</b></div><div>Срок<b>'+me.card.expiry+'</b></div></div>':'')+'</div>'+
    '<div class="card"><h2>SIM-карта</h2>'+(sim?'<div class="sim"><div class="sim-badge" style="background:'+sim.color+'22;color:'+sim.color+';border:1px solid '+sim.color+'">'+sim.rarity+'</div><div class="sim-num">'+sim.number+'</div></div>':'<div class="empty">SIM не зарегистрирована</div><button class="btn" style="width:100%" id="regSimBtn">Зарегистрировать SIM</button>')+'</div></div>'+
    '<div class="card"><h2>Перевод</h2><div class="grid grid-2"><div class="field"><label>Получатель</label><input id="tUser" placeholder="Логин"></div><div class="field"><label>Сумма, ₽</label><input id="tAmt" type="number" placeholder="0"></div></div><button class="btn" id="transferBtn">Перевести</button><div class="hint" style="text-align:left">Комиссия: '+me.commission+'%</div></div>';
  document.getElementById('logoutBtn').onclick=renderLogin;
  const regBtn=document.getElementById('regSimBtn');
  if(regBtn)regBtn.onclick=async()=>{try{const r=await api('POST','/user/register-sim');toast('Выпала SIM: '+r.sim.rarity+'!','success');await loadUser()}catch(e){toast(e.message,'error')}};
  document.getElementById('transferBtn').onclick=async()=>{const toUsername=document.getElementById('tUser').value.trim(),amount=document.getElementById('tAmt').value;try{const r=await api('POST','/user/transfer',{toUsername,amount});toast('Переведено '+amount+' ₽ (комиссия '+r.fee+')','success');await loadUser()}catch(e){toast(e.message,'error')}};
}
async function loadAdmin(){try{const data=await api('GET','/admin/state');renderAdmin(data);startPolling(loadAdmin)}catch(e){renderLogin();toast(e.message,'error')}}
function renderAdmin(data){
  const app=document.getElementById('app');
  if(!app.querySelector('.header')){
    lastUsersJson='';
    app.innerHTML=
      '<div class="header"><div class="logo">🏦 АДМИН-ПАНЕЛЬ</div><button class="btn btn-secondary btn-sm" id="logoutBtn">Выйти</button></div>'+
      '<div class="grid grid-2"><div class="card"><h2>Казна</h2><div class="balance" id="treasuryVal">'+money(data.treasury)+' <small>₽</small></div><div class="row" style="margin-top:14px"><input id="treasuryInput" type="number" style="flex:1" placeholder="Новое значение"><button class="btn" id="setTreasury">Установить</button></div></div>'+
      '<div class="card"><h2>Комиссия</h2><div class="balance" id="commissionVal">'+data.commission+'%</div><div class="row" style="margin-top:14px"><input id="commissionInput" type="number" min="0" max="100" style="flex:1" placeholder="0–100"><button class="btn" id="setCommission">Установить</button></div></div></div>'+
      '<div class="card"><h2>Добавить пользователя</h2><div class="grid grid-3"><div class="field"><label>Логин</label><input id="newUser" placeholder="username"></div><div class="field"><label>Пароль</label><input id="newPass" placeholder="password"></div><div class="field"><label>Баланс</label><input id="newBal" type="number" value="0"></div></div><button class="btn" id="addUserBtn">Добавить</button></div>'+
      '<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:14px"><h2 style="margin:0">Пользователи</h2><button class="btn btn-secondary btn-sm" id="changeAdminPwd">Сменить пароль админа</button></div><div id="usersList"></div></div>';
    app.querySelector('#logoutBtn').onclick=renderLogin;
    app.querySelector('#setTreasury').onclick=async()=>{const v=app.querySelector('#treasuryInput').value;try{await api('POST','/admin/treasury',{value:v});toast('Казна обновлена');app.querySelector('#treasuryInput').value='';await loadAdmin()}catch(e){toast(e.message,'error')}};
    app.querySelector('#setCommission').onclick=async()=>{const v=app.querySelector('#commissionInput').value;try{await api('POST','/admin/commission',{value:v});toast('Комиссия обновлена');app.querySelector('#commissionInput').value='';await loadAdmin()}catch(e){toast(e.message,'error')}};
    app.querySelector('#addUserBtn').onclick=async()=>{const username=app.querySelector('#newUser').value.trim(),password=app.querySelector('#newPass').value,balance=app.querySelector('#newBal').value;try{await api('POST','/admin/user',{username,password,balance});toast('Пользователь добавлен');await loadAdmin()}catch(e){toast(e.message,'error')}};
    app.querySelector('#changeAdminPwd').onclick=()=>{openModal('Смена пароля админа',[{name:'password',label:'Новый пароль',type:'password'}],async({password})=>{await api('POST','/admin/password',{password});session.password=password;localStorage.setItem('session',JSON.stringify(session));toast('Пароль изменён')})};
  } else {
    app.querySelector('#treasuryVal').innerHTML=money(data.treasury)+' <small>₽</small>';
    app.querySelector('#commissionVal').textContent=data.commission+'%';
  }
  renderUsersList(data.users);
}
function renderUsersList(users){
  const j=JSON.stringify(users);if(j===lastUsersJson)return;lastUsersJson=j;
  const el=document.getElementById('usersList');if(!el)return;
  if(!users.length){el.innerHTML='<div class="empty">Нет пользователей</div>';return}
  el.innerHTML=users.map(u=>'<div class="user-row"><div class="username"><span>👤 '+u.username+'</span><span style="color:var(--muted);font-size:12px;font-weight:500">пароль: <b style="color:var(--accent)">'+u.password+'</b></span></div><div class="user-info"><div>Баланс<b>'+money(u.balance)+' ₽</b></div><div>Карта<b>'+(u.card?u.card.number.replace(/(.{4})/g,'$1 ').trim():'—')+'</b></div><div>CVV / Срок<b>'+(u.card?u.card.cvv+' / '+u.card.expiry:'—')+'</b></div><div>SIM<b style="color:'+(u.sim?u.sim.color:'var(--muted)')+'">'+(u.sim?u.sim.number+' ('+u.sim.rarity+')':'—')+'</b></div></div><div class="row"><button class="btn btn-secondary btn-sm" data-act="pwd" data-id="'+u.id+'">Пароль</button><button class="btn btn-secondary btn-sm" data-act="bal" data-id="'+u.id+'">Баланс</button><button class="btn btn-secondary btn-sm" data-act="card" data-id="'+u.id+'">Новая карта</button><button class="btn btn-success btn-sm" data-act="sim" data-id="'+u.id+'">Новая SIM</button><button class="btn btn-danger btn-sm" data-act="del" data-id="'+u.id+'">Удалить</button></div></div>').join('');
  el.querySelectorAll('[data-act]').forEach(btn=>btn.onclick=()=>handleUserAction(btn.dataset.act,btn.dataset.id,users.find(u=>u.id===btn.dataset.id)));
}
async function handleUserAction(act,id,user){
  try{
    if(act==='pwd')openModal('Смена пароля '+user.username,[{name:'password',label:'Новый пароль',value:user.password}],async({password})=>{await api('POST','/admin/user/'+id+'/password',{password});toast('Пароль изменён');await loadAdmin()});
    else if(act==='bal')openModal('Баланс '+user.username,[{name:'value',label:'Баланс, ₽',type:'number',value:user.balance}],async({value})=>{await api('POST','/admin/user/'+id+'/balance',{value});toast('Обновлено');await loadAdmin()});
    else if(act==='card'){if(!confirm('Новая карта для '+user.username+'?'))return;const r=await api('POST','/admin/user/'+id+'/card');toast('Карта: '+r.card.number);await loadAdmin()}
    else if(act==='sim'){if(!confirm('Новая SIM для '+user.username+'?'))return;const r=await api('POST','/admin/user/'+id+'/sim');toast('Выпало: '+r.sim.rarity+' ('+r.sim.number+')');await loadAdmin()}
    else if(act==='del'){if(!confirm('Удалить '+user.username+'?'))return;await api('DELETE','/admin/user/'+id);toast('Удалён');await loadAdmin()}
  }catch(e){toast(e.message,'error')}
}
function startPolling(fn){stopPolling();pollTimer=setInterval(()=>{fn().catch(()=>{})},3000)}
function stopPolling(){if(pollTimer){clearInterval(pollTimer);pollTimer=null}}
(async function init(){
  const saved=localStorage.getItem('session');
  if(saved){try{session=JSON.parse(saved);if(session.type==='admin')await loadAdmin();else await loadUser();return}catch{session=null;localStorage.removeItem('session')}}
  renderLogin();
})();
</script></body></html>`;

/* ================== СЕРВЕР ================== */
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password, x-username, x-user-password');

  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const url = req.url.split('?')[0];

  if (url === '/' || url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(HTML);
  }
  if (url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('OK');
  }

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.match(r.regex);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => params[k] = m[i + 1]);
      try { await r.handler(req, res, params); }
      catch (e) { json(res, 500, { error: e.message }); }
      return;
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('✅ Банк запущен на порту ' + PORT);
});
