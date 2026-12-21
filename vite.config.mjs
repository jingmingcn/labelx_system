import {labelImage} from './ai.mjs'
function install(server){
  server.middlewares.use('/api',(req,res)=>{
    labelImage(req,res).catch(()=>{
      if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'})
      res.end(JSON.stringify({error:'Unable to access server storage.'}))
    })
  })
}
export default {plugins:[{name:'voxel-ai',configureServer:install,configurePreviewServer:install}]}
