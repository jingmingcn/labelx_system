import {geometry} from './volume.mjs'

export const colors=['#000000','#33e6be','#ff8978','#ffce54','#8aa8ff','#e893fc','#f5fbfc','#49cfff','#b0ee5a']
export const rgb=colors.map(color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)))
export const planes=[
  {name:'Axial',u:0,v:1,n:2,sign:1,edges:'RLAP'},
  {name:'Coronal',u:0,v:2,n:1,sign:-1,edges:'RLSI'},
  {name:'Sagittal',u:1,v:2,n:0,sign:-1,edges:'APSI'}
]
export const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=a=>a.map(v=>v/Math.hypot(...a))
const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d]

// The local patient coordinate origin is the centre of the volume. DICOM's
// column-index direction is the first vector, with spacing PixelSpacing[1].
export function gridFor(frames,ordering){
  const {extent,calibrated}=geometry(frames,ordering)
  const {width,height,orientation}=frames[0],dims=[width,height,frames.length]
  const length=width*height*frames.length
  if(length>128*1024*1024)throw Error('MPR supports up to 134,217,728 voxels. Import a smaller spatial stack.')
  const spacing=extent.map((n,i)=>n/dims[i])
  let axes=[[1,0,0],[0,1,0],[0,0,1]]
  const oriented=!!orientation&&ordering==='Image position'&&calibrated
  if(oriented){
    const a=orientation.slice(0,3),b=orientation.slice(3)
    if(Math.abs(dot(a,b))>.001||[a,b].some(v=>Math.abs(dot(v,v)-1)>.001))throw Error('Invalid DICOM orientation.')
    const normal=unit(cross(a,b))
    axes=[unit(a),cross(normal,unit(a)),normal]
  }
  const center=dims.map(n=>(n-1)/2)
  const span=axes.map((_,i)=>axes.reduce((sum,axis,j)=>sum+Math.abs(axis[i])*extent[j],0))
  const pitch=span.map((_,i)=>1/Math.hypot(...axes.map((a,j)=>a[i]/spacing[j])))
  const count=span.map((n,i)=>Math.max(1,Math.round(n/pitch[i])))
  const step=span.map((n,i)=>n/count[i])
  const patient=p=>span.map((_,i)=>axes.reduce((sum,a,j)=>sum+(p[j]-center[j])*spacing[j]*a[i],0))
  const voxel=p=>axes.map((axis,j)=>center[j]+dot(axis,p)/spacing[j])
  return {length,dims,spacing,calibrated,oriented,span,step,count,patient,voxel,axes}
}

export function interpolate(data,[w,h,d],x,y,z){
  const a=clamp(x,0,w-1),b=clamp(y,0,h-1),c=clamp(z,0,d-1)
  const i=a|0,j=b|0,k=c|0,fx=a-i,fy=b-j,fz=c-k
  const start=i+j*w+k*w*h,dx=i===w-1?0:1,dy=j===h-1?0:w,dz=k===d-1?0:w*h
  const p=data[start]*(1-fx)+data[start+dx]*fx,q=data[start+dy]*(1-fx)+data[start+dx+dy]*fx
  const r=data[start+dz]*(1-fx)+data[start+dz+dx]*fx,s=data[start+dz+dy]*(1-fx)+data[start+dz+dx+dy]*fx
  return (p*(1-fy)+q*fy)*(1-fz)+(r*(1-fy)+s*fy)*fz
}

// Sample intensities continuously but never interpolate discrete label IDs.
export function reslice(grid,values,mask,plane,cursor,image,wl,inverse,opacity){
  const {u,v,sign}=plane,{dims,span,voxel}=grid,[w,h,d]=dims
  const {width,height,data}=image,origin=cursor.slice()
  origin[u]=span[u]*(.5/width-.5);origin[v]=sign*span[v]*(.5/height-.5)
  const [x0,y0,z0]=voxel(origin)
  const [ix,iy,iz]=grid.axes.map((a,j)=>a[u]*span[u]/width/grid.spacing[j])
  const [jx,jy,jz]=grid.axes.map((a,j)=>sign*a[v]*span[v]/height/grid.spacing[j])
  const contrast=255/Math.max(.00001,wl[0]-1)
  for(let row=0,t=0;row<height;row++){
    let x=x0+row*jx,y=y0+row*jy,z=z0+row*jz
    for(let col=0;col<width;col++,x+=ix,y+=iy,z+=iz,t+=4){
      data[t+3]=255
      if(x<-.5||x>=w-.5||y<-.5||y>=h-.5||z<-.5||z>=d-.5)continue
      const value=interpolate(values,dims,x,y,z)
      let gray=clamp((value-wl[1]+.5)*contrast+127.5,0,255)
      if(inverse)gray=255-gray
      const label=mask[Math.round(x)+w*(Math.round(y)+h*Math.round(z))]
      if(!label)data[t]=data[t+1]=data[t+2]=gray
      else for(let k=0;k<3;k++)data[t+k]=gray*(1-opacity)+rgb[label][k]*opacity
    }
  }
}

export function unpack(grid,segmentation){
  const data=new Uint8Array(grid.length),stride=grid.dims[0]*grid.dims[1]
  for(const {z,runs} of segmentation?.slices||[]){
    for(let j=0;j<runs.length;j+=3){
      const i=z*stride+runs[j]
      data.fill(runs[j+2],i,i+runs[j+1])
    }
  }
  return data
}
export function pack(grid,data,labels){
  const slices=[],stride=grid.dims[0]*grid.dims[1]
  for(let z=0;z<grid.dims[2];z++){
    const base=z*stride,runs=[]
    for(let i=0;i<stride;){
      const start=i,id=data[base+i++]
      if(!id)continue
      while(i<stride&&data[base+i]===id)i++
      runs.push(start,i-start,id)
    }
    if(runs.length)slices.push({z,runs})
  }
  return {labels:[...labels],slices}
}

// A stroke is a capsule in physical space. Its radius stays constant across
// anisotropic slices and interpolation fills the space between pointer events.
export function stroke(grid,mask,changes,from,to,radius,id,erase){
  const {dims,spacing}=grid,[w,h]=dims
  const a=grid.voxel(from),b=grid.voxel(to)
  const delta=b.map((v,i)=>(v-a[i])*spacing[i]),len=dot(delta,delta)
  const lo=a.map((v,i)=>Math.max(0,Math.ceil(Math.min(v,b[i])-radius/spacing[i])))
  const hi=a.map((v,i)=>Math.min(dims[i]-1,Math.floor(Math.max(v,b[i])+radius/spacing[i])))
  for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){
    const i=x+w*(y+h*z),prior=mask[i]
    if(erase?prior!==id:prior===id)continue
    const px=(x-a[0])*spacing[0],py=(y-a[1])*spacing[1],pz=(z-a[2])*spacing[2]
    const t=len?clamp((px*delta[0]+py*delta[1]+pz*delta[2])/len,0,1):0
    if((px-t*delta[0])**2+(py-t*delta[1])**2+(pz-t*delta[2])**2>radius*radius)continue
    if(!changes.has(i))changes.set(i,prior)
    mask[i]=erase?0:id
  }
}
export function swap(mask,changes){
  for(const [index,prior] of changes){
    changes.set(index,mask[index])
    mask[index]=prior
  }
}
