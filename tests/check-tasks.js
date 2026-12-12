global.window = global;
// 用法：node tests/check-tasks.js —— 在三种发行版上逐关执行参考答案，确认每关都能判定通过
const P=require('path').join(__dirname,'..','js')+'/';
['world.js','bash.js','others.js','content.js'].forEach(f=>require(P+f));
let fails=0,total=0;
for (const dist of ['rhel','ubuntu','kylin']) {
  const S = OT.makeWorld(dist);
  for (const m of OT.MODULES) {
    S.mode=m.sh; S.stack=[]; if(m.sh==='net') S.net.lvl='exec';
    if(m.sh==='bash' && S.user!=='ops'){ S.user='ops'; S.cwd='/home/ops'; } // 与页面切换模块时的行为一致
    m.tasks.forEach(t=>{
      total++;
      const a = typeof t.a==='function'? t.a(S.d): t.a;
      const lines = /→/.test(a) ? a.split('→').map(s=>s.trim()) : [a];
      let ok=false, outp='';
      for (const l of lines){ outp=OT.run(S,l); try{ ok = !!t.ck(l.replace(/\s+/g,' ').trim(), S);}catch(e){ok=false; outp+=' EXC '+e.message;} }
      if(!ok){fails++; console.log(`FAIL ${dist} ${t.id} ${t.t}: ${a}\n   -> ${String(outp).slice(0,200)}`);}
      if(typeof t.h!=='function' && typeof t.h!=='string') console.log('bad hint',t.id);
    });
  }
}
console.log(`共检查 ${total} 次（${OT.MODULES.reduce((s,m)=>s+m.tasks.length,0)} 关 × 3 个发行版），失败 ${fails} 次`);
process.exit(fails ? 1 : 0);
