const fs=require('fs'); const path=require('path'); process.chdir(__dirname);
let h=fs.readFileSync('app.html','utf8');
const peer=fs.readFileSync(require.resolve('peerjs/dist/peerjs.min.js'),'utf8').replace(/\/\/# sourceMappingURL=.*$/m,'');
const map=fs.readFileSync('map.json','utf8').replace(/</g,'\\u003c');
const eng=fs.readFileSync('engine.js','utf8');
h=h.replace('<script src="https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"></script>',()=>'<script>'+peer+'</script>');
h=h.replace('__MAP__',()=>map).replace('__ENGINE__',()=>eng);
fs.writeFileSync(path.join(__dirname,'..','index.html'),h); console.log('bytes',h.length);
