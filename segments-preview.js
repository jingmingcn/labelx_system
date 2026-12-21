import {rgb} from './mpr.mjs'

// Project occupied voxels onto an orthographic depth buffer in patient space.
// Sample dense runs at subpixel intervals; preserve even isolated single voxels.
export function preview(canvas,grid,slices,yaw,pitch){
  const {dims:[w,h],spacing,axes}=grid
  const ctx=canvas.getContext('2d'),size=canvas.width
  const image=ctx.createImageData(size,size),depth=new Float32Array(size*size).fill(-Infinity)
  const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch)
  if(!slices.length){ctx.clearRect(0,0,size,size);return}
  const min=[w,h,slices[0].z],max=[0,0,slices.at(-1).z]
  for(const {runs} of slices)for(let j=0;j<runs.length;j+=3){
    const start=runs[j],end=start+runs[j+1]-1
    const row=Math.floor(start/w),last=Math.floor(end/w)
    min[0]=Math.min(min[0],row===last?start%w:0)
    max[0]=Math.max(max[0],row===last?end%w:w-1)
    min[1]=Math.min(min[1],row);max[1]=Math.max(max[1],last)
  }
  const center=min.map((v,i)=>(max[i]+v)/2)
  const span=min.map((v,i)=>(max[i]-v+1)*spacing[i])
  const scale=.9*size/Math.hypot(...span)
  const basis=axes.map(([x,y,z],i)=>{
    const k=spacing[i]*scale,forward=x*sy+y*cy
    return [(cy*x-sy*y)*k,(forward*sp-z*cp)*k,(-forward*cp-z*sp)*k]
  })
  const radii=[0,1].map(i=>Math.max(.55,basis.reduce((sum,b)=>sum+Math.abs(b[i]),0)/2))
  const jump=Math.max(1,Math.floor(.7/(spacing[0]*scale)))
  for(const {z,runs} of slices){
    for(let j=0;j<runs.length;j+=3){
      const end=runs[j]+runs[j+1],color=rgb[runs[j+2]]
      for(let i=runs[j];i<end;){
        const x=(i%w)-center[0],y=Math.floor(i/w)-center[1],zz=z-center[2]
        const px=size/2+x*basis[0][0]+y*basis[1][0]+zz*basis[2][0]
        const py=size/2+x*basis[0][1]+y*basis[1][1]+zz*basis[2][1]
        const t=x*basis[0][2]+y*basis[1][2]+zz*basis[2][2]
        for(let v=Math.ceil(py-radii[1]);v<=py+radii[1];v++)for(let u=Math.ceil(px-radii[0]);u<=px+radii[0];u++){
          if(u<0||v<0||u>=size||v>=size)continue
          const p=v*size+u
          if(depth[p]>=t)continue
          depth[p]=t
          for(let k=0;k<3;k++)image.data[p*4+k]=color[k]
          image.data[p*4+3]=255
        }
        i+=Math.min(jump,w-i%w)
      }
    }
  }
  for(let i=0;i<depth.length;i++){
    if(!Number.isFinite(depth[i]))continue
    const dx=Number.isFinite(depth[i-2])?depth[i]-depth[i-2]:0,dy=Number.isFinite(depth[i-2*size])?depth[i]-depth[i-2*size]:0
    const light=Math.max(.3,Math.min(1,.76+depth[i]/size+(dx+dy)/Math.hypot(4,dx,dy)*.22))
    for(let k=0;k<3;k++)image.data[i*4+k]*=light
  }
  ctx.putImageData(image,0,0)
}
