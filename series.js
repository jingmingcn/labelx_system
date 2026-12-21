import {api} from './provider.js'
import {upload} from './storage.js'
import {readFrame,orderSeries,renderPixels} from './imaging.mjs'

export async function createSeries(props,files,progress){
  if(!files.length||files.length>10000)throw Error('Select between 1 and 10,000 slices from one series.')
  const frames=[]
  for(const file of files){
    progress.textContent='Checking slice '+(frames.length+1)+' / '+files.length
    frames.push({...await readFrame(file),file})
  }
  const ordering=orderSeries(frames)
  const {studyUID,seriesUID,modality}=frames[0]
  if(modality&&['CT','MR','DX','CR'].includes(modality)&&props.mod!==({CT:0,MR:1,DX:2,CR:2}[modality]))
    throw Error('The selected modality does not match the DICOM series ('+modality+').')
  const middle=await readFrame(frames[Math.floor(frames.length/2)].file,true)
  const full=document.createElement('canvas'),thumb=document.createElement('canvas')
  renderPixels(middle,full,middle.window)
  thumb.width=thumb.height=88
  thumb.getContext('2d').drawImage(full,0,0,88,88)
  const batch=crypto.randomUUID()
  try{
    for(const [idx,f] of frames.entries()){
      progress.textContent='Uploading '+(idx+1)+' / '+frames.length+' · '+ordering
      const {width,height,uid,instance,position,spacing}=f
      await upload({batch,idx,width,height,uid,instance,position,spacing},f.file,false,'slice')
    }
    return await api('tasks/commit',{...props,batch,count:frames.length,ordering,studyUID,seriesUID,preview:thumb.toDataURL('image/jpeg')})
  }catch(error){
    await api('tasks/cancel',{batch}).catch(()=>{})
    throw error
  }
}
