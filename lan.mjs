import {networkInterfaces} from 'node:os'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {BlockList,isIPv4} from 'node:net'
import {X509Certificate} from 'node:crypto'
import {configDir} from './settings.mjs'

export function lanConfig(){
  const dir=join(configDir,'https')
  const [ip,name]=readFileSync(join(dir,'hosts'),'utf8').trim().split('\n')
  if(!isIPv4(ip)||! /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))
    throw Error('A private LAN address is required.')
  const iface=networkInterfaces().en0?.find(i=>i.address===ip&&!i.internal)
  if(!iface?.cidr)throw Error('The configured Voxel address is no longer on en0. Check the LAN configuration.')
  const prefix=Number(iface.cidr.split('/')[1])
  const network=ip.split('.').map((octet,i)=>Number(octet)&Number(iface.netmask.split('.')[i])).join('.')
  const allowed=new BlockList()
  allowed.addSubnet(network,prefix)
  const cert=readFileSync(join(dir,'server.crt'))
  const x509=new X509Certificate(cert)
  if(!x509.checkIP(ip)||!x509.checkHost(name)||Date.now()>=Date.parse(x509.validTo))throw Error('Rotate the Voxel LAN certificate.')
  const port=8443
  const hosts=[ip,name].map(host=>host+':'+port)
  return {ip,port,hosts,cert,key:readFileSync(join(dir,'server.key')),allowed}
}
