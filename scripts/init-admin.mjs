import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {initializeAdmin} from '../accounts.mjs'
import {configDir} from '../settings.mjs'

const interactive=process.stdin.isTTY&&process.stdout.isTTY
try{
  const password=interactive?randomBytes(24).toString('base64url'):readFileSync(0,'utf8').replace(/\r?\n$/,'')
  initializeAdmin(configDir,password)
  console.log('Created user admin. Change the password from the profile menu after signing in.')
  if(interactive)console.log('Initial password (shown once): '+password)
}catch(err){
  console.error(err.code==='EEXIST'?'Accounts already exist. No changes made.':err.message)
  process.exitCode=1
}
