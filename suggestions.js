import {api,description} from './provider.js'
export function setupAI(dialog, img, task, marks, draw) {
  const panel=dialog.querySelector('#ai')
  const find=s=>panel.querySelector(s)
  const message=find('output')
  const run=find('#generate')
  let config
  run.disabled=true
  api('provider').then(data=>{
    config=data
    find('#destination').textContent=description(data)
    run.disabled=!data.configured
  }).catch(()=>find('#destination').textContent='Local provider service unavailable.')
  const target=find('#target')
  target.value=task.name
  let pending=[], controller
  let generation=0
  function review(){
    const list=find('#suggestions')
    list.replaceChildren()
    pending.forEach((mark,index)=>{
      const row=document.createElement('div')
      row.append('AI '+(index+1)+' · '+mark.label)
      for(const action of ['Accept','Reject']){
        const button=document.createElement('button')
        button.type='button'
        button.textContent=action
        button.onclick=()=>{
          if(action==='Accept')marks.push(mark)
          pending.splice(index,1)
          review()
        }
        row.append(button)
      }
      list.append(row)
    })
    message.textContent=pending.length?'Review each box. Saving discards pending suggestions.':'No pending suggestions.'
    run.disabled=!!pending.length
    draw(pending)
  }
  run.onclick=async()=>{
    if(controller){controller.abort();return}
    const {model,revision}=config
    if(!target.value.trim()){
      message.textContent='Enter a labeling target.';return
    }
    if(!find('#consent').checked){message.textContent='Confirm permission before sending.';return}
    const token=++generation
    controller=new AbortController()
    run.textContent='Cancel request'
    message.textContent='Waiting for provider…'
    try{
      const canvas=document.createElement('canvas')
      const ratio=Math.min(1,1536/Math.max(img.width,img.height))
      canvas.width=Math.max(1,Math.round(img.width*ratio))
      canvas.height=Math.max(1,Math.round(img.height*ratio))
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
      const response=await fetch('/api/label',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({revision,prompt:target.value.trim(),image:canvas.toDataURL('image/jpeg',.9).split(',')[1]})})
      const data=await response.json()
      if(token!==generation||!panel.isConnected||!dialog.open)return
      if(!response.ok){message.textContent=data.error;return}
      pending=data.boxes.map(({label,box})=>{
        const [y,x,bottom,right]=box.map((n,i)=>Math.round(n*(i%2?img.width:img.height)/1000))
        return {label,x,y,w:right-x,h:bottom-y,source:model}
      }).filter(m=>m.w&&m.h)
      review()
      if(!pending.length)message.textContent='No regions suggested. Try a more specific target.'
    }catch(err){if(token!==generation)return;message.textContent=err.name==='AbortError'?'Request canceled.':'Request failed. Check that the local server is running.'}
    finally{if(token!==generation)return;controller=null;run.textContent='Generate suggestions';find('#consent').checked=false}
  }
  return ()=>{
    generation++;controller?.abort();controller=null;pending=[]
    find('#suggestions').replaceChildren();find('#consent').checked=false
    message.textContent='';run.textContent='Generate suggestions';run.disabled=!config?.configured
  }
}
