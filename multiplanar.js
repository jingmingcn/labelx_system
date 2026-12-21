import {sourceFrame} from './mask-space.mjs'
import {exchange} from './mask-io.js'
import {planes,colors,gridFor,reslice,clamp,stroke,pack,unpack,swap} from './mpr.mjs'
import {preview} from './segments-preview.js'
import {tr} from './language.js'

export async function multiplanar(task,load,start,initial,onChange,onReturn,save){
  const dialog=document.createElement('dialog')
  dialog.className='reading mpr'
  dialog.innerHTML=`<div class="title"><h2>MPR · 3D segmentation</h2><button id="back">Back to slices</button></div>
    <output role="status"></output><div class="mprBody" hidden>
    <div class="planes">${planes.map(p=>`<div class="plane"><div><b></b><input type="range" min="0" step="1"><small></small></div><div class="pane"><canvas></canvas></div></div>`).join('')}
    <div class="plane surface"><div><b>3D labels</b><small>Drag to rotate</small></div><div class="pane"><canvas width="350" height="350"></canvas></div><span>Paint a segment to see it here.</span></div></div>
    <div class="mprSide">
    <button id="exchange">Import / export masks</button>
    <div class="palette"><button id="move">Navigate</button><button id="paint">3D brush</button><button id="erase">Eraser</button></div>
    <label>Active segment<select translate="no"></select></label>
    <div class="palette"><button id="add">Add label</button><button id="rename">Rename</button></div>
    <div id="editor" hidden><label>Label<input type="text" maxlength="48" id="segmentName"></label>
    <div class="palette"><button id="applyName">Apply</button><button id="cancelName">Cancel</button></div></div>
    <label>Brush radius <output id="unit"></output><input id="size" type="range" min="1" max="24" value="5"></label>
    <label>Overlay opacity<input id="opacity" type="range" min="0" max="100" value="55"></label>
    <div class="palette"><button id="undo">Undo</button><button id="redo">Redo</button><button id="reset">Center</button></div>
    <label>Window width<input type="number" min="1" id="width"></label><label>Window level<input type="number" id="level"></label>
    <p id="location"></p><p id="info"></p>
    <p>Scroll to step through a plane. Drag to move the crosshair or paint. Painting replaces other labels. Erasing affects the active label only.</p>
    <button class="primary" id="save">Save changes</button><output id="saved"></output>
    </div></div>`
  document.body.append(dialog)
  const $=s=>dialog.querySelector(s),message=$('[role=status]')
  let slice=start,saving=false
  $('#back').onclick=()=>dialog.close()
  dialog.oncancel=e=>{if(saving)e.preventDefault()}
  dialog.onclose=()=>{dialog.remove();onReturn(slice)}
  dialog.showModal()
  try{
    const grid=gridFor(task.frames,task.ordering)
    const {dims:[w,h,d],step,count,span,calibrated,oriented}=grid
    const sources=[]
    const values=new Float32Array(grid.length),mask=unpack(grid,initial)
    let low=Infinity,high=-Infinity,inverse=false,windowing,last=0
    for(let z=0;z<d;z++){
      message.textContent=tr('Building volume')+' · '+(z+1)+' / '+d
      const f=await load(z)
      if(!dialog.open)return
      if(f.width!==w||f.height!==h)throw Error('Inconsistent image dimensions.')
      sources.push(sourceFrame(f))
      values.set(f.values,z*w*h)
      low=Math.min(low,f.lo);high=Math.max(high,f.hi)
      if(z===Math.floor(d/2)){
        inverse=f.inverse
        if(f.ww>=1&&Number.isFinite(f.center))windowing=f.window
      }
      if(performance.now()-last>40){await new Promise(resolve=>setTimeout(resolve,0));last=performance.now()}
      if(!dialog.open)return
    }
    const labels=initial?[...initial.labels]:[tr('Region')]
    const undo=[],redo=[],select=$('select'),size=$('#size'),opacity=$('#opacity')
    let mode='move',cursor=grid.patient([(w-1)/2,(h-1)/2,start]),drag,changes,raf
    let yaw=.38,pitch=.32,segments=initial?.slices||[]
    const views=[...dialog.querySelectorAll('.plane:not(.surface)')].map((el,i)=>{
      const p=planes[i],slider=el.querySelector('input'),canvas=el.querySelector('canvas')
      const title=oriented?p.name:['Stack XY','Stack XZ','Stack YZ'][i]
      el.querySelector('b').textContent=tr(title)
      slider.setAttribute('aria-label',tr(title));slider.max=count[p.n]-1
      const factor=512/Math.max(span[p.u],span[p.v])
      canvas.width=Math.max(1,Math.round(span[p.u]*factor))
      canvas.height=Math.max(1,Math.round(span[p.v]*factor))
      canvas.style.setProperty('--ratio',canvas.width/canvas.height)
      return {el,p,slider,canvas,ctx:canvas.getContext('2d')}
    })
    message.textContent=''
    $('.mprBody').hidden=false
    $('#info').textContent=oriented?tr('Patient orientation · LPS'):tr('Stack coordinates only. Anatomical orientation is unavailable.')
    if(!calibrated)$('#info').textContent+=' '+tr('Spacing incomplete. Proportions are approximate.')
    const [ww,wc]=windowing||[high-low+1,(high+low+1)/2]
    $('#width').value=ww;$('#level').value=wc
    const unit=calibrated?' mm':' '+tr('units')
    const minStep=Math.min(...grid.spacing)
    size.min=minStep/2;size.step=minStep/2;size.max=minStep*24
    size.value=clamp(5,+size.min,+size.max)
    function options(id){
      select.replaceChildren(...labels.map((label,i)=>new Option((i+1)+' · '+label,i+1)))
      select.value=id;select.style.borderLeft='6px solid '+colors[id]
      $('#add').disabled=labels.length>=colors.length-1
    }
    options(1)
    function surface(){
      if(!dialog.open)return
      $('.surface span').hidden=segments.length>0
      preview($('.surface canvas'),grid,segments,yaw,pitch)
    }
    function paint(){
      raf=null
      if(!dialog.open)return
      const pos=grid.voxel(cursor).map(Math.round)
      slice=clamp(pos[2],0,d-1)
      $('#location').textContent=pos.every((v,i)=>v>=0&&v<grid.dims[i])?'X '+(pos[0]+1)+' · Y '+(pos[1]+1)+' · Z '+(pos[2]+1):tr('Outside scan')
      $('#unit').textContent=Number((+size.value).toFixed(2))+unit
      $('#undo').disabled=!undo.length;$('#redo').disabled=!redo.length
      const wl=[Math.max(1,+$('#width').value),+$('#level').value]
      for(const {el,p,slider,canvas,ctx} of views){
        const {width,height}=canvas,{u,v,n,sign}=p
        slider.value=Math.round((cursor[n]+span[n]/2)/step[n]-.5)
        el.querySelector('small').textContent=(+slider.value+1)+' / '+count[n]
        const image=ctx.createImageData(width,height)
        reslice(grid,values,mask,p,cursor,image,wl,inverse,+opacity.value/100)
        ctx.putImageData(image,0,0)
        const x=width*(.5+cursor[u]/span[u]),y=height*(.5+sign*cursor[v]/span[v])
        ctx.lineWidth=width/Math.max(canvas.clientWidth,1)
        const hues=['#ff8f92','#58e6c6','#8ebeff']
        ctx.strokeStyle=hues[u];ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,height);ctx.stroke()
        ctx.strokeStyle=hues[v];ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke()
        if(mode!=='move'){
          ctx.strokeStyle=mode==='erase'?'white':colors[select.value]
          ctx.beginPath();ctx.arc(x,y,+size.value*width/span[u],0,2*Math.PI);ctx.stroke()
        }
        if(oriented){
          const font=Math.max(1,12*ctx.lineWidth)
          ctx.font='bold '+font+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
          ctx.fillStyle='white';ctx.shadowColor='black';ctx.shadowBlur=2
          const [l,r,t,b]=p.edges
          ctx.fillText(l,font,height/2);ctx.fillText(r,width-font,height/2)
          ctx.fillText(t,width/2,font);ctx.fillText(b,width/2,height-font);ctx.shadowBlur=0
        }
      }
    }
    const draw=()=>{raf??=requestAnimationFrame(paint)}
    function changed(){
      const packed=pack(grid,mask,labels)
      segments=packed.slices
      onChange(packed)
      $('#saved').textContent=tr('Unsaved changes')
      draw();surface()
    }
    dialog.oncancel=e=>{if(saving)e.preventDefault();else finish()}
    function finish(){
      if(!drag)return
      drag=null
      if(changes?.size){
        undo.push(changes);redo.length=0
        let entries=0
        for(let i=undo.length-1;i>=0;i--){
          entries+=undo[i].size
          if(entries>1500000&&i<undo.length-1){undo.splice(0,i+1);break}
        }
        changed()
      }
      changes=null
    }
    for(const {p,canvas,slider} of views){
      const {u,v,n,sign}=p
      const next=()=>{cursor[n]=(+slider.value+.5)*step[n]-span[n]/2;draw()}
      slider.oninput=next
      canvas.onwheel=e=>{
        e.preventDefault()
        if(drag||saving)return
        slider.value=+slider.value+Math.sign(e.deltaY);next()
      }
      function move(e){
        if(drag?.canvas!==canvas||drag.id!==e.pointerId)return
        const rect=canvas.getBoundingClientRect(),prior=cursor.slice()
        cursor[u]=span[u]*(clamp((e.clientX-rect.left)/rect.width,0,1)-.5)
        cursor[v]=span[v]*sign*(clamp((e.clientY-rect.top)/rect.height,0,1)-.5)
        if(mode!=='move'){
          stroke(grid,mask,changes,drag.started?prior:cursor,cursor,+size.value,+select.value,mode==='erase')
          drag.started=true
        }
        draw()
      }
      canvas.onpointerdown=e=>{
        if(drag||saving||!editor.hidden||e.button!==0)return
        canvas.setPointerCapture(e.pointerId)
        drag={canvas,id:e.pointerId};changes=new Map();move(e)
      }
      canvas.onpointermove=move
      canvas.onpointerup=e=>{if(drag?.id===e.pointerId){move(e);finish()}}
      canvas.onlostpointercapture=finish
    }
    const surfaceCanvas=$('.surface canvas')
    let rotation,rotating
    surfaceCanvas.onpointerdown=e=>{
      surfaceCanvas.setPointerCapture(e.pointerId);rotation={x:e.clientX,y:e.clientY,yaw,pitch}
    }
    surfaceCanvas.onpointermove=e=>{
      if(!rotation)return
      yaw=rotation.yaw+.015*(e.clientX-rotation.x);pitch=rotation.pitch+.015*(e.clientY-rotation.y)
      rotating??=requestAnimationFrame(()=>{rotating=null;surface()})
    }
    surfaceCanvas.onlostpointercapture=()=>{rotation=null}
    const tools=['move','paint','erase']
    for(const id of tools)$('#'+id).onclick=()=>{
      mode=id
      for(const key of tools)$('#'+key).classList.toggle('chosen',key===mode)
      draw()
    }
    $('#move').click()
    select.onchange=()=>{options(+select.value);draw()}
    $('#exchange').onclick=()=>{
      finish()
      exchange(sources,task.id,mask,labels,result=>{
        mask.set(result.mask)
        labels.splice(0,labels.length,...result.labels)
        undo.length=redo.length=0
        options(1);changed()
      })
    }
    let editing
    const editor=$('#editor'),nameField=$('#segmentName')
    function closeEditor(){
      editor.hidden=true;$('#exchange').disabled=false;select.disabled=false;$('#save').disabled=false
      $('#rename').disabled=false;$('#add').disabled=labels.length>=colors.length-1
    }
    for(const id of ['add','rename'])$('#'+id).onclick=()=>{
      editing=id==='add'?labels.length:+select.value-1
      editor.hidden=false;$('#exchange').disabled=true;select.disabled=true;$('#save').disabled=true
      $('#add').disabled=$('#rename').disabled=true
      nameField.value=labels[editing]||'';nameField.focus();nameField.select()
    }
    $('#cancelName').onclick=closeEditor
    $('#applyName').onclick=()=>{
      const label=nameField.value.trim()
      if(!label){nameField.focus();return}
      labels[editing]=label;options(editing+1);closeEditor();changed()
    }
    nameField.onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();$('#applyName').click()}
      if(e.key==='Escape'){e.preventDefault();closeEditor()}
    }
    $('#undo').onclick=()=>{if(undo.length){const m=undo.pop();swap(mask,m);redo.push(m);changed()}}
    $('#redo').onclick=()=>{if(redo.length){const m=redo.pop();swap(mask,m);undo.push(m);changed()}}
    $('#reset').onclick=()=>{cursor=[0,0,0];draw()}
    for(const el of [size,opacity,$('#width'),$('#level')])el.oninput=draw
    $('#save').onclick=async()=>{
      finish()
      saving=true;$('.mprBody').inert=true;$('#back').disabled=true
      try{await save();$('#saved').textContent=tr('Saved')}
      catch(e){$('#saved').textContent=e.message}
      finally{saving=false;$('.mprBody').inert=false;$('#back').disabled=false}
    }
    paint();surface()
  }catch(e){message.textContent=tr(e.message||'Unable to render this volume.')}
}
