/* 页面交互：模块与关卡、终端、进度、场景题、概念卡 */
{
  const OT = window.OT;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'ops-dojo-v1';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const P = Object.assign({ done: {}, mod: 'linux', idx: 0, distro: 'rhel', quiz: {} }, load());
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { /* 无法保存时忽略 */ } };
  const LV = { 1: '入门', 2: '进阶', 3: '高级' };
  const SH = { bash: 'Linux · web-01', ps: 'Windows Server 2019 · WIN-APP01 · PowerShell', net: '核心交换机 SW-Core', sql: 'MySQL 8.0 · db.corp.local' };
  const ALL = OT.MODULES.flatMap(m => m.tasks);
  let S = OT.makeWorld(P.distro);
  const hist = []; let hi = 0;

  const out = $('#out'), cmd = $('#cmd');
  const val = (x) => (typeof x === 'function' ? x(S.d) : x);
  const mod = () => OT.MODULES.find(m => m.id === P.mod) || OT.MODULES[0];
  const task = () => mod().tasks[Math.min(P.idx, mod().tasks.length - 1)];

  function print(text, cls) {
    if (text === '\x1bCLEAR') { out.textContent = ''; return; }
    if (text == null || text === '') return;
    const div = document.createElement('div');
    if (cls) { div.className = cls; div.textContent = text; }
    else {
      String(text).split('\n').forEach((l, i, a) => {
        const s = document.createElement('span');
        if (/^（提示|^（模拟/.test(l)) s.className = 'tip';
        else if (/^(bash: |.*: command not found|.*Permission denied|ERROR \d|% Invalid|.* : The term|E: |Error: )/.test(l)) s.className = 'err';
        s.textContent = l + (i < a.length - 1 ? '\n' : '');
        div.appendChild(s);
      });
    }
    out.appendChild(div);
    while (out.childNodes.length > 800) out.removeChild(out.firstChild);
    out.scrollTop = out.scrollHeight;
  }
  function setPrompt() { $('#ps1').textContent = OT.promptFor(S); $('#tTitle').textContent = SH[S.mode] + (S.mode === 'bash' ? ' · ' + S.d.label : ''); }

  function enterModule(first) {
    const m = mod();
    const want = m.sh;
    if (S.mode !== want || first) {
      S.stack = []; S.mode = want;
      if (want === 'bash' && S.user !== 'ops') { S.user = 'ops'; S.cwd = '/home/ops'; }
      if (want === 'net') S.net.lvl = 'exec';
      if (want === 'sql') S.sql.db = S.sql.db || null;
      const banner = { bash: `—— 已连接 Linux 服务器 web-01（10.10.20.15）· ${S.d.label} ——\n输入 help 查看支持的命令。`, ps: '—— 已远程登录 Windows Server 2019 · WIN-APP01（10.10.20.30），以管理员身份运行 PowerShell ——\n输入 help 查看支持的命令。', net: '—— 已 SSH 登录核心交换机 SW-Core（10.10.20.1），思科 IOS 风格，兼容华为 display 写法 ——\n输入 ? 查看可用命令。', sql: '—— 已连接 MySQL 8.0（db.corp.local），用户 root ——\n输入 help; 查看常用语句，语句要以 ; 结尾。' }[want];
      print(banner, 'sys');
    }
    setPrompt();
  }

  function renderMods() {
    const groups = [1, 2, 3].map(lv => {
      const ms = OT.MODULES.filter(m => m.lv === lv);
      return `<h3>${LV[lv]}</h3>` + ms.map(m => {
        const d = m.tasks.filter(t => P.done[t.id]).length, n = m.tasks.length;
        return `<button type="button" class="mod${m.id === P.mod ? ' on' : ''}${d === n ? ' full' : ''}" data-m="${m.id}"><span class="n">${esc(m.name)}</span><span class="c">${d}/${n}</span><span class="mb"><i style="width:${Math.round(d / n * 100)}%"></i></span></button>`;
      }).join('');
    }).join('');
    $('#mods').innerHTML = groups;
    const total = ALL.length, done = ALL.filter(t => P.done[t.id]).length;
    $('#pNum').textContent = done; $('#pTot').textContent = total; $('#pBar').style.width = (done / total * 100) + '%';
  }

  let showHint = false, showAns = false;
  function renderTask() {
    const m = mod(), t = task(), ok = !!P.done[t.id];
    const ans = val(t.a);
    const runnable = !/→/.test(ans);
    $('#task').innerHTML = `
      <div class="tk-h"><span class="lv l${m.lv}">${LV[m.lv]}</span><span>${esc(m.name)} · 第 ${P.idx + 1} / ${m.tasks.length} 关</span></div>
      <div class="steps">${m.tasks.map((x, i) => `<button type="button" data-i="${i}" class="${i === P.idx ? 'on ' : ''}${P.done[x.id] ? 'ok' : ''}" aria-label="第 ${i + 1} 关${P.done[x.id] ? '，已完成' : ''}">${i + 1}</button>`).join('')}</div>
      <h2>${esc(t.t)}${ok ? '<span class="done-tag">已完成</span>' : ''}</h2>
      <p class="sc">${esc(t.d)}</p>
      <div class="keys" aria-label="本模块常用命令">${m.k.map(k => `<code>${esc(k)}</code>`).join('')}</div>
      <div class="acts">
        <button type="button" id="bHint">${showHint ? '收起提示' : '提示'}</button>
        <button type="button" id="bAns">${showAns || ok ? '收起答案' : '看答案与解析'}</button>
        <button type="button" id="bPrev" ${P.idx === 0 ? 'disabled' : ''}>上一关</button>
        <button type="button" id="bNext" class="${ok ? 'primary' : ''}">${P.idx === m.tasks.length - 1 ? '下一个模块' : '下一关'}</button>
      </div>
      ${showHint ? `<div class="box"><b>提示</b><p>${esc(val(t.h))}</p></div>` : ''}
      ${showAns || ok ? `<div class="box ans"><b>参考答案</b><div class="cmdline"><pre>${esc(ans)}</pre>${runnable ? '<button type="button" id="bFill">填入终端</button>' : ''}</div><p><b>解析：</b>${esc(t.e)}</p></div>` : ''}`;
  }

  function goto(mid, idx) {
    P.mod = mid; P.idx = idx; showHint = false; showAns = false; save();
    renderMods(); renderTask(); enterModule(false);
  }

  function checkTask(line) {
    const t = task();
    if (P.done[t.id]) return;
    let ok = false;
    try { ok = !!t.ck(line.replace(/\s+/g, ' ').trim(), S); } catch (e) { ok = false; }
    if (!ok) return;
    P.done[t.id] = Date.now(); save();
    print(`✓ 过关：${t.t}`, 'ok');
    renderMods(); renderTask();
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = `过关：${t.t}`; document.body.appendChild(el); setTimeout(() => el.remove(), 2200);
  }

  function runLine(line) {
    print(OT.promptFor(S) + line, 'p');
    if (line.trim()) { hist.push(line); }
    hi = hist.length;
    let r;
    try { r = OT.run(S, line); } catch (e) { r = '（模拟器内部错误，换个写法试试）'; console.error(e); }
    const em = typeof r === 'string' && r.match(/^\x1bEDIT:(\d):(\w+):(.+)$/);
    if (em) { openEditor(em[3], em[1] === '1', em[2], line); return; }
    print(r);
    setPrompt();
    checkTask(line);
  }

  /* vi / nano：页面内简化编辑器 */
  const ed = $('#ed'), edText = $('#edText');
  let edCur = null;
  function openEditor(path, asRoot, name, line) {
    edCur = { path, asRoot, line };
    $('#edTitle').textContent = `${name} ${path}${asRoot ? '（root）' : ''}`;
    edText.value = OT.editLoad(S, path);
    if (typeof ed.showModal === 'function') ed.showModal(); else ed.setAttribute('open', '');
    edText.focus();
  }
  function closeEditor(saveIt) {
    if (!edCur) return;
    const c = edCur; edCur = null;
    if (saveIt) { const r = OT.editSave(S, c.path, edText.value, c.asRoot); print(r.err || r.msg, r.err ? null : 'sys'); }
    else print('（已放弃修改）', 'sys');
    if (ed.open) ed.close();
    setPrompt(); checkTask(c.line); cmd.focus();
  }
  $('#edSave').addEventListener('click', () => closeEditor(true));
  ed.addEventListener('close', () => closeEditor(false));
  edText.addEventListener('keydown', e => {
    if (e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closeEditor(true); }
    else if (e.key === 'Tab') { e.preventDefault(); const a = edText.selectionStart; edText.setRangeText('  ', a, edText.selectionEnd, 'end'); }
  });

  cmd.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const v = cmd.value; cmd.value = ''; runLine(v); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { if (hi > 0) { hi--; cmd.value = hist[hi]; } e.preventDefault(); }
    else if (e.key === 'ArrowDown') { if (hi < hist.length) { hi++; cmd.value = hist[hi] || ''; } e.preventDefault(); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      if (S.mode !== 'bash') return;
      const v = cmd.value, sp = v.lastIndexOf(' '), word = v.slice(sp + 1), first = !v.slice(0, sp + 1).trim() || /\|\s*$|sudo\s*$/.test(v.slice(0, sp + 1));
      const c = OT.bashComplete(S, word, first);
      if (c.length === 1) cmd.value = v.slice(0, sp + 1) + c[0] + (c[0].endsWith('/') ? '' : ' ');
      else if (c.length > 1) {
        let pre = c[0]; for (const x of c) while (!x.startsWith(pre)) pre = pre.slice(0, -1);
        if (pre.length > word.length) cmd.value = v.slice(0, sp + 1) + pre;
        else { print(OT.promptFor(S) + v, 'p'); print(c.map(x => x.split('/').filter(Boolean).pop() + (x.endsWith('/') ? '/' : '')).join('  ')); }
      }
    }
    else if (e.key.toLowerCase() === 'l' && e.ctrlKey) { e.preventDefault(); out.textContent = ''; }
    else if (e.key.toLowerCase() === 'c' && e.ctrlKey && !window.getSelection().toString()) { print(OT.promptFor(S) + cmd.value + '^C', 'p'); cmd.value = ''; }
  });
  $('#term').addEventListener('click', () => { if (!window.getSelection().toString()) cmd.focus(); });

  $('#mods').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; const m = OT.MODULES.find(x => x.id === b.dataset.m); const first = m.tasks.findIndex(t => !P.done[t.id]); goto(m.id, first < 0 ? 0 : first); });
  $('#task').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const m = mod();
    if (b.dataset.i) return goto(m.id, +b.dataset.i);
    if (b.id === 'bHint') { showHint = !showHint; renderTask(); }
    if (b.id === 'bAns') { showAns = !(showAns || P.done[task().id]); if (P.done[task().id] && !showAns) { /* 已完成的关卡始终显示解析 */ } renderTask(); }
    if (b.id === 'bPrev' && P.idx > 0) goto(m.id, P.idx - 1);
    if (b.id === 'bNext') { if (P.idx < m.tasks.length - 1) goto(m.id, P.idx + 1); else { const i = OT.MODULES.indexOf(m); const n = OT.MODULES[(i + 1) % OT.MODULES.length]; goto(n.id, 0); } }
    if (b.id === 'bFill') { cmd.value = val(task().a); cmd.focus(); }
  });
  $('#reset').addEventListener('click', () => {
    S = OT.makeWorld(P.distro); out.textContent = '';
    print('—— 模拟环境已重置为初始状态（闯关进度保留）——', 'sys'); enterModule(true); cmd.focus();
  });

  const sel = $('#distro');
  sel.innerHTML = Object.values(OT.DISTROS).map(d => `<option value="${d.id}">${esc(d.label)}</option>`).join('');
  sel.value = P.distro;
  sel.addEventListener('change', () => {
    P.distro = sel.value; save();
    S = OT.makeWorld(P.distro); out.textContent = '';
    print(`—— 已切换为 ${S.d.label}，模拟环境已重置 ——`, 'sys'); enterModule(true); renderTask();
  });

  /* 场景题 */
  function renderQuiz() {
    const n = OT.QUIZ.length, ans = Object.keys(P.quiz).length, right = OT.QUIZ.filter((q, i) => P.quiz[i] === q.a).length;
    $('#qScore').textContent = ans ? `已答 ${ans}/${n}，答对 ${right} 题。` : '';
    $('#quizList').innerHTML = OT.QUIZ.map((q, i) => {
      const pick = P.quiz[i];
      return `<div class="q"><h3>${i + 1}. ${esc(q.q)}</h3><div class="opts">${q.o.map((o, j) => `<button type="button" data-q="${i}" data-o="${j}" class="${pick != null ? (j === q.a ? 'right' : j === pick ? 'wrong' : '') : ''}">${'ABCD'[j]}. ${esc(o)}</button>`).join('')}</div>${pick != null ? `<div class="why"><p><b>${pick === q.a ? '答对了。' : '正确答案是 ' + 'ABCD'[q.a] + '。'}</b>${esc(q.why)}</p><p><b>推荐话术：</b>${esc(q.talk)}</p><p><b>相关命令或知识：</b>${esc(q.cmd)}</p></div>` : ''}</div>`;
    }).join('') + `<button type="button" id="qReset">重新作答</button>`;
  }
  $('#quizList').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'qReset') { P.quiz = {}; save(); renderQuiz(); return; }
    if (b.dataset.q != null && P.quiz[b.dataset.q] == null) { P.quiz[b.dataset.q] = +b.dataset.o; save(); renderQuiz(); }
  });
  $('#cards').innerHTML = OT.CONCEPTS.map(c => `<div class="card"><h3>${esc(c[0])}</h3><p>${esc(c[1])}</p><p class="say">${esc(c[2])}</p></div>`).join('');
  $('#ports').innerHTML = OT.PORTS.map(p => `<div class="port"><b>${p[0]}</b><span>${esc(p[1])}</span></div>`).join('');

  /* 视图切换 */
  function route() {
    const v = (location.hash || '#lab').slice(1);
    const view = ['lab', 'quiz', 'concepts', 'ports'].includes(v) ? v : 'lab';
    document.querySelectorAll('.view').forEach(s => { s.hidden = s.id !== 'v-' + view; });
    document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === view));
    if (view === 'quiz') renderQuiz();
  }
  window.addEventListener('hashchange', route);

  renderMods(); renderTask(); enterModule(true); route();
}
