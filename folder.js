import {scanFolder,seriesKey} from './folder.mjs'
import {importGroup} from './series.js'
import {tr} from './language.js'

export function folderDialog({dlg,modal,esc,fields,tasks,users,refresh}){
  modal('Import DICOM folder',`<p>Select a de-identified folder. Voxel reads subfolders locally and uploads the selected series with original metadata and pixels.</p>
    <label>DICOM folder<input type="file" name="folder" webkitdirectory multiple required></label>
    <div class="grid">${fields}</div>
    <p class="folder-status" role="status"></p>
    <div class="folder-list"></div><p class="folder-detail" role="status"></p>`,'Import selected')
  dlg.className='series-form folder-import'
  const form=dlg.querySelector('form'),input=form.elements.folder,project=form.elements.project
  const status=form.querySelector('.folder-status'),detail=form.querySelector('.folder-detail')
  const list=form.querySelector('.folder-list'),submit=form.querySelector('.primary')
  const active=()=>form.isConnected&&dlg.open
  let series=[],issues=new Map(),ticket=0,busy=false
  submit.disabled=true
  dlg.addEventListener('close',()=>{ticket++;series=[]},{once:true})
  function preview(){
    const known=new Set(tasks.filter(t=>t.project===+project.value&&t.seriesUID).map(t=>seriesKey({...t,patientID:t.patient})))
    const patients=new Set(),studies=new Set()
    let html=''
    for(const [reason,count] of issues)html+='<p>'+count+' × '+esc(tr(reason))+'</p>'
    for(const [index,g] of series.entries()){
      const key=JSON.stringify([g.patient,g.study])
      if(!patients.has(g.patient)){
        patients.add(g.patient)
        html+=`<h3 translate="no">${esc(g.patient)}</h3>`
      }
      if(!studies.has(key)){
        studies.add(key)
        html+=`<div class="folder-study">${tr('Study UID')} · <span translate="no">${esc(g.study)} ${g.examDate}</span></div>`
      }
      const reason=g.error||(known.has(g.key)?'Series already imported':'')
      html+=`<label class="folder-row"><input type="checkbox" value="${index}" ${reason?'disabled':'checked'}>
        <span><b translate="no">${esc(g.name)}</b><small>${tr('Series UID')} · ${esc(g.seriesUID)}</small>
        ${reason?esc(tr(reason)):esc(tr(g.warning||''))}</span>
        ${reason?'':`<span>${g.frames.length} · ${g.volume?'3D':'2D'}</span>`}</label>`
    }
    list.innerHTML=html
    status.textContent=[tr('Patients')+' '+patients.size,tr('Exams')+' '+studies.size,tr('Series')+' '+series.length,
      tr('Skipped files')+' '+[...issues.values()].reduce((n,v)=>n+v,0)].join(' · ')
    list.onchange()
  }
  list.onchange=()=>{submit.disabled=!list.querySelector('input:checked')}
  project.onchange=()=>{if(series.length)preview()}
  input.onchange=async()=>{
    const current=++ticket
    series=[]
    submit.disabled=true
    list.replaceChildren()
    detail.textContent=''
    try{
      const result=await scanFolder([...input.files],(n,total)=>{
        if(!active()||current!==ticket)throw Error('Cancelled')
        status.textContent=tr('Checking folder')+' · '+n+' / '+total
      })
      if(!active()||current!==ticket)return
      series=result.series
      issues=result.issues
      preview()
    }catch(error){if(active()&&current===ticket)status.textContent=error.message}
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(busy||submit.disabled)return
    const selected=[...list.querySelectorAll('input:checked')]
    const defaults={project:+project.value,owner:users[+form.elements.person.value].id,due:form.elements.due.value,state:0,priority:1}
    busy=true
    const block=e=>e.preventDefault()
    dlg.addEventListener('cancel',block)
    for(const el of form.elements)el.disabled=true
    let imported=0,failed=0
    try{
      for(const [index,box] of selected.entries()){
        const g=series[+box.value]
        status.textContent=tr('Importing series')+' '+(index+1)+' / '+selected.length+' · '+g.name
        try{
          await importGroup(g,defaults,detail)
          imported++
          box.closest('label').classList.add('imported')
          box.checked=false
          box.closest('label').querySelector('small').textContent=tr('Imported')
        }catch(error){
          failed++
          box.closest('label').querySelector('small').textContent=tr(error.message)
        }
      }
      status.textContent=tr('Imported')+' '+imported+' · '+tr('Failed')+' '+failed
      detail.textContent=''
      await refresh()
    }catch(error){detail.textContent=error.message}
    finally{
      dlg.removeEventListener('cancel',block)
      for(const el of form.querySelectorAll('button'))el.disabled=false
      form.querySelector('.actions .border').remove()
      submit.textContent=tr('Done')
      form.onsubmit=e=>{e.preventDefault();dlg.close()}
    }
  }
}
