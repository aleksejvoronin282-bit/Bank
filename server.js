const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'db.json');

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

const RARITIES = [
  { name: 'Обычный',     color: '#95a5a6', weight: 50   },
  { name: 'Необычный',   color: '#2ecc71', weight: 25   },
  { name: 'Редкий',      color: '#3498db', weight: 15   },
  { name: 'Эпический',   color: '#9b59b6', weight: 7    },
  { name: 'Легендарный', color: '#f1c40f', weight: 2.5  },
  { name: 'Мифический',  color: '#e74c3c', weight: 0.5  }
];

const TARIFFS = [
  { id:'maly',   name:'Малый',   price:150,  minutes:30,   sms:100,  internet:'20 ГБ',   color:'#8E9BAA', icon:'🌱', desc:'Для тех, кому нужно немного' },
  { id:'normal', name:'Обычный', price:400,  minutes:100,  sms:200,  internet:'100 ГБ',  color:'#4A90E2', icon:'⚡', desc:'Оптимальный выбор на каждый день' },
  { id:'turbo',  name:'Турбо',   price:700,  minutes:500,  sms:1000, internet:'Безлимит', color:'#E74C3C', icon:'🚀', desc:'Максимум интернета и SMS', popular:true },
  { id:'family', name:'Семейный',price:1000, minutes:1000, sms:100,  internet:'Безлимит', color:'#9B59B6', icon:'👨‍👩‍👧', desc:'Для всей семьи до 5 человек' }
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
function genSimNumber() {
  const p = [String(100+rand(900)), String(100+rand(900)), String(100+rand(900)), String(10+rand(90)), String(10+rand(90))];
  return '+7 ' + p.join(' ');
}

/* ================== РОУТЕР ================== */
const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const regex = new RegExp('^' + pattern.replace(/:[^/]+/g, m => { keys.push(m.slice(1)); return '([^/]+)'; }) + '$');
  routes.push({ method, regex, keys, handler });
}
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
  json(res, 200, { treasury: db.treasury, commission: db.commission, users: db.users, rarities: RARITIES, tariffs: TARIFFS });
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
  const b = await readBody(req);
  const tariffId = (b.tariffId && TARIFFS.find(t => t.id === b.tariffId)) ? b.tariffId : 'normal';
  const rarity = pickRarity();
  u.sim = { number: genSimNumber(), rarity: rarity.name, color: rarity.color, tariffId: tariffId, activatedAt: Date.now() };
  saveDB(); json(res, 200, { ok: true, sim: u.sim });
});
route('POST', '/api/admin/user/:id/tariff', async (req, res, params) => {
  if (!adminAuth(req)) return json(res, 401, { error: 'Нет доступа' });
  const u = db.users.find(x => x.id === params.id);
  if (!u) return json(res, 404, { error: 'Не найден' });
  if (!u.sim) return json(res, 400, { error: 'У пользователя нет SIM' });
  const b = await readBody(req);
  const t = TARIFFS.find(x => x.id === b.tariffId);
  if (!t) return json(res, 400, { error: 'Неверный тариф' });
  u.sim.tariffId = t.id; saveDB(); json(res, 200, { ok: true });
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
    treasury: db.treasury, commission: db.commission, tariffs: TARIFFS
  });
});
route('POST', '/api/user/sim-buy', async (req, res) => {
  const u = userAuth(req);
  if (!u) return json(res, 401, { error: 'Неверные данные' });
  if (u.sim) return json(res, 400, { error: 'SIM уже есть' });
  const b = await readBody(req);
  const tariff = TARIFFS.find(t => t.id === b.tariffId);
  if (!tariff) return json(res, 400, { error: 'Выберите тариф' });
  if (u.balance < tariff.price) return json(res, 400, { error: 'Недостаточно средств для подключения тарифа ' + tariff.price + ' ₽' });
  u.balance = +(u.balance - tariff.price).toFixed(2);
  db.treasury = +(db.treasury + tariff.price).toFixed(2);
  const rarity = pickRarity();
  u.sim = { number: genSimNumber(), rarity: rarity.name, color: rarity.color, tariffId: tariff.id, activatedAt: Date.now() };
  saveDB(); json(res, 200, { ok: true, sim: u.sim });
});
route('POST', '/api/user/sim-change-tariff', async (req, res) => {
  const u = userAuth(req);
  if (!u) return json(res, 401, { error: 'Неверные данные' });
  if (!u.sim) return json(res, 400, { error: 'Сначала купите SIM' });
  const b = await readBody(req);
  const tariff = TARIFFS.find(t => t.id === b.tariffId);
  if (!tariff) return json(res, 400, { error: 'Неверный тариф' });
  if (u.sim.tariffId === tariff.id) return json(res, 400, { error: 'Тариф уже активен' });
  if (u.balance < tariff.price) return json(res, 400, { error: 'Недостаточно средств (' + tariff.price + ' ₽)' });
  u.balance = +(u.balance - tariff.price).toFixed(2);
  db.treasury = +(db.treasury + tariff.price).toFixed(2);
  u.sim.tariffId = tariff.id;
  saveDB(); json(res, 200, { ok: true, sim: u.sim });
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
  if (u.balance < total) return json(res, 400, { error: 'Нужно ' + total + ' ₽ (комиссия ' + db.commission + '%)' });
  u.balance = +(u.balance - total).toFixed(2);
  t.balance = +(t.balance + amt).toFixed(2);
  db.treasury = +(db.treasury + fee).toFixed(2);
  saveDB(); json(res, 200, { ok: true, fee: fee, total: total, newBalance: u.balance });
});

/* ================== HTML ================== */
const HTML = `<!DOCTYPE html>
<html lang="ru"><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>Билайн Банк</title>
<style>
:root{--bee:#FFCC00;--bee-h:#E6B800;--black:#1A1A1A;--white:#FFF;--gray:#F5F5F5;--border:#E8E8E8;--text:#1A1A1A;--muted:#6B6B6B;--success:#22C55E;--danger:#EF4444;--radius:20px}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:var(--gray);color:var(--text);min-height:100vh;padding:16px;font-size:15px}
#app{max-width:560px;margin:0 auto}
.header{background:var(--bee);padding:16px 20px;border-radius:var(--radius);display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;box-shadow:0 2px 12px rgba(255,204,0,0.35)}
.beeline-logo{font-size:22px;font-weight:900;color:#000;letter-spacing:-0.5px;display:flex;align-items:center;gap:8px}
.bee-icon{width:26px;height:26px;background:repeating-linear-gradient(180deg,#000 0,#000 4px,#FFCC00 4px,#FFCC00 8px);border-radius:5px;flex-shrink:0}
.header-info{font-size:13px;color:rgba(0,0,0,0.7);font-weight:700;margin-right:4px}
.logout{background:rgba(0,0,0,0.12);border:none;color:#000;padding:8px 14px;border-radius:100px;font-weight:800;font-size:12px;cursor:pointer}
.logout:hover{background:rgba(0,0,0,0.2)}
.card{background:var(--white);border-radius:var(--radius);padding:20px;margin-bottom:14px;box-shadow:0 1px 3px rgba(0,0,0,0.05);border:1px solid var(--border)}
.card-title{font-size:12px;font-weight:800;color:var(--muted);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:14px}
.btn{background:var(--bee);color:#000;border:none;padding:14px 24px;border-radius:100px;font-weight:800;font-size:15px;cursor:pointer;transition:.15s;font-family:inherit}
.btn:hover{background:var(--bee-h)}
.btn:active{transform:scale(0.98)}
.btn-block{width:100%}
.btn-sm{padding:8px 16px;font-size:12px}
.btn-black{background:#000;color:#fff}
.btn-black:hover{background:#333}
.btn-outline{background:transparent;color:#000;border:2px solid #000}
.btn-outline:hover{background:#f0f0f0}
.btn-danger{background:var(--danger);color:#fff}
input,select{background:var(--gray);border:2px solid transparent;color:var(--text);padding:14px 16px;border-radius:14px;font-size:15px;width:100%;font-family:inherit;transition:.15s}
input:focus,select:focus{outline:none;border-color:var(--bee);background:#FFF}
label{display:block;font-size:12px;color:var(--muted);font-weight:800;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.4px}
.field{margin-bottom:14px}
.grid{display:grid;gap:12px}
.grid-2{grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.balance{font-size:42px;font-weight:900;color:var(--text);letter-spacing:-1.5px;line-height:1}
.balance small{font-size:18px;color:var(--muted);font-weight:700}
.balance-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px}
.balance-item{padding:12px 14px;background:var(--gray);border-radius:14px}
.balance-item .lbl{font-size:10px;color:var(--muted);text-transform:uppercase;font-weight:800;letter-spacing:0.5px;margin-bottom:4px}
.balance-item .val{font-size:18px;font-weight:900}
.tabs{display:flex;gap:6px;background:var(--gray);padding:5px;border-radius:100px;margin-bottom:18px}
.tab{flex:1;padding:12px;text-align:center;border-radius:100px;cursor:pointer;font-weight:800;color:var(--muted);transition:.15s;font-size:14px}
.tab.active{background:#000;color:#fff}
.login-box{max-width:420px;margin:40px auto}
.login-title{text-align:center;margin-bottom:20px;font-size:30px;font-weight:900;display:flex;justify-content:center;align-items:center;gap:10px}
.login-title .bee-icon{width:34px;height:34px;border-radius:8px}
.tariff-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
.tariff{background:#FFF;border:2px solid var(--border);border-radius:var(--radius);padding:20px;transition:.2s;position:relative;overflow:hidden;display:flex;flex-direction:column}
.tariff:hover{border-color:var(--bee);transform:translateY(-2px);box-shadow:0 8px 24px rgba(0,0,0,0.08)}
.tariff.active{border-color:var(--bee);background:linear-gradient(180deg,#FFF9E0 0%,#FFF 100%)}
.tariff-badge{position:absolute;top:12px;right:12px;background:#000;color:#FFCC00;font-size:10px;font-weight:900;padding:4px 10px;border-radius:100px;text-transform:uppercase;letter-spacing:0.5px}
.tariff-icon{font-size:36px;margin-bottom:8px;display:block;line-height:1}
.tariff-name{font-size:20px;font-weight:900;margin-bottom:4px}
.tariff-desc{font-size:12px;color:var(--muted);margin-bottom:12px;min-height:32px;line-height:1.4}
.tariff-price{font-size:24px;font-weight:900;margin-bottom:12px}
.tariff-price small{font-size:12px;color:var(--muted);font-weight:700}
.tariff-features{display:flex;flex-direction:column;gap:6px;margin-bottom:14px;padding:12px 0;border-top:1px solid var(--border);border-bottom:1px solid var(--border);flex:1}
.tariff-feature{display:flex;justify-content:space-between;font-size:13px}
.tariff-feature .k{color:var(--muted);font-weight:700}
.tariff-feature .v{font-weight:900}
.tariff-btn{width:100%;padding:12px;border-radius:100px;border:none;background:var(--bee);color:#000;font-weight:900;cursor:pointer;font-size:14px}
.tariff-btn:hover{background:var(--bee-h)}
.sim-wrap{display:flex;justify-content:center;margin-bottom:14px}
.sim{background:linear-gradient(135deg,#FFCC00 0%,#FFD633 50%,#E6B800 100%);border-radius:20px;padding:22px;color:#000;position:relative;overflow:hidden;width:100%;max-width:340px;aspect-ratio:1.6/1;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 12px 32px rgba(255,204,0,0.4)}
.sim::before{content:'';position:absolute;top:-30px;right:-30px;width:100px;height:100px;background:rgba(255,255,255,0.3);border-radius:50%;z-index:1}
.sim::after{content:'';position:absolute;top:34px;right:34px;width:44px;height:34px;background:linear-gradient(135deg,#d4a000,#f5d000);border-radius:6px;box-shadow:inset 0 0 6px rgba(0,0,0,0.3);border:2px solid rgba(0,0,0,0.15);z-index:2}
.sim-top{display:flex;justify-content:space-between;align-items:flex-start;position:relative;z-index:3}
.sim-brand{font-size:18px;font-weight:900;color:#000}
.sim-rarity{display:inline-block;padding:4px 12px;border-radius:100px;font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:0.5px;color:#fff}
.sim-number{font-family:'Courier New',monospace;font-size:20px;font-weight:900;letter-spacing:1px;color:#000;position:relative;z-index:3;margin-top:auto}
.tariff-info{background:var(--gray);border-radius:16px;padding:16px;margin-bottom:12px}
.tariff-info-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.tariff-info-name{font-size:20px;font-weight:900}
.tariff-stats{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:12px}
.tariff-stat{text-align:center;padding:10px 4px;background:#FFF;border-radius:12px}
.tariff-stat .v{font-size:15px;font-weight:900}
.tariff-stat .k{font-size:9px;color:var(--muted);text-transform:uppercase;font-weight:800;letter-spacing:0.5px;margin-top:2px}
.bankcard{background:linear-gradient(135deg,#000 0%,#2a2a2a 100%);border-radius:20px;padding:22px;color:#fff;min-height:180px;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,0.3)}
.bankcard::after{content:'';position:absolute;top:-40px;right:-40px;width:180px;height:180px;background:radial-gradient(circle,rgba(255,204,0,0.35),transparent 70%);border-radius:50%}
.bc-top{display:flex;justify-content:space-between;align-items:center;position:relative;z-index:2}
.bc-chip{width:44px;height:32px;background:linear-gradient(135deg,#FFCC00,#E6B800);border-radius:6px}
.bc-brand{font-weight:900;color:#FFCC00;font-size:16px}
.bc-num{font-family:'Courier New',monospace;font-size:19px;letter-spacing:2px;margin:18px 0;color:#fff;position:relative;z-index:2}
.bc-bot{display:flex;justify-content:space-between;font-size:12px;color:#888;position:relative;z-index:2}
.modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;z-index:1000;padding:16px;backdrop-filter:blur(4px)}
.modal{background:#FFF;border-radius:22px;padding:22px;max-width:480px;width:100%;max-height:90vh;overflow-y:auto}
.modal h3{margin-bottom:18px;font-size:20px;font-weight:900}
.modal-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:18px}
.toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#000;color:#fff;border-radius:100px;padding:14px 22px;font-weight:800;z-index:2000;animation:slideUp .3s;box-shadow:0 8px 24px rgba(0,0,0,0.3);max-width:90%;font-size:14px}
.toast.success{background:var(--success)}
.toast.error{background:var(--danger)}
@keyframes slideUp{from{opacity:0;transform:translate(-50%,20px)}to{opacity:1;transform:translate(-50%,0)}}
.empty{text-align:center;padding:20px;color:var(--muted);font-size:13px;line-height:1.5}
.user-row{background:#FFF;border:1px solid var(--border);border-radius:16px;padding:16px;margin-bottom:10px}
.user-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px}
.user-name{font-weight:900;font-size:16px}
.user-pwd{font-size:12px;color:var(--muted);font-weight:700}
.user-pwd b{color:#000;background:var(--bee);padding:2px 8px;border-radius:100px}
.user-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;font-size:13px;margin-bottom:12px}
.user-info .lbl{color:var(--muted);font-size:10px;text-transform:uppercase;font-weight:800;margin-bottom:2px;letter-spacing:0.4px}
.user-info .val{font-weight:800;font-size:12px;word-break:break-word}
.actions{display:flex;gap:6px;flex-wrap:wrap}
</style>
</head><body>
<div id="app"></div>
<script>
var session=null,pollTimer=null,lastUsersJson='';
async function api(method,path,body){
  var headers={};
  if(session){if(session.type==='admin')headers['x-admin-password']=session.password;else{headers['x-username']=session.username;headers['x-user-password']=session.password}}
  if(body)headers['Content-Type']='application/json';
  var res=await fetch('/api'+path,{method:method,headers:headers,body:body?JSON.stringify(body):undefined});
  var data=await res.json().catch(function(){return{}});
  if(!res.ok)throw new Error(data.error||'Ошибка');
  return data;
}
function toast(msg,type){type=type||'success';var el=document.createElement('div');el.className='toast '+type;el.textContent=msg;document.body.appendChild(el);setTimeout(function(){el.remove()},3000)}
function money(n){return Number(n).toLocaleString('ru-RU')}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function openModal(title,fields,onSubmit){
  var o=document.createElement('div');o.className='modal-overlay';
  var fieldsHtml='';
  fields.forEach(function(f){
    fieldsHtml+='<div class="field"><label>'+esc(f.label)+'</label>';
    if(f.type==='select'){
      fieldsHtml+='<select name="'+f.name+'">';
      f.options.forEach(function(opt){
        fieldsHtml+='<option value="'+esc(opt.value)+'"'+(opt.value===f.value?' selected':'')+'>'+esc(opt.label)+'</option>';
      });
      fieldsHtml+='</select>';
    }else{
      fieldsHtml+='<input name="'+f.name+'" type="'+(f.type||'text')+'" value="'+(f.value!=null?esc(f.value):'')+'" placeholder="'+(f.placeholder||'')+'">';
    }
    fieldsHtml+='</div>';
  });
  o.innerHTML='<div class="modal"><h3>'+esc(title)+'</h3><form>'+fieldsHtml+'<div class="modal-actions"><button type="button" class="btn btn-outline" data-cancel>Отмена</button><button type="submit" class="btn">OK</button></div></form></div>';
  document.body.appendChild(o);
  o.querySelector('[data-cancel]').onclick=function(){o.remove()};
  o.querySelector('form').onsubmit=async function(e){
    e.preventDefault();
    var data={};
    fields.forEach(function(f){data[f.name]=o.querySelector('[name="'+f.name+'"]').value});
    try{await onSubmit(data);o.remove()}catch(err){toast(err.message,'error')}
  };
  var fi=o.querySelector('input, select');if(fi)fi.focus();
}
function renderLogin(){
  stopPolling();session=null;localStorage.removeItem('session');
  document.getElementById('app').innerHTML='<div class="login-box"><div class="login-title"><span class="bee-icon"></span>Билайн</div><div class="card"><div class="tabs"><div class="tab active" data-tab="user">Клиент</div><div class="tab" data-tab="admin">Админ</div></div><div id="loginForm"></div></div></div>';
  document.querySelectorAll('.tab').forEach(function(t){t.onclick=function(){document.querySelectorAll('.tab').forEach(function(x){x.classList.remove('active')});t.classList.add('active');renderLoginForm(t.dataset.tab)}});
  renderLoginForm('user');
}
function renderLoginForm(type){
  var el=document.getElementById('loginForm');
  if(type==='user'){
    el.innerHTML='<div class="field"><label>Логин</label><input id="uName" placeholder="Введите логин"></div><div class="field"><label>Пароль</label><input id="uPass" type="password" placeholder="Пароль"></div><button class="btn btn-block" id="loginBtn">Войти</button><div class="empty">Логин и пароль выдаёт администратор</div>';
    el.querySelector('#loginBtn').onclick=async function(){
      try{
        var username=el.querySelector('#uName').value.trim(),password=el.querySelector('#uPass').value;
        await api('POST','/user/login',{username:username,password:password});
        session={type:'user',username:username,password:password};
        localStorage.setItem('session',JSON.stringify(session));
        await loadUser();
      }catch(e){toast(e.message,'error')}
    };
  }else{
    el.innerHTML='<div class="field"><label>Пароль админа</label><input id="aPass" type="password" placeholder="admin123"></div><button class="btn btn-block btn-black" id="loginBtn">Войти как админ</button><div class="empty">По умолчанию: <b>admin123</b></div>';
    el.querySelector('#loginBtn').onclick=async function(){
      try{
        var password=el.querySelector('#aPass').value;
        await api('POST','/admin/login',{password:password});
        session={type:'admin',password:password};
        localStorage.setItem('session',JSON.stringify(session));
        await loadAdmin();
      }catch(e){toast(e.message,'error')}
    };
  }
}
async function loadUser(){try{var me=await api('GET','/user/me');renderUser(me);startPolling(loadUser)}catch(e){renderLogin();toast(e.message,'error')}}
function renderUser(me){
  var html='';
  html+='<div class="header"><div class="beeline-logo"><span class="bee-icon"></span>Билайн</div><div style="display:flex;align-items:center;gap:8px"><span class="header-info">'+esc(me.username)+'</span><button class="logout" id="logoutBtn">Выйти</button></div></div>';
  html+='<div class="card"><div class="card-title">💰 Баланс лицевого счёта</div><div class="balance">'+money(me.balance)+' <small>₽</small></div><div class="balance-grid"><div class="balance-item"><div class="lbl">Казна</div><div class="val">'+money(me.treasury)+' ₽</div></div><div class="balance-item"><div class="lbl">Комиссия</div><div class="val">'+me.commission+'%</div></div></div></div>';

  if(!me.sim){
    html+='<div class="card"><div class="card-title">📱 Купить SIM-карту</div><div class="empty" style="text-align:left;padding:0 0 14px">Выбери тариф — номер сгенерируется автоматически с уникальной редкостью</div><div class="tariff-grid">';
    me.tariffs.forEach(function(t){
      html+='<div class="tariff" data-buy="'+t.id+'">';
      if(t.popular)html+='<div class="tariff-badge">Хит</div>';
      html+='<span class="tariff-icon">'+t.icon+'</span>';
      html+='<div class="tariff-name">'+esc(t.name)+'</div>';
      html+='<div class="tariff-desc">'+esc(t.desc)+'</div>';
      html+='<div class="tariff-price">'+t.price+' <small>₽/мес</small></div>';
      html+='<div class="tariff-features"><div class="tariff-feature"><span class="k">Минуты</span><span class="v">'+t.minutes+'</span></div><div class="tariff-feature"><span class="k">SMS</span><span class="v">'+t.sms+'</span></div><div class="tariff-feature"><span class="k">Интернет</span><span class="v">'+esc(t.internet)+'</span></div></div>';
      html+='<button class="tariff-btn">Подключить</button>';
      html+='</div>';
    });
    html+='</div></div>';
  }else{
    var sim=me.sim;
    var cur=me.tariffs.find(function(t){return t.id===sim.tariffId})||me.tariffs[0];
    html+='<div class="card"><div class="card-title">📱 Ваша SIM-карта</div>';
    html+='<div class="sim-wrap"><div class="sim"><div class="sim-top"><div class="sim-brand">билайн</div><div class="sim-rarity" style="background:'+sim.color+'">'+esc(sim.rarity)+'</div></div><div class="sim-number">'+esc(sim.number)+'</div></div></div>';
    html+='<div class="tariff-info"><div class="tariff-info-head"><div><div style="font-size:10px;color:var(--muted);text-transform:uppercase;font-weight:800;letter-spacing:0.5px;margin-bottom:2px">Активный тариф</div><div class="tariff-info-name">'+esc(cur.name)+'</div></div><div style="font-size:18px;font-weight:900">'+cur.price+' <span style="font-size:11px;color:var(--muted);font-weight:700">₽/мес</span></div></div><div class="tariff-stats"><div class="tariff-stat"><div class="v">'+cur.minutes+'</div><div class="k">Минут</div></div><div class="tariff-stat"><div class="v">'+cur.sms+'</div><div class="k">SMS</div></div><div class="tariff-stat"><div class="v">'+esc(cur.internet)+'</div><div class="k">Интернет</div></div></div></div>';
    html+='<button class="btn btn-block btn-black" id="changeTariffBtn">Сменить тариф</button></div>';
  }

  html+='<div class="card"><div class="card-title">💳 Банковская карта</div>';
  if(me.card){
    var cn=me.card.number.replace(/(.{4})/g,'$1 ').trim();
    html+='<div class="bankcard"><div class="bc-top"><div class="bc-chip"></div><div class="bc-brand">БИЛАЙН</div></div><div class="bc-num">'+cn+'</div><div class="bc-bot"><div>'+me.username.toUpperCase()+'</div><div>'+me.card.expiry+'</div></div></div>';
    html+='<div class="user-info" style="margin-top:12px"><div><div class="lbl">CVV</div><div class="val">'+me.card.cvv+'</div></div><div><div class="lbl">Срок</div><div class="val">'+me.card.expiry+'</div></div></div>';
  }else{html+='<div class="empty">Карта не выдана</div>'}
  html+='</div>';

  html+='<div class="card"><div class="card-title">💸 Перевод</div><div class="field"><label>Получатель (логин)</label><input id="tUser" placeholder="Логин"></div><div class="field"><label>Сумма, ₽</label><input id="tAmt" type="number" placeholder="0"></div><button class="btn btn-block" id="transferBtn">Перевести</button><div class="empty" style="padding:12px 0 0">Комиссия банка: '+me.commission+'%</div></div>';

  document.getElementById('app').innerHTML=html;
  document.getElementById('logoutBtn').onclick=renderLogin;

  document.querySelectorAll('[data-buy]').forEach(function(el){
    el.onclick=async function(){
      var tariffId=el.dataset.buy;
      var t=me.tariffs.find(function(x){return x.id===tariffId});
      if(!confirm('Подключить тариф "'+t.name+'" за '+t.price+' ₽?'))return;
      try{
        var r=await api('POST','/user/sim-buy',{tariffId:tariffId});
        toast('SIM куплена! Редкость: '+r.sim.rarity);
        await loadUser();
      }catch(e){toast(e.message,'error')}
    };
  });

  var ctb=document.getElementById('changeTariffBtn');
  if(ctb)ctb.onclick=function(){showTariffModal(me.tariffs,me.sim.tariffId)};

  document.getElementById('transferBtn').onclick=async function(){
    var toUsername=document.getElementById('tUser').value.trim();
    var amount=document.getElementById('tAmt').value;
    try{
      var r=await api('POST','/user/transfer',{toUsername:toUsername,amount:amount});
      toast('Переведено '+amount+' ₽ (комиссия '+r.fee+' ₽)');
      await loadUser();
    }catch(e){toast(e.message,'error')}
  };
}
function showTariffModal(tariffs,currentId){
  var o=document.createElement('div');o.className='modal-overlay';
  var grid='<div class="tariff-grid" style="grid-template-columns:1fr">';
  tariffs.forEach(function(t){
    var active=t.id===currentId;
    grid+='<div class="tariff'+(active?' active':'')+'">';
    if(t.popular)grid+='<div class="tariff-badge">Хит</div>';
    grid+='<span class="tariff-icon">'+t.icon+'</span>';
    grid+='<div class="tariff-name">'+esc(t.name)+(active?' ✓':'')+'</div>';
    grid+='<div class="tariff-desc">'+esc(t.desc)+'</div>';
    grid+='<div class="tariff-price">'+t.price+' <small>₽/мес</small></div>';
    grid+='<div class="tariff-features"><div class="tariff-feature"><span class="k">Минуты</span><span class="v">'+t.minutes+'</span></div><div class="tariff-feature"><span class="k">SMS</span><span class="v">'+t.sms+'</span></div><div class="tariff-feature"><span class="k">Интернет</span><span class="v">'+esc(t.internet)+'</span></div></div>';
    if(!active)grid+='<button class="tariff-btn" data-chg="'+t.id+'">Подключить за '+t.price+' ₽</button>';
    else grid+='<div style="text-align:center;padding:12px;color:var(--success);font-weight:900;font-size:13px">✓ Активен</div>';
    grid+='</div>';
  });
  grid+='</div>';
  o.innerHTML='<div class="modal"><h3>Смена тарифа</h3>'+grid+'<div class="modal-actions"><button class="btn btn-outline" data-cancel>Закрыть</button></div></div>';
  document.body.appendChild(o);
  o.querySelector('[data-cancel]').onclick=function(){o.remove()};
  o.querySelectorAll('[data-chg]').forEach(function(btn){
    btn.onclick=async function(){
      try{
        await api('POST','/user/sim-change-tariff',{tariffId:btn.dataset.chg});
        toast('Тариф изменён');
        o.remove();
        await loadUser();
      }catch(e){toast(e.message,'error')}
    };
  });
}
async function loadAdmin(){try{var data=await api('GET','/admin/state');renderAdmin(data);startPolling(loadAdmin)}catch(e){renderLogin();toast(e.message,'error')}}
function renderAdmin(data){
  var app=document.getElementById('app');
  if(!app.querySelector('.header')){
    lastUsersJson='';
    var h='';
    h+='<div class="header"><div class="beeline-logo"><span class="bee-icon"></span>Билайн • Админ</div><button class="logout" id="logoutBtn">Выйти</button></div>';
    h+='<div class="grid grid-2">';
    h+='<div class="card"><div class="card-title">💰 Казна банка</div><div class="balance" id="treasuryVal">'+money(data.treasury)+' <small>₽</small></div><div class="row" style="margin-top:14px"><input id="treasuryInput" type="number" style="flex:1" placeholder="Новое значение"><button class="btn btn-sm" id="setTreasury">OK</button></div></div>';
    h+='<div class="card"><div class="card-title">📊 Комиссия</div><div class="balance" id="commissionVal">'+data.commission+'<small>%</small></div><div class="row" style="margin-top:14px"><input id="commissionInput" type="number" min="0" max="100" style="flex:1" placeholder="0–100"><button class="btn btn-sm" id="setCommission">OK</button></div></div>';
    h+='</div>';
    h+='<div class="card"><div class="card-title">➕ Добавить клиента</div><div class="grid grid-2"><div class="field"><label>Логин</label><input id="newUser" placeholder="username"></div><div class="field"><label>Пароль</label><input id="newPass" placeholder="password"></div></div><div class="field"><label>Баланс, ₽</label><input id="newBal" type="number" value="0"></div><button class="btn btn-block" id="addUserBtn">Добавить</button></div>';
    h+='<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:14px"><div class="card-title" style="margin:0">👥 Клиенты</div><button class="btn btn-outline btn-sm" id="changeAdminPwd">Пароль админа</button></div><div id="usersList"></div></div>';
    app.innerHTML=h;
    app.querySelector('#logoutBtn').onclick=renderLogin;
    app.querySelector('#setTreasury').onclick=async function(){var v=app.querySelector('#treasuryInput').value;try{await api('POST','/admin/treasury',{value:v});toast('Казна обновлена');app.querySelector('#treasuryInput').value='';await loadAdmin()}catch(e){toast(e.message,'error')}};
    app.querySelector('#setCommission').onclick=async function(){var v=app.querySelector('#commissionInput').value;try{await api('POST','/admin/commission',{value:v});toast('Комиссия обновлена');app.querySelector('#commissionInput').value='';await loadAdmin()}catch(e){toast(e.message,'error')}};
    app.querySelector('#addUserBtn').onclick=async function(){var username=app.querySelector('#newUser').value.trim(),password=app.querySelector('#newPass').value,balance=app.querySelector('#newBal').value;try{await api('POST','/admin/user',{username:username,password:password,balance:balance});toast('Клиент добавлен');await loadAdmin()}catch(e){toast(e.message,'error')}};
    app.querySelector('#changeAdminPwd').onclick=function(){openModal('Смена пароля админа',[{name:'password',label:'Новый пароль',type:'password'}],async function(d){await api('POST','/admin/password',{password:d.password});session.password=d.password;localStorage.setItem('session',JSON.stringify(session));toast('Пароль изменён')})};
  }else{
    app.querySelector('#treasuryVal').innerHTML=money(data.treasury)+' <small>₽</small>';
    app.querySelector('#commissionVal').innerHTML=data.commission+'<small>%</small>';
  }
  renderUsersList(data.users,data.tariffs);
}
function renderUsersList(users,tariffs){
  var j=JSON.stringify(users)+JSON.stringify(tariffs);
  if(j===lastUsersJson)return;lastUsersJson=j;
  var el=document.getElementById('usersList');if(!el)return;
  if(!users.length){el.innerHTML='<div class="empty">Нет клиентов</div>';return}
  var html='';
  users.forEach(function(u){
    var cur=t=>tariffs.find(function(x){return x.id===t});
    var simTariff=u.sim?cur(u.sim.tariffId):null;
    html+='<div class="user-row"><div class="user-head"><div class="user-name">👤 '+esc(u.username)+'</div><div class="user-pwd">пароль: <b>'+esc(u.password)+'</b></div></div>';
    html+='<div class="user-info">';
    html+='<div><div class="lbl">Баланс</div><div class="val">'+money(u.balance)+' ₽</div></div>';
    html+='<div><div class="lbl">Карта</div><div class="val">'+(u.card?u.card.number.replace(/(.{4})/g,'$1 ').trim():'—')+'</div></div>';
    html+='<div><div class="lbl">CVV/Срок</div><div class="val">'+(u.card?u.card.cvv+' / '+u.card.expiry:'—')+'</div></div>';
    html+='<div><div class="lbl">SIM</div><div class="val" style="color:'+(u.sim?u.sim.color:'var(--muted)')+'">'+(u.sim?esc(u.sim.number):'—')+'</div></div>';
    html+='<div><div class="lbl">Редкость</div><div class="val" style="color:'+(u.sim?u.sim.color:'var(--muted)')+'">'+(u.sim?esc(u.sim.rarity):'—')+'</div></div>';
    html+='<div><div class="lbl">Тариф</div><div class="val">'+(simTariff?esc(simTariff.name)+' • '+simTariff.price+' ₽':'—')+'</div></div>';
    html+='</div>';
    html+='<div class="actions">';
    html+='<button class="btn btn-outline btn-sm" data-act="pwd" data-id="'+u.id+'">Пароль</button>';
    html+='<button class="btn btn-outline btn-sm" data-act="bal" data-id="'+u.id+'">Баланс</button>';
    html+='<button class="btn btn-outline btn-sm" data-act="card" data-id="'+u.id+'">Карта</button>';
    html+='<button class="btn btn-sm" data-act="sim" data-id="'+u.id+'">SIM</button>';
    if(u.sim)html+='<button class="btn btn-outline btn-sm" data-act="tariff" data-id="'+u.id+'">Тариф</button>';
    html+='<button class="btn btn-danger btn-sm" data-act="del" data-id="'+u.id+'">Удалить</button>';
    html+='</div></div>';
  });
  el.innerHTML=html;
  el.querySelectorAll('[data-act]').forEach(function(btn){
    btn.onclick=function(){handleUserAction(btn.dataset.act,btn.dataset.id,users.find(function(u){return u.id===btn.dataset.id}),tariffs)};
  });
}
async function handleUserAction(act,id,user,tariffs){
  try{
    if(act==='pwd'){
      openModal('Пароль '+user.username,[{name:'password',label:'Новый пароль',value:user.password}],async function(d){await api('POST','/admin/user/'+id+'/password',{password:d.password});toast('Пароль изменён');await loadAdmin()});
    }else if(act==='bal'){
      openModal('Баланс '+user.username,[{name:'value',label:'Баланс, ₽',type:'number',value:user.balance}],async function(d){await api('POST','/admin/user/'+id+'/balance',{value:d.value});toast('Обновлено');await loadAdmin()});
    }else if(act==='card'){
      if(!confirm('Новая карта для '+user.username+'?'))return;
      var r=await api('POST','/admin/user/'+id+'/card');
      toast('Карта: '+r.card.number);await loadAdmin();
    }else if(act==='sim'){
      var opts=tariffs.map(function(t){return {value:t.id,label:t.name+' — '+t.price+' ₽'}});
      openModal('Новая SIM для '+user.username,[{name:'tariffId',label:'Тариф',type:'select',value:'normal',options:opts}],async function(d){
        var r=await api('POST','/admin/user/'+id+'/sim',{tariffId:d.tariffId});
        toast('SIM: '+r.sim.rarity+' ('+r.sim.number+')');await loadAdmin();
      });
    }else if(act==='tariff'){
      var opts2=tariffs.map(function(t){return {value:t.id,label:t.name+' — '+t.price+' ₽'}});
      openModal('Тариф '+user.username,[{name:'tariffId',label:'Новый тариф',type:'select',value:user.sim.tariffId,options:opts2}],async function(d){await api('POST','/admin/user/'+id+'/tariff',{tariffId:d.tariffId});toast('Тариф изменён');await loadAdmin()});
    }else if(act==='del'){
      if(!confirm('Удалить '+user.username+'?'))return;
      await api('DELETE','/admin/user/'+id);
      toast('Удалён');await loadAdmin();
    }
  }catch(e){toast(e.message,'error')}
}
function startPolling(fn){stopPolling();pollTimer=setInterval(function(){fn().catch(function(){})},3000)}
function stopPolling(){if(pollTimer){clearInterval(pollTimer);pollTimer=null}}
(async function init(){
  var saved=localStorage.getItem('session');
  if(saved){try{session=JSON.parse(saved);if(session.type==='admin')await loadAdmin();else await loadUser();return}catch(e){session=null;localStorage.removeItem('session')}}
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
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('OK'); }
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
server.listen(PORT, '0.0.0.0', () => console.log('✅ Билайн-Банк запущен на ' + PORT));
