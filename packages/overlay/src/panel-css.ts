/** Every surface of the tool has zero chroma. The only colors in it are the ones being chosen. */
export const PANEL_CSS = `
:host{all:initial;color-scheme:light;--b:#f1f1f1;--s:#fff;--l:#c4c4c4;--t:#161616;--m:#555;--sh:0 8px 28px #0003;
 font:500 15px/1.4 "IBM Plex Sans Arabic","Segoe UI",system-ui,"Noto Sans Arabic",Tahoma,sans-serif;color:var(--t)}
:host([data-mode=dark]){color-scheme:dark;--b:#1f1f1f;--s:#2e2e2e;--l:#545454;--t:#f2f2f2;--m:#b4b4b4;--sh:0 8px 28px #0008}
*{box-sizing:border-box;min-width:0}[hidden]{display:none!important}
.panel{position:fixed;z-index:2147483647;inset-inline-end:16px;bottom:16px;width:336px;max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:var(--b);border:1px solid var(--l);border-radius:12px;box-shadow:var(--sh);overflow:hidden}
header{display:flex;align-items:center;gap:2px;padding:6px;padding-inline-start:14px;border-bottom:1px solid var(--l);cursor:grab;touch-action:none;flex:none}
[data-view=mend] header,[data-view=pick] header,[data-view=compare] header{padding-inline-start:4px}
header strong{font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.grow{flex:1}
.body{overflow-y:auto;scrollbar-width:thin;overscroll-behavior:contain;padding:4px 14px 10px;flex:1}
section{padding:10px 0 12px;display:grid;gap:10px}
section+section{border-top:1px solid var(--l)}
h2{font-size:15px;font-weight:600;margin:0}
p{margin:0}.tip{color:var(--m);font-size:14px;border-top:1px solid var(--l);padding-top:10px}
.h{display:flex;align-items:center;justify-content:space-between}
button{font:inherit;color:inherit;min-height:40px;padding:0 12px;border:1px solid var(--l);border-radius:8px;background:var(--s);cursor:pointer;touch-action:manipulation;-webkit-user-select:none;user-select:none}
@media(hover:hover){button:hover{border-color:var(--t)}}
button:focus-visible,input:focus-visible{outline:3px solid var(--t);outline-offset:2px}
button[disabled]{opacity:.4;cursor:default;border-color:var(--l)}
button[aria-pressed=true]{background:var(--t);color:var(--b);border-color:var(--t)}
.icon{border-color:transparent;background:none;width:40px;padding:0;display:grid;place-items:center;flex:none}
svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.icon[disabled]{border-color:transparent}
header strong{display:flex;align-items:center;gap:8px}
header strong{display:block}[data-view=page] header strong{display:flex}
.mark{width:13px;height:23px;stroke-width:42;flex:none}.mark path:first-child{opacity:.45}
.small{min-height:36px;padding:0 14px}
.text{border-color:transparent;background:none;color:var(--m);justify-self:start;padding:0;min-height:36px;text-decoration:underline;text-underline-offset:4px}
.wide{width:100%}
.main{background:var(--t);color:var(--b);border-color:var(--t)}
.ideas{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.idea{padding:0;min-height:0;height:52px;overflow:hidden;border-radius:8px}
.idea span{direction:inherit;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:4px 4px 12px;gap:5px 5px;align-content:center;padding:0 9px;width:100%;height:100%}
.idea i{grid-column:1/-1;border-radius:2px;width:85%}.idea i+i{width:55%}
.idea u{border-radius:4px}
.idea[aria-pressed=true]{outline:3px solid var(--t);outline-offset:1px}
.sl{display:grid;gap:4px}.sl-h{display:flex;justify-content:space-between;align-items:baseline}.sl b{font-weight:500}
small{color:var(--m);font-size:13px}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:28px;margin:0;background:none;cursor:pointer;touch-action:pan-y;border-radius:8px}
input[type=range]::-webkit-slider-runnable-track{height:16px;border-radius:8px;background:var(--look,var(--l));box-shadow:inset 0 0 0 1px #8886}
input[type=range]::-moz-range-track{height:16px;border-radius:8px;background:var(--look,var(--l));box-shadow:inset 0 0 0 1px #8886}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:28px;margin-top:-6px;border-radius:6px;background:#fff;border:2px solid #161616;box-shadow:0 0 0 1px #fff}
input[type=range]::-moz-range-thumb{width:8px;height:24px;border-radius:6px;background:#fff;border:2px solid #161616;box-shadow:0 0 0 1px #fff}
.seg{display:flex;gap:6px}.seg button{flex:1;padding:0 6px}
.big button{min-height:64px;font-size:22px;font-weight:600}
.hexrow{display:flex;gap:8px;align-items:center}.hexrow button{flex:1;font-size:14px;padding:0 6px}
.chip{width:40px;height:40px;border-radius:8px;border:1px solid var(--l);flex:none}
.hex{font:600 15px/1 ui-monospace,Consolas,monospace;width:104px;height:40px;padding:0 10px;border:1px solid var(--m);border-radius:8px;background:var(--s);color:var(--t);direction:ltr}
.hex[aria-invalid=true]{outline:2px dashed var(--t);outline-offset:2px}
.notice{display:flex;align-items:center;justify-content:space-between}.notice b{font-weight:500}.notice+section{border-top:1px solid var(--l)}
.mends{display:grid;gap:12px}.mend{display:grid;grid-template-columns:1fr 1fr;width:100%;padding:0;overflow:hidden;min-height:48px}
button.mend[aria-pressed=true]{outline:2px solid var(--t);outline-offset:-1px;background:var(--s)}.mend span{padding:0 10px;display:block;line-height:46px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:15px}
.mend[aria-pressed=false] .new{opacity:.25}.mend-f{display:flex;justify-content:space-between;align-items:center}.mend-f .text{min-height:32px}
.fixes{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.fixes button{font-size:18px;font-weight:600;min-height:48px;padding:0}
.saved code{font:500 14px/1.6 ui-monospace,Consolas,monospace;direction:ltr;text-align:left;unicode-bidi:isolate;overflow-wrap:anywhere}.saved .line{background:var(--s);border:1px solid var(--l);border-radius:8px;padding:8px 10px;max-height:150px;overflow:auto;white-space:pre-wrap}
.bad{padding:8px 14px 0}
.pair{display:flex;flex-wrap:wrap;gap:4px 18px}
.sw{display:grid;grid-template-columns:repeat(8,1fr);gap:6px}.sw button{padding:0;min-height:36px}
.ways{display:grid;grid-template-columns:1fr 1fr;gap:6px}.way{display:flex;align-items:center;justify-content:center;gap:8px;padding:0 6px;font-size:14px}
.dots{display:inline-flex;border-radius:4px;overflow:hidden;box-shadow:0 0 0 1px var(--l);flex:none}.dots i{width:10px;height:18px}
footer{display:flex;gap:8px;padding:10px 14px;border-top:1px solid var(--l);flex:none}footer .main{flex:1}footer:empty{display:none}
.tab{position:fixed;z-index:2147483647;inset-inline-end:0;bottom:24px;display:flex;align-items:center;gap:10px;min-height:48px;padding:0 14px;border-start-start-radius:10px;border-end-start-radius:10px;border-start-end-radius:0;border-end-end-radius:0;border-inline-end:0;background:var(--b);box-shadow:var(--sh)}
.tab b{font-weight:600}.tab small{direction:ltr;border:1px solid var(--l);border-radius:5px;padding:1px 7px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(max-width:640px){
 .panel{inset-inline:0;bottom:0;width:auto;max-height:52vh;border-radius:14px 14px 0 0;border-inline:0;border-bottom:0}
 header{cursor:default}.ideas{display:flex;overflow-x:auto;scrollbar-width:none;margin-inline:-14px;padding:4px 14px}.idea{flex:0 0 78px}.body{padding-top:0}section{gap:8px;padding:8px 0 10px}.icon{width:44px;height:44px}button,.small,.sw button{min-height:44px}
}`;
