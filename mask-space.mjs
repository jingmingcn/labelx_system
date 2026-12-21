export const mismatch='Mask geometry does not match this series.'
export const missing='Mask exchange requires original DICOM positions, orientation and pixel spacing.'
export const tooMany='A mask can contain up to eight non-overlapping labels.'
export function check(test,message=mismatch){if(!test)throw Error(message)}
export const same=(a,b,tol=.001)=>a?.length===b.length&&b.every((v,i)=>Number.isFinite(a[i])&&Math.abs(a[i]-v)<=tol)
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
export const subtract=(a,b)=>a.map((v,i)=>v-b[i])

// Only retain the geometry and identifiers needed for a derived object.
export function sourceFrame(f){
  const {width,height,spacing,orientation,xyz,thickness,uid,sopClass,frameOfReference,studyUID,seriesUID,frameNumber,frameCount}=f
  return {width,height,spacing,orientation,xyz,thickness,uid,sopClass,frameOfReference,studyUID,seriesUID,frameNumber,frameCount}
}
export function maskSpace(frames){
  const f=frames[0],d=frames.length
  check(d>1&&f.spacing?.length===2&&f.spacing.every(v=>Number.isFinite(v)&&v>0)&&
    f.orientation?.length===6&&f.xyz?.length===3,missing)
  const origin=f.xyz,axes=[f.orientation.slice(0,3),f.orientation.slice(3)]
  const [a,b,c]=axes[0],[x,y,z]=axes[1]
  axes.push([b*z-c*y,c*x-a*z,a*y-b*x])
  check(axes.every(v=>Math.abs(dot(v,v)-1)<.0001)&&Math.abs(dot(axes[0],axes[1]))<.0001,missing)
  check(frames.every(s=>s.width===f.width&&s.height===f.height&&s.xyz?.length===3&&s.xyz.every(Number.isFinite)&&
    same(s.spacing,f.spacing,.00001)&&same(s.orientation,f.orientation,.00001)&&s.frameOfReference===f.frameOfReference),missing)
  const dz=dot(subtract(frames.at(-1).xyz,origin),axes[2])/(d-1)
  check(dz>0&&frames.every((s,i)=>same(s.xyz,origin.map((v,j)=>v+i*dz*axes[2][j]),Math.min(.01,dz/10))),missing)
  const dims=[f.width,f.height,d],spacing=[f.spacing[1],f.spacing[0],dz]
  return {frames,origin,axes,dims,spacing,length:f.width*f.height*d}
}
