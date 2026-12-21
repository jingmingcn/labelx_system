import {multiplanar} from './multiplanar.js'
import {colors} from './mpr.mjs'
import {reconstruct} from './reconstruction.js'
import {api} from './provider.js'
import {scan} from './storage.js'
import {openSource,fromBitmap,measurement,renderPixels} from './imaging.mjs'
import {setupAI} from './suggestions.js'
import {tr} from './language.js'

export async function openViewer(task,{startVolume,dlg,esc,modal,mods,states,patientCode,studyName,refreshWorkspace,render}){
  modal(task.name,'<p>Loading image…</p>')
  const wait=dlg.querySelector('form')
  let t
  try{t=await api('tasks/read',{id:task.id})}
  catch(e){wait.querySelector('#error').textContent=e.message;return}
  if(!wait.isConnected||!dlg.open)return
  const n=t.count||1, reviewed=new Set(t.reviewed||[])
  let marks=t.marks,idx=0,frame,zoom=1,ox=0,oy=0,wl,invert=false,mode='rect',draft,drag,dirty=false,seq=0,timer,selected=-1,aiBoxes=[],stopAI
  let segmentation=t.segmentation,segmentsChanged=false,showSegments=true
  async function persist(state){
    if(draft||drag)throw Error('Finish or cancel the current drawing first.')
    await api('tasks/annotate',{id:t.id,revision:t.revision,state,marks,reviewed:[...reviewed],
      ...(segmentsChanged?{segmentation}:{})})
    t.revision++;segmentsChanged=false;dirty=false
    await refreshWorkspace()
  }
  const tools={rect:'Box',ellipse:'Ellipse',polygon:'Polygon',freehand:'Contour',brush:'Brush',erase:'Eraser',point:'Point',line:'Ruler',angle:'Angle',pan:'Pan',window:'Window / level'}
  const button=(id,label)=>`<button type="button" data-tool="${id}">${label}</button>`
  const $=s=>dlg.querySelector(s)
  modal(patientCode(t)+' · '+studyName(t)+(t.examDate?' · '+t.examDate:''),`
  <div class="readtitle" translate="no">${mods[t.mod]} · ${esc(t.name)} · TSK-${t.id}</div>
  <div class="palette">${Object.entries(tools).map(([k,v])=>button(k,v)).join('')}${n>1&&t.mod!==2&&t.hasVolume!==false?button('mpr','MPR · 3D segmentation')+button('volume','3D reconstruction'):''}</div>
  <div class="desk"><div class="film"><div class="windowBar"><select id="preset" aria-label="Window preset"><option value="">Auto</option><option value="manual" disabled>Manual</option><option value="400,40">Soft tissue</option><option value="1500,-600">Lung</option><option value="2000,400">Bone</option><option value="80,40">Brain</option></select><span id="wc"></span>${button('invert','Invert')+button('out','−')+button('in','+')+button('fit','Reset view')}</div>
  <div class="viewport"><canvas></canvas><output id="probe"></output></div>
  <div class="timeline">${button('prev','‹')+button('play','Play')}<input type="range" min="1" max="${n}" value="1" aria-label="Slice"><b id="index"></b>${button('next','›')}</div>
  <p id="hint"></p></div>
  <div class="inspector"><label>Label<input id="label" maxlength="48" value="${tr('Region')}"></label><label id="radius" hidden>Brush size<input type="range" min="1" max="100" value="12"></label>
  <div class="palette">${button('undo','Undo')+button('redo','Redo')+button('copy','Copy previous')+button('finish','Finish polygon')}</div>
  <div id="regions"></div><div class="palette">${button('review','Reviewed')+button('skip','Next unreviewed')}</div><p id="summary"></p>
  <details id="ai"><summary>AI labeling</summary><p id="destination"></p><label>What should AI label?<textarea id="target" maxlength="300"></textarea></label>
  <label class="consent"><input id="consent" type="checkbox">Send only this de-identified slice and prompt to the selected AI provider. Fees may apply.</label>
  <button type="button" id="generate" class="primary">Generate suggestions</button><output></output><div id="suggestions"></div></details>
  <label>Status<select name="state" id="statusSelect">${states.map((v,i)=>`<option value="${i}" ${i===t.state?'selected':''}>${v}</option>`).join('')}</select></label>
  <div class="palette">${button('json','Export JSON')+button('mask','Mask PNG')+button('segments','3D labels')}</div>
  <p>Research use only. Verify all measurements and AI suggestions.</p></div></div>`,'Save changes',f=>persist(+f.state))
  dlg.className='reading'
  const c=$('canvas'),ctx=c.getContext('2d'),base=document.createElement('canvas'),mask=document.createElement('canvas'),mctx=mask.getContext('2d')
  const viewport=$('.viewport'),slider=$('.timeline input'),undo=[],redo=[],cache=new Map()
  const onSlice=m=>(m.slice??0)===idx
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
  const scale=()=>Math.min(viewport.clientWidth/c.width,viewport.clientHeight/c.height)*zoom
  const tool=id=>$('[data-tool="'+id+'"]')
  function stop(){clearInterval(timer);timer=null;tool('play').textContent='Play'}
  function history(){undo.push(marks);if(undo.length>50)undo.shift();redo.length=0;dirty=true}
  function add(mark){history();marks=[...marks,{...mark,slice:idx}];selected=marks.length-1;draft=null;draw()}
  function choose(id){
    stop();mode=id;drag=draft=null
    for(const k in tools)tool(k).classList.toggle('chosen',id===k)
    $('#radius').hidden=!['brush','erase'].includes(id)
    tool('finish').hidden=id!=='polygon'
    $('#hint').textContent=tr(({angle:'Click three points. The middle point is the vertex.',polygon:'Click vertices. Enter finishes, Esc cancels.',window:'Drag horizontally for width and vertically for level.'})[id]||'Wheel or arrow keys change slices. Ctrl + wheel zooms.')
    draw()
  }
  function path(g,m){
    g.beginPath()
    const {x,y,w,h,points:p,kind}=m
    if(kind==='ellipse')g.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2)
    else if(!p)g.rect(x,y,w,h)
    else if(kind==='point')g.arc(...p[0],4/scale(),0,Math.PI*2)
    else{
      g.moveTo(...p[0]);for(const q of p.slice(1))g.lineTo(...q)
      if(p.length===1)g.lineTo(p[0][0]+.01,p[0][1])
      if(['polygon','freehand'].includes(kind))g.closePath()
    }
  }
  function overlay(g,binary=false){
    const slice=segmentation?.slices.find(s=>s.z===idx)
    if(!slice)return
    const {runs}=slice
    g.save()
    if(!binary)g.globalAlpha=.48
    for(let j=0;j<runs.length;j+=3){
      g.fillStyle=binary?'white':colors[runs[j+2]]
      const end=runs[j]+runs[j+1]
      for(let p=runs[j];p<end;){
        const x=p%c.width,n=Math.min(end-p,c.width-x)
        g.fillRect(x,Math.floor(p/c.width),n,1)
        p+=n
      }
    }
    g.restore()
  }
  function draw(){
    if(!frame)return
    const s=scale()
    c.style.width=c.width*s+'px';c.style.height=c.height*s+'px'
    c.style.transform='translate('+ox+'px,'+oy+'px)'
    ctx.drawImage(base,0,0)
    tool('segments').hidden=!segmentation
    tool('segments').classList.toggle('chosen',showSegments)
    if(showSegments)overlay(ctx)
    mctx.clearRect(0,0,c.width,c.height)
    mctx.lineCap=mctx.lineJoin='round'
    let rows=''
    function trace(m,i){
      const color=i===selected?'#ffd263':'#42ebcd'
      const size=measurement(m,frame.spacing)
      if(m.kind==='brush'||m.kind==='erase'){
        mctx.globalCompositeOperation=m.kind==='erase'?'destination-out':'source-over'
        mctx.strokeStyle='#fff';mctx.lineWidth=m.size;path(mctx,m);mctx.stroke()
      }else{
        ctx.lineWidth=2/s;ctx.strokeStyle=ctx.fillStyle=color
        ctx.font='bold '+13/s+'px sans-serif';path(ctx,m);ctx.stroke()
        if(['polygon','angle'].includes(m.kind))for(const [x,y] of m.points)ctx.fillRect(x-2/s,y-2/s,4/s,4/s)
        const [x,y]=m.points?.[0]||[m.x,m.y]
        ctx.fillText(m.label+' '+size,x,Math.max(15/s,y-5/s))
      }
      if(i>=0)rows+='<div class="region '+(selected===i?'picked':'')+'">'+button('pick:'+i,esc(m.label)+' · '+tr(tools[m.kind||'rect'])+' '+size)+button('rename:'+i,'✎')+button('delete:'+i,'×')+'</div>'
    }
    marks.forEach((m,i)=>{if(onSlice(m))trace(m,i)})
    if(draft)trace(draft,-2)
    ctx.save();ctx.globalAlpha=.4;ctx.drawImage(mask,0,0);ctx.restore()
    ctx.save();ctx.strokeStyle='#ffbc4c';ctx.setLineDash([6/s,4/s]);ctx.lineWidth=2/s
    for(const b of aiBoxes)ctx.strokeRect(b.x,b.y,b.w,b.h)
    ctx.restore()
    if(!drag)$('#regions').innerHTML=rows
    $('#wc').textContent='W '+Math.round(wl[0])+'  L '+Math.round(wl[1])+' · '+Math.round(zoom*100)+'%'
    $('#summary').textContent=reviewed.size+' / '+n+' '+tr('reviewed')+' · '+marks.filter(onSlice).length+' '+tr('annotations')
    const runs=segmentation?.slices.find(s=>s.z===idx)?.runs
    if(runs){
      const ids=new Set()
      for(let j=2;j<runs.length;j+=3)ids.add(runs[j])
      $('#summary').textContent+=' · 3D: '+[...ids].map(id=>segmentation.labels[id-1]).join(', ')
    }
    tool('review').classList.toggle('chosen',reviewed.has(idx))
    tool('undo').disabled=!undo.length;tool('redo').disabled=!redo.length
    tool('copy').disabled=!idx||!marks.some(m=>m.slice===idx-1||(idx===1&&m.slice==null))
  }
  function pixels(){if(frame){renderPixels(frame,base,wl,invert);draw()}}
  let sourceIndex,source,autoWindow=true
  async function load(i){
    if(t.sample!=null){
      const sheet=new Image();sheet.src='/scans.png';await sheet.decode()
      const s=Math.floor(sheet.width/3)
      return fromBitmap(await createImageBitmap(sheet,s*(t.sample%3),s*Math.floor(t.sample/3),s,s))
    }
    const meta=t.frames?.[i],file=meta?.file??i
    if(file!==sourceIndex){
      sourceIndex=file
      source=scan(t.id,i,meta?.parts,abort.signal).then(openSource)
    }
    const pending=source
    try{return await (await pending).decode((meta?.frameNumber??1)-1)}
    catch(e){if(source===pending)sourceIndex=null;throw e}
  }
  async function go(i){
    if(draft||drag){stop();slider.value=idx+1;return}
    i=clamp(i,0,n-1)
    if(frame&&i===idx)return
    const token=++seq
    $('#ai').inert=true;idx=i;frame=null;selected=-1;slider.value=i+1
    $('#index').textContent=(i+1)+' / '+n
    c.hidden=true;$('#probe').textContent=tr('Loading image…')
    $('#regions').innerHTML='';stopAI?.();aiBoxes=[]
    tool('prev').disabled=!i;tool('next').disabled=i===n-1;tool('play').disabled=n===1
    try{
      const next=await (cache.get(i)||load(i))
      if(token!==seq||!dlg.open)return
      frame=next
      cache.set(i,frame)
      while(cache.size>Math.max(1,Math.min(8,Math.floor(32000000/(frame.width*frame.height)))))cache.delete(cache.keys().next().value)
      c.width=mask.width=frame.width;c.height=mask.height=frame.height
      c.hidden=false;if(autoWindow)wl=frame.window.slice();pixels()
      $('#probe').textContent=frame.spacing?frame.spacing.join(' × ')+' mm':'px'
      $('#ai').inert=false
      if(!stopAI)stopAI=setupAI(dlg,base,t,{push:m=>add(m)},boxes=>{aiBoxes=boxes;draw()})
    }catch(e){stop();$('#probe').textContent=e.message||'Image error'}
  }
  function point(e){
    const r=c.getBoundingClientRect()
    return [clamp(Math.round((e.clientX-r.left)/r.width*c.width),0,c.width-1),clamp(Math.round((e.clientY-r.top)/r.height*c.height),0,c.height-1)]
  }
  const label=()=>$('#label').value.trim()||tr('Region')
  c.onpointerdown=e=>{
    if(!frame||drag)return
    stop();e.preventDefault()
    const p=point(e)
    if(mode==='polygon'||mode==='angle'){
      draft??={kind:mode,points:[],label:label()}
      draft.points.push(p)
      if(mode==='angle'&&draft.points.length===3)add(draft)
      else draw()
      return
    }
    if(mode==='point'){add({kind:mode,points:[p],label:label()});return}
    c.setPointerCapture(e.pointerId)
    drag={p,x:e.clientX,y:e.clientY,ox,oy,wl:wl.slice()}
    if(!['pan','window','rect','ellipse'].includes(mode))draft={kind:mode,points:[p],label:label(),size:+$('#radius input').value}
  }
  c.onpointermove=e=>{
    if(!frame)return
    const p=point(e),[x,y]=p
    $('#probe').textContent='X '+x+'  Y '+y+' · '+frame.values[y*c.width+x].toFixed(1)+(frame.hu?' HU':'')
    if(!drag)return
    const [a,b]=drag.p,dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(mode==='window'){
      autoWindow=false;$('#preset').value='manual'
      const unit=Math.max(1,drag.wl[0]/250)
      wl=[Math.max(1,drag.wl[0]+dx*unit),drag.wl[1]+dy*unit];pixels();return
    }
    if(mode==='pan'){ox=drag.ox+dx;oy=drag.oy+dy}
    else if(mode==='rect'||mode==='ellipse')draft={kind:mode,label:label(),x:Math.min(a,x),y:Math.min(b,y),w:Math.abs(x-a),h:Math.abs(y-b)}
    else if(mode==='line')draft.points=[drag.p,p]
    else if(draft.points.at(-1).join()!==p.join())draft.points.push(p)
    draw()
  }
  c.onpointerup=e=>{
    if(!drag)return
    c.onpointermove(e);drag=null
    if(draft&&(draft.points?draft.points.length>=(mode==='freehand'?3:1):draft.w&&draft.h))add(draft)
    draft=null;draw()
  }
  c.onpointercancel=()=>{drag=draft=null;draw()}
  viewport.onwheel=e=>{
    e.preventDefault()
    if(e.ctrlKey||e.metaKey){zoom=clamp(zoom*(e.deltaY>0?.9:1.1),.3,10);draw()}
    else{stop();go(idx+Math.sign(e.deltaY))}
  }
  slider.oninput=()=>{stop();go(+slider.value-1)}
  $('#preset').onchange=e=>{if(frame){autoWindow=!e.target.value;wl=e.target.value?e.target.value.split(',').map(Number):frame.window.slice();pixels()}}
  $('[name=state]').onchange=()=>dirty=true
  function download(url,ext){
    const link=document.createElement('a');link.href=url;link.download='TSK-'+t.id+'-'+(idx+1)+ext;link.click()
  }
  function action(key){
    const [k,num]=key.split(':'),i=+num
    if(k==='json'){
      const annotations=marks.map(m=>({...m,slice:m.slice??0,measurement:measurement(m,t.frames?.[m.slice??0]?.spacing)}))
      const blob=new Blob([JSON.stringify({patient:t.patient,study:t.study,series:t.name,id:t.id,modality:mods[t.mod],studyUID:t.studyUID,seriesUID:t.seriesUID,ordering:t.ordering,frames:t.frames,coordinates:'zero-based [x,y] pixels and zero-based slice',reviewed:[...reviewed],marks:annotations,segmentation,dimensions:[t.width,t.height,t.count]},null,2)],{type:'application/json'})
      const url=URL.createObjectURL(blob);download(url,'.json');setTimeout(()=>URL.revokeObjectURL(url),5000);return
    }
    if(k==='next'||k==='prev'){stop();go(idx+(k==='next'?1:-1));return}
    if(!frame)return
    if(k==='segments'){showSegments=!showSegments;draw();return}
    if(k==='mpr'){
      stop()
      if(draft||drag){$('#error').textContent=tr('Finish or cancel the current drawing first.');return}
      $('#error').textContent=''
      return multiplanar(t,j=>cache.get(j)||load(j),idx,segmentation,
        value=>{segmentation=value;dirty=segmentsChanged=showSegments=true},
        i=>{if(i===idx)draw();else go(i)},
        async()=>{await persist(+$('#statusSelect').value);render()})
    }
    if(k==='volume'){stop();return reconstruct(t,j=>cache.get(j)||load(j))}
    if(k in tools){choose(k);return}
    if(k==='play'){
      if(timer){stop();return}
      timer=setInterval(()=>{if(frame)go((idx+1)%n)},240);tool('play').textContent='Pause';return
    }
    stop()
    if(k==='finish'&&mode==='polygon'&&draft?.points.length>=3)add(draft)
    if(k==='review'){dirty=true;if(reviewed.has(idx))reviewed.delete(idx);else reviewed.add(idx)}
    if(k==='skip'){for(let j=1;j<=n;j++)if(!reviewed.has((idx+j)%n)){go((idx+j)%n);return}}
    if(k==='copy'){
      const prev=marks.filter(m=>(m.slice??0)===idx-1)
      if(prev.length){history();marks=marks.concat(prev.map(m=>({...m,slice:idx})))}
    }
    if(k==='pick'){selected=i;$('#label').value=marks[i].label}
    if(k==='rename'){const name=prompt(tr('Label'),marks[i].label)?.trim();if(name){history();marks=marks.map((m,j)=>i===j?{...m,label:name.slice(0,48)}:m)}}
    if(k==='delete'){history();marks=marks.filter((_,j)=>i!==j);selected=-1}
    if(k==='undo'&&undo.length){selected=-1;redo.push(marks);marks=undo.pop();dirty=true}
    if(k==='redo'&&redo.length){selected=-1;undo.push(marks);marks=redo.pop();dirty=true}
    if(k==='in'||k==='out')zoom=clamp(zoom*(k==='in'?1.25:.8),.3,10)
    if(k==='fit'){autoWindow=true;zoom=1;ox=oy=0;wl=frame.window.slice();invert=false;$('#preset').value='';pixels()}
    if(k==='invert'){invert=!invert;pixels()}
    if(k==='mask'){
      const out=document.createElement('canvas');out.width=c.width;out.height=c.height
      const g=out.getContext('2d');g.fillStyle='black';g.fillRect(0,0,c.width,c.height);g.fillStyle='white';g.drawImage(mask,0,0)
      marks.filter(onSlice).filter(m=>!m.kind||['rect','ellipse','freehand','polygon'].includes(m.kind)).forEach(m=>{path(g,m);g.fill()})
      overlay(g,true)
      download(out.toDataURL(),'.png')
    }
    draw()
  }
  const abort=new AbortController(),opts={signal:abort.signal}
  dlg.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(b?.dataset.tool)action(b.dataset.tool)
    if(b?.dataset.action==='close'&&dirty&&!confirm(tr('Discard unsaved changes?')))e.stopPropagation()
  },opts)
  dlg.addEventListener('cancel',e=>{
    if(draft){draft=drag=null;draw();e.preventDefault()}
    else if(dirty&&!confirm(tr('Discard unsaved changes?')))e.preventDefault()
  },opts)
  dlg.addEventListener('keydown',e=>{
    if(['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName))return
    const key=({ArrowLeft:'prev',ArrowRight:'next',ArrowUp:'prev',ArrowDown:'next',Enter:'finish',b:'brush',r:'rect',p:'polygon',w:'window'})[e.key]
    if(key){e.preventDefault();if(!drag)action(key)}
  },opts)
  window.addEventListener('resize',draw,opts)
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}},opts)
  dlg.addEventListener('close',()=>{seq++;clearInterval(timer);stopAI?.();cache.clear();abort.abort()},{once:true})
  choose('rect');await go(0)
  if(startVolume&&frame&&dlg.open)action('volume')
}
