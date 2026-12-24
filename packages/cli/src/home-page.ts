/** The start page itself. Plain grays, like the bar: the only colors that matter are on your site. */
export const HOME_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Second Coat</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'%3E%3Crect width='200' height='200' rx='44' fill='%238f1d1d'/%3E%3Cg transform='translate(23 22.5) scale(.77)'%3E%3Cg fill='none' stroke-width='42' stroke-linecap='round'%3E%3Cpath d='M134.5 51.7A36.7 36.7 0 1 0 100 101' stroke='%23ffc067'/%3E%3Cpath d='M100 101A36.7 36.7 0 1 1 65.5 150.3' stroke='%23ff7a5c'/%3E%3C/g%3E%3Ccircle cx='100' cy='101' r='21' fill='%23ffffff'/%3E%3C/g%3E%3C/svg%3E">
<style>
:root{color-scheme:light dark;--b:#f4f4f4;--s:#fff;--l:#c9c9c9;--t:#161616;--m:#595959}
@media(prefers-color-scheme:dark){:root{--b:#161616;--s:#222;--l:#4a4a4a;--t:#f0f0f0;--m:#ababab}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--b);color:var(--t);font:400 17px/1.55 system-ui,"Segoe UI","IBM Plex Sans Arabic","Noto Sans Arabic",Tahoma,sans-serif}
main{max-width:760px;margin:0 auto;padding:48px 20px 64px}
.head{display:flex;align-items:baseline;gap:16px;justify-content:space-between}
h1{font-size:30px;line-height:1.3;margin:0 0 6px;text-wrap:balance}
h2{font-size:17px;margin:36px 0 6px}
p{margin:0;color:var(--m)}
ul{list-style:none;margin:0;padding:0;border-top:1px solid var(--l)}
li{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--l)}
li>div{flex:1;min-width:0}
b{display:block;font-weight:600;overflow-wrap:anywhere}
small{display:block;font-size:14px;color:var(--m);overflow-wrap:anywhere}
.path{direction:ltr}
li>div *{text-align:left}[dir=rtl] li>div *{text-align:right}[dir=rtl] input:placeholder-shown{direction:rtl}
button{font:inherit;font-weight:500;color:inherit;min-height:44px;padding:0 16px;border:1px solid var(--l);border-radius:6px;background:var(--s);cursor:pointer;white-space:nowrap}
button:hover{border-color:var(--t)}button:focus-visible,input:focus-visible{outline:3px solid var(--t);outline-offset:1px}
button[disabled]{opacity:.55;cursor:default}
.main{background:var(--t);color:var(--b);border-color:var(--t);padding:0 24px}
.quiet{border-color:transparent;background:none;color:var(--m);padding:0 10px}
.add{margin-top:28px;display:flex;flex-wrap:wrap;gap:8px}
input{font:inherit;flex:1;min-width:220px;min-height:44px;padding:0 12px;border:1px solid var(--m);border-radius:6px;background:var(--s);color:var(--t);direction:ltr}
.say{margin-top:14px;color:var(--t);white-space:pre-wrap;overflow-wrap:anywhere;min-height:1.55em}
footer{margin-top:48px;display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;justify-content:space-between}
@media(max-width:520px){li{flex-wrap:wrap}li>div{flex-basis:100%}}
</style></head><body><main>
<div class="head"><h1 id="title"></h1><button class="quiet" id="lang"></button></div>
<p id="intro"></p>
<section id="mine"><h2 id="h-mine"></h2><ul id="projects"></ul></section>
<section id="now"><h2 id="h-now"></h2><ul id="found"></ul></section>
<div class="add"><button id="choose"></button><input id="path" spellcheck="false" autocomplete="off"><button id="add"></button></div>
<p class="say" id="say" role="status"></p>
<footer><p id="foot"></p><button class="quiet" id="quit"></button></footer>
</main><script>
const token='__TOKEN__';
const T={
en:{title:'Which project?',intro:'One click starts the project and opens it with the color panel. Your code is not touched.',mine:'Your projects',now:'Running now',choose:'Add a project',path:'or paste the path of its folder',add:'Add',open:'Open',again:'Open again',stop:'Stop',forget:'Remove from the list',starting:'Starting the project. The first time can take a minute.',missing:'This folder is gone',running:'Running at ',saved:'Colors saved in .secondcoat',foot:'Keep the small black window open while you work.',quit:'Quit',bye:'Stopped. You can close this tab.',blocked:'It is ready. Your browser stopped the new tab, so open it here: ',other:'العربية',
off:'Second Coat is not running any more. Start it again.'},
ar:{title:'أي مشروع؟',intro:'كبسة واحدة تشغّل المشروع وتفتحه مع لوحة الألوان. الكود لا يُلمس.',mine:'مشاريعك',now:'شغّالة الآن',choose:'أضف مشروعاً',path:'أو الصق مسار المجلد',add:'أضف',open:'افتح',again:'افتحه مرة ثانية',stop:'أوقفه',forget:'أزله من القائمة',starting:'يجري تشغيل المشروع. أول مرة قد تأخذ دقيقة.',missing:'هذا المجلد لم يعد موجوداً',running:'شغّال على ',saved:'الألوان محفوظة في .secondcoat',foot:'أبقِ النافذة السوداء الصغيرة مفتوحة أثناء العمل.',quit:'إنهاء',bye:'توقفت الأداة. يمكنك إغلاق هذه الصفحة.',blocked:'صار جاهزاً. المتصفح منع فتح صفحة جديدة، افتحه من هنا: ',other:'English',
off:'الأداة لم تعد تعمل. شغّلها من جديد.'}};
let lang;try{lang=localStorage.getItem('lang')}catch{}
lang=lang||(navigator.language.startsWith('ar')?'ar':'en');
const $=id=>document.getElementById(id);let t,state={projects:[],found:[]},working=null,over=false;
const post=async(path,dir)=>{let r;try{r=await fetch('/'+path,{method:'POST',headers:{'x-secondcoat-token':token},body:JSON.stringify({dir,lang})})}catch{throw new Error(t.off)}
 const j=await r.json();if(!r.ok)throw new Error(j.error||t.off);return j};
const say=m=>{$('say').textContent=m||''};
const fail=e=>say(e.message||t.off);
const btn=(label,act,cls)=>{const b=document.createElement('button');b.textContent=label;b.className=cls||'';b.disabled=working!==null;b.onclick=act;return b};
async function go(dir){
 working=dir;say(t.starting);draw();
 const tab=window.open('about:blank');
 try{const {address}=await post('open',dir);say('');
  if(tab)tab.location=address;else{say(t.blocked);const a=document.createElement('a');a.href=address;a.target='_blank';a.textContent=address;$('say').append(a)}
 }catch(e){tab?.close();fail(e)}
 working=null;refresh()}
function row(p){
 const li=document.createElement('li'),d=document.createElement('div'),n=document.createElement('b'),s=document.createElement('small');
 n.textContent=p.name;n.dir='auto';s.textContent=p.dir;s.className='path';d.append(n,s);
 const notes=[p.there===false&&t.missing,p.running&&t.running+p.running.replace('http://',''),p.saved&&t.saved].filter(Boolean);
 if(notes.length){const m=document.createElement('small');m.textContent=notes.join(' · ');d.append(m)}
 li.append(d);
 if(p.there!==false)li.append(btn(p.open?t.again:t.open,()=>go(p.dir),'main'));
 if(p.open)li.append(btn(t.stop,()=>post('stop',p.dir).then(refresh,fail)));
 else if('there' in p)li.append(btn(t.forget,()=>post('forget',p.dir).then(refresh,fail),'quiet'));
 return li}
function draw(){
 t=T[lang];document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';
 $('title').textContent=over?t.bye:t.title;$('intro').textContent=t.intro;$('h-mine').textContent=t.mine;$('h-now').textContent=t.now;
 $('choose').textContent=t.choose;$('path').placeholder=t.path;$('path').setAttribute('aria-label',t.path);$('add').textContent=t.add;$('foot').textContent=t.foot;$('quit').textContent=t.quit;$('lang').textContent=t.other;
 $('projects').replaceChildren(...state.projects.map(row));$('found').replaceChildren(...state.found.map(row));
 $('mine').hidden=over||!state.projects.length;$('now').hidden=over||!state.found.length;
 for(const e of [$('intro'),document.querySelector('.add'),document.querySelector('footer')])e.hidden=over;
 $('choose').className=state.projects.length?'':'main'}
let last='';
async function refresh(){if(over)return;try{const s=await post('state');state=s;const k=JSON.stringify(s)+working;if(k!==last){last=k;draw()}}catch(e){fail(e)}}
const added=async p=>{try{const r=await p;say('');if(r.dir){$('path').value='';await refresh()}}catch(e){fail(e)}};
$('choose').onclick=()=>added(post('choose'));
$('add').onclick=()=>added(post('add',$('path').value.trim().replace(/^"|"$/g,'')));
$('path').onkeydown=e=>{if(e.key==='Enter')$('add').click()};
$('lang').onclick=()=>{lang=lang==='ar'?'en':'ar';try{localStorage.setItem('lang',lang)}catch{}draw()};
$('quit').onclick=()=>post('quit').then(()=>{over=true;say('');draw()},fail);
draw();refresh();setInterval(()=>{if(!document.hidden&&working===null)refresh()},4000);
</script></body></html>`;
