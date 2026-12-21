import {project} from './volume.mjs'
let volume
self.onmessage=({data})=>{
  if(data.volume)volume=data.volume
  const pixels=project(volume,data.settings)
  self.postMessage({pixels,size:data.settings.size},[pixels.buffer])
}
