// The renderer uses stack axes. Never infer an anatomical orientation from filenames.
export function geometry(frames,ordering){
  const first=frames[0]
  const invalid=()=>{throw Error('3D requires one spatial stack with uniform spacing. Separate phases, echoes and localizers.')}
  if(frames.length<2||frames.some(f=>f.width!==first.width||f.height!==first.height||
      f.temporal!==first.temporal||f.frameOfReference!==first.frameOfReference))invalid()
  const close=(a,b)=>Math.abs(a-b)<=Math.max(.001,Math.abs(b)*.01)
  for(const f of frames){
    for(const key of ['spacing','orientation']){
      if(!!first[key]!==!!f[key]||first[key]?.some((v,i)=>!close(f[key][i],v)))invalid()
    }
  }
  let dz
  if(frames.every(f=>Number.isFinite(f.position))){
    dz=(frames.at(-1).position-first.position)/(frames.length-1)
    if(!(dz>0))invalid()
    for(let i=1;i<frames.length;i++){
      const a=frames[i-1],b=frames[i]
      if(!close(b.position-a.position,dz))invalid()
      // A simple orthogonal volume cannot represent a sheared acquisition.
      if(a.xyz&&b.xyz&&Math.hypot(...b.xyz.map((v,j)=>v-a.xyz[j]))>dz*1.0001+.0001)invalid()
    }
  }else{
    if(frames.some(f=>f.position!=null))invalid()
    if(first.step&&frames.every(f=>close(f.step,first.step)))dz=Math.abs(first.step)
    else if(ordering==='Frame order'||frames.some(f=>f.step))invalid()
  }
  const [sy,sx]=first.spacing||[1,1]
  const {width,height}=first
  return {extent:[width*sx,height*sy,frames.length*(dz||sx)],calibrated:!!(first.spacing&&dz),
    dims:[width,height,frames.length].map(n=>Math.min(n,256))}
}

export function samplePlane(volume,dims,z,frame){
  const [w,h]=dims
  let i=z*w*h
  for(let y=0;y<h;y++){
    const row=Math.floor((y+.5)*frame.height/h)*frame.width
    for(let x=0;x<w;x++)volume[i++]=frame.values[row+Math.floor((x+.5)*frame.width/w)]
  }
}

// Build the same bounded preview from local DICOM files or stored series.
export async function buildVolume(frames,ordering,load,progress=()=>{}){
  const {dims,extent,calibrated}=geometry(frames,ordering)
  const data=new Float32Array(dims[0]*dims[1]*dims[2])
  let low=Infinity,high=-Infinity,hu=true,last=0
  for(let z=0;z<dims[2];z++){
    if(progress(z+1,dims[2])===false)return
    const i=Math.round(z*(frames.length-1)/(dims[2]-1))
    const frame=await load(i)
    if(frame.width!==frames[0].width||frame.height!==frames[0].height)throw Error('Inconsistent image dimensions.')
    samplePlane(data,dims,z,frame)
    low=Math.min(low,frame.lo);high=Math.max(high,frame.hi);hu=hu&&frame.hu
    if(performance.now()-last>35){await new Promise(resolve=>setTimeout(resolve,0));last=performance.now()}
  }
  if(hu){low=-1000;high=1600}
  return {data,dims,extent,calibrated,low,high,hu}
}

// Orthographic, front-to-back ray casting through a physical bounding box.
// The worker uses nearest neighbours while dragging and trilinear samples at rest.
export function project({data,dims,extent},{yaw,pitch,zoom,cut,threshold,opacity,mode,low,high,size,fast}){
  const [w,h,d]=dims,stride=w*h,rgba=new Uint8ClampedArray(size*size*4)
  const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch)
  const diagonal=Math.hypot(...extent),scale=diagonal/zoom
  const factors=dims.map((n,i)=>n/extent[i])
  const [dx,dy,dz]=[sy*cp,-sp,cy*cp].map((v,i)=>(Math.abs(v)<1e-9?1e-9:v)*factors[i])
  const step=(fast?1.65:.8)/Math.hypot(dx,dy,dz)
  const zMin=cut*(d-1),range=Math.max(high-low,.0001)
  const light=opacity*step/Math.max(...extent)
  for(let y=0,i=0;y<size;y++){
    const v=((y+.5)/size-.5)*scale
    for(let x=0;x<size;x++,i+=4){
      const u=((x+.5)/size-.5)*scale
      const a=(cy*u+sy*sp*v)*factors[0]+w/2,b=cp*v*factors[1]+h/2,c=(-sy*u+cy*sp*v)*factors[2]+d/2
      const x0=-a/dx,x1=(w-a)/dx,y0=-b/dy,y1=(h-b)/dy,z0=(zMin-c)/dz,z1=(d-c)/dz
      const start=Math.max(Math.min(x0,x1),Math.min(y0,y1),Math.min(z0,z1))
      const end=Math.min(Math.max(x0,x1),Math.max(y0,y1),Math.max(z0,z1))
      let value=0,trans=1
      for(let t=start+Math.min(step,end-start)*.5;t<end;t+=step){
        const px=a+t*dx,py=b+t*dy,pz=c+t*dz
        let sample
        if(fast)sample=data[(px|0)+(py|0)*w+(pz|0)*stride]
        else{
          const X=Math.max(0,px-.5),Y=Math.max(0,py-.5),Z=Math.max(0,pz-.5)
          const l=X|0,m=Y|0,n=Z|0,fx=X-l,fy=Y-m,fz=Z-n
          const k=l+m*w+n*stride,r=l<w-1?1:0,s=m<h-1?w:0,j=n<d-1?stride:0
          const a0=data[k]*(1-fx)+data[k+r]*fx,a1=data[k+s]*(1-fx)+data[k+s+r]*fx
          const b0=data[k+j]*(1-fx)+data[k+j+r]*fx,b1=data[k+j+s]*(1-fx)+data[k+j+s+r]*fx
          sample=(a0*(1-fy)+a1*fy)*(1-fz)+(b0*(1-fy)+b1*fy)*fz
        }
        const intensity=Math.min(1,(sample-low)/range)
        if(intensity<=threshold)continue
        if(mode==='mip'){value=Math.max(value,intensity);if(value===1)break}
        else{
          const alpha=Math.min(1,(intensity-threshold)*light)
          const depth=Math.max(.24,.72-t/diagonal)
          value+=trans*alpha*(.22+.78*intensity)*depth
          trans*=1-alpha
          if(trans<.005)break
        }
      }
      const shade=Math.min(1,Math.sqrt(value))
      rgba[i]=255*shade
      rgba[i+1]=255*shade*(mode==='mip'?1:.76+.24*shade)
      rgba[i+2]=255*shade*(mode==='mip'?1:.58+.42*shade)
      rgba[i+3]=255
    }
  }
  return rgba
}
