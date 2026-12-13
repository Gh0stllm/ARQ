const fs=require('node:fs'),path=require('node:path')
const [wallet,legacy,dest]=process.argv.slice(2).map(a=>path.resolve(a))
const modules=path.join(wallet,'node_modules')
const esbuild=require(path.join(modules,'esbuild'))
function bundle(name){
 return esbuild.buildSync({entryPoints:[path.join(__dirname,name+'.js')],nodePaths:[modules],bundle:true,format:'iife',minify:true,write:false,platform:'browser',target:'es2022',alias:{'native-wallet':path.join(wallet,'src/arq-native.mjs')}}).outputFiles[0].text
}
fs.mkdirSync(dest,{recursive:true})
for(const f of ['index.html','assets','style.css','_headers','_redirects'])fs.cpSync(path.join(__dirname,f),path.join(dest,f),{recursive:true})
fs.writeFileSync(path.join(dest,'app.js'),bundle('app'))
fs.cpSync(legacy,path.join(dest,'gl3'),{recursive:true})
for(const name of fs.readdirSync(legacy).filter(f=>/\.(mjs|html|css)$/.test(f))){
 const file=path.join(dest,'gl3',name)
 fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/(["'(])\/(assets\/|wallet\.mjs|vendor\/|fonts\/|public-config\.json)/g,'$1/gl3/$2'))
}
