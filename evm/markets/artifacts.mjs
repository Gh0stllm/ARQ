import {factory,market,funded} from './compile.mjs'
import {fileURLToPath} from 'node:url'
const here=fileURLToPath(new URL('.',import.meta.url))
export const artifacts={name:'contracts',setup(b){
 b.onResolve({filter:/^\.\.?\/compile\.mjs$/},()=>({path:'contracts',namespace:'artifact'}))
 b.onLoad({filter:/.*/,namespace:'artifact'},()=>({resolveDir:here,contents:"import {Interface} from 'ethers';"+
  Object.entries({factory,market,funded}).map(([name,c])=>'export const '+name+'={abi:new Interface('+c.abi.formatJson()+'),hash:"'+c.hash+'",code:"'+c.code+'"};').join('')}))
}}
