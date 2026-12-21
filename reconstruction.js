import {geometry,buildVolume} from './volume.mjs'
import {tr} from './language.js'

export async function reconstruct(task,load){
  const dialog=document.createElement('dialog')
  dialog.className='reading reconstruction'
  const slider=(name,title,min,max,value)=>`<label>${title}<input type="range" name="${name}" min="${min}" max="${max}" value="${value}"></label>`
  dialog.innerHTML=`<div class="title"><h2>3D reconstruction</h2><button>Back to slices</button></div>
    <div class="volumeDesk"><div class="volumeStage"><canvas hidden></canvas><output role="status"></output></div>
    <div><p class="volume-case" translate="no"></p><p class="dimensions"></p><p class="calibration"></p>
    <fieldset disabled><label>Projection<select><option value="volume">Volume rendering</option><option value="mip">Maximum intensity</option></select></label>
    ${slider('threshold','Threshold',0,99,20)}${slider('opacity','Opacity',1,160,42)}
    ${slider('cut','Clip stack',0,99,0)}${slider('zoom','Zoom',50,350,120)}
    <div class="palette"><button>Reset view</button></div></fieldset>
    <p>Drag to rotate. Scroll to zoom. Axes follow the source stack.</p>
    <p>Downsampled preview only. Annotate and measure on the original slices.</p></div></div>`
  document.body.append(dialog)
  const $=s=>dialog.querySelector(s),canvas=$('canvas'),status=$('output')
  $('.volume-case').textContent=[task.patient,task.study,task.examDate,task.name,'TSK-'+task.id].filter(Boolean).join(' · ')
  let worker,timeout
  $('.title button').onclick=()=>dialog.close()
  dialog.onclose=()=>{clearTimeout(timeout);worker?.terminate();dialog.remove()}
  dialog.showModal()
  function error(message){status.hidden=false;status.textContent=tr(message);canvas.hidden=true;$('fieldset').disabled=true}
  try{
    const {dims,extent,calibrated}=geometry(task.frames,task.ordering)
    $('.dimensions').textContent=task.width+' × '+task.height+' × '+task.count+' → '+dims.join(' × ')
    $('.calibration').textContent=calibrated?extent.map(n=>n.toFixed(1)).join(' × ')+' mm':tr('Spacing incomplete. Proportions are approximate.')
    const built=await buildVolume(task.frames,task.ordering,load,(n,total)=>{
      status.textContent=tr('Building volume')+' · '+n+' / '+total
      return dialog.open
    })
    if(!built||!dialog.open)return
    const {data,low,high,hu}=built
    const field=name=>$('[name="'+name+'"]')
    let yaw=.55,pitch=-.36,drag,busy=false,queued=null,volume={data,dims,extent}
    const threshold=field('threshold'),mode=$('select'),zoom=field('zoom')
    threshold.value=hu?43:20
    worker=new Worker(new URL('./volume-worker.js',import.meta.url),{type:'module'})
    function render(fast=false){
      if(busy){queued=fast;return}
      busy=true
      const settings={yaw,pitch,zoom:+zoom.value/100,cut:+field('cut').value/100,threshold:+threshold.value/100,
        opacity:+field('opacity').value,mode:mode.value,low,high,size:fast?144:448,fast}
      worker.postMessage({volume,settings},volume?[data.buffer]:[])
      volume=null
    }
    function preview(){
      clearTimeout(timeout)
      render(true)
      timeout=setTimeout(()=>render(),170)
    }
    worker.onerror=()=>error('Unable to render this volume.')
    worker.onmessage=({data:{pixels,size}})=>{
      busy=false
      canvas.width=canvas.height=size
      canvas.getContext('2d').putImageData(new ImageData(pixels,size,size),0,0)
      status.hidden=true;canvas.hidden=false;$('fieldset').disabled=false
      if(queued!==null){const fast=queued;queued=null;render(fast)}
    }
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,yaw,pitch}}
    canvas.onpointermove=e=>{
      if(!drag)return
      yaw=drag.yaw+(e.clientX-drag.x)*.012;pitch=drag.pitch+(e.clientY-drag.y)*.012;preview()
    }
    canvas.onlostpointercapture=()=>{drag=null}
    canvas.onwheel=e=>{e.preventDefault();zoom.value=+zoom.value-10*Math.sign(e.deltaY);preview()}
    $('fieldset').oninput=()=>{field('opacity').disabled=mode.value==='mip';preview()}
    $('fieldset button').onclick=()=>{
      yaw=.55;pitch=-.36;zoom.value=120;field('cut').value=0;threshold.value=hu?43:20;field('opacity').value=42;render()
    }
    render()
  }catch(e){error(e.message||'Unable to render this volume.')}
}
