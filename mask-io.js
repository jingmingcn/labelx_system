import {readSeg,writeSeg} from './dicom-seg.mjs'
import {readNifti,writeNifti,gzip,maskBytes} from './nifti.mjs'
import {check,maskSpace} from './mask-space.mjs'
import {tr} from './language.js'

export function exchange(frames,taskId,mask,labels,apply){
  const dialog=document.createElement('dialog')
  dialog.className='reading maskIO'
  dialog.innerHTML=`<div class="title"><h2>Import / export masks</h2><button id="back">Back to MPR</button></div>
  <p id="geometry"></p><fieldset>
  <legend>Import a 3D mask</legend>
  <label>Choose DICOM SEG, .nii or .nii.gz<input type="file" accept=".dcm,.seg,.nii,.gz,application/dicom,application/gzip"></label>
  <div id="pending" hidden><output id="counts"></output><ol translate="no"></ol>
  <p>Verify the patient and series before replacing. This replaces all 3D labels and clears stroke history. Existing 2D marks stay unchanged. Save changes in MPR to commit.</p>
  <button class="primary" id="replace">Replace 3D labels</button></div></fieldset>
  <fieldset><legend>Export current 3D labels</legend>
  <p>Exports include unsaved edits. DICOM SEG includes source UIDs and segment names. Use de-identified data only.</p>
  <div class="palette"><button data-format="dcm">DICOM SEG</button><button data-format="nii">NIfTI · .nii</button><button data-format="nii.gz">NIfTI · .nii.gz</button></div>
  <a hidden></a></fieldset><output role="alert"></output>`
  document.body.append(dialog)
  const $=s=>dialog.querySelector(s),status=$('[role=alert]'),pending=$('#pending')
  let draft,space
  const link=$('a')
  function release(){if(link.hasAttribute('href'))URL.revokeObjectURL(link.href);link.removeAttribute('href');link.hidden=true}
  $('#back').onclick=()=>dialog.close()
  dialog.onclose=()=>{draft=null;release();dialog.remove()}
  dialog.showModal()
  function disable(value){dialog.querySelectorAll('fieldset').forEach(f=>f.disabled=value)}
  try{
    space=maskSpace(frames)
    $('#geometry').textContent=space.dims.join(' × ')+' · '+space.spacing.map(v=>+v.toFixed(5)).join(' × ')+' mm'
  }catch(e){status.textContent=tr(e.message);disable(true);return}
  async function run(fn){
    disable(true);status.textContent=tr('Processing mask…')
    try{await fn();status.textContent=''}
    catch(e){status.textContent=tr(e.message||'Invalid mask file.')}
    finally{disable(false)}
  }
  $('input').onchange=e=>run(async()=>{
    release();draft=null;pending.hidden=true
    const file=e.target.files[0]
    if(!file)return
    const bytes=await maskBytes(file,space)
    if(!dialog.open)return
    const dicom=bytes.length>=132&&new DataView(bytes.buffer,bytes.byteOffset).getUint32(128)===0x4449434d
    const result=dicom?readSeg(space,bytes):readNifti(space,bytes)
    const counts=result.labels.map(()=>0)
    let runs=0
    for(let j=0;j<result.mask.length;j++){
      const n=result.mask[j]
      if(n){
        counts[n-1]++
        if(n!==result.mask[j-1]||j%(space.dims[0]*space.dims[1])===0)runs++
      }
    }
    check(runs<=1500000,'This mask is too fragmented to save.')
    $('#counts').textContent=(dicom?'DICOM SEG':'NIfTI')+' · '+tr('Aligned to source grid')
    $('ol').replaceChildren(...counts.map((n,i)=>{
      const li=document.createElement('li')
      li.textContent=result.labels[i]+' · '+n.toLocaleString()+' '+tr('voxels')
      return li
    }))
    draft=result;pending.hidden=false
  })
  $('#replace').onclick=()=>{
    if(!draft)return
    apply(draft);dialog.close()
  }
  for(const button of dialog.querySelectorAll('[data-format]'))button.onclick=()=>run(async()=>{
    const format=button.dataset.format
    release()
    let bytes=format==='dcm'?writeSeg(space,mask,labels):writeNifti(space,mask,labels)
    if(format==='nii.gz')bytes=await gzip(bytes)
    if(!dialog.open)return
    link.href=URL.createObjectURL(new Blob([bytes],{type:format==='dcm'?'application/dicom':'application/octet-stream'}))
    link.download='TSK-'+taskId+'-seg.'+format
    link.textContent=tr('Download')+' · '+link.download
    link.hidden=false
    link.click()
  })
}
