const dns=require('node:dns').promises,net=require('node:net');
function privateIP(ip){if(net.isIP(ip)===4){const p=ip.split('.').map(Number);return p[0]===10||p[0]===127||p[0]===0||(p[0]===169&&p[1]===254)||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168)||p[0]>=224}const s=ip.toLowerCase();return net.isIP(ip)===6&&(s==='::'||s==='::1'||s.startsWith('fc')||s.startsWith('fd')||s.startsWith('fe80:')||s.startsWith('::ffff:127.'))}
async function safeURL(value){let u;try{u=new URL(value)}catch{throw Error('Enter a valid webpage URL.')}if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Only public http or https URLs are supported.');const h=u.hostname.replace(/^\[|\]$/g,'').toLowerCase();if(h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local'))throw Error('Private network addresses are not allowed.');if(net.isIP(h)){if(privateIP(h))throw Error('Private network addresses are not allowed.')}else{let a;try{a=await dns.lookup(h,{all:true})}catch{throw Error('Could not resolve that website.')}if(!a.length||a.some(x=>privateIP(x.address)))throw Error('That website does not resolve to a permitted public address.')}return u}
function dec(s){return String(s||'').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n))}
function txt(s){return dec(String(s).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')).trim()}
function label(t,names){for(const n of names){const m=t.match(new RegExp('(?:^|\\b)'+n+'\\s*[:：\\-]\\s*([^|;\\n]{2,100})','i'));if(m)return m[1].trim()}return ''}
function extract(html,url){
 const t=txt(html),h1=(html.match(/<h1\\b[^>]*>([\\s\\S]*?)<\\/h1>/i)||html.match(/<title\\b[^>]*>([\\s\\S]*?)<\\/title>/i)||[])[1]||'';
 let name=txt(h1).split(/\\s+[|–—-]\\s+/)[0].replace(/\\b(pedigree|dog pedigree|family tree)\\b/ig,'').trim();
 let breed=label(t,['breed']),sire=label(t,['sire','father']),dam=label(t,['dam','mother']);
 const ancestors=[],seen=new Set();
 function add(n,role,g,slot){n=String(n||'').trim().replace(/\\s+/g,' ');const k=n.toLowerCase()+role;if(n.length>1&&n.length<101&&!seen.has(k)){seen.add(k);ancestors.push({name:n,role,generation:g,slot})}}
 if(sire)add(sire,'Sire',1,'sire');
 if(dam)add(dam,'Dam',1,'dam');
 const patterns=[
  [/\\b(?:sire(?:'s|s)\\s+(?:sire|father)|paternal grandfather|paternal grandsire)\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal grandsire',2,'sire_sire'],
  [/\\b(?:sire(?:'s|s)\\s+(?:dam|mother)|paternal grandmother|paternal granddam)\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal granddam',2,'sire_dam'],
  [/\\b(?:dam(?:'s|s)\\s+(?:sire|father)|maternal grandfather|maternal grandsire)\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal grandsire',2,'dam_sire'],
  [/\\b(?:dam(?:'s|s)\\s+(?:dam|mother)|maternal grandmother|maternal granddam)\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal granddam',2,'dam_dam'],
  [/\\bpaternal grandfather\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal grandsire',2,'sire_sire'],
  [/\\bpaternal grandmother\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal granddam',2,'sire_dam'],
  [/\\bmaternal grandfather\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal grandsire',2,'dam_sire'],
  [/\\bmaternal grandmother\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal granddam',2,'dam_dam'],
  [/\\bsire(?:'s|s)\\s+sire(?:'s|s)\\s+sire\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal great-grandsire',3,'sire_sire_sire'],
  [/\\bsire(?:'s|s)\\s+sire(?:'s|s)\\s+dam\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal great-granddam',3,'sire_sire_dam'],
  [/\\bsire(?:'s|s)\\s+dam(?:'s|s)\\s+sire\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal great-grandsire',3,'sire_dam_sire'],
  [/\\bsire(?:'s|s)\\s+dam(?:'s|s)\\s+dam\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Paternal great-granddam',3,'sire_dam_dam'],
  [/\\bdam(?:'s|s)\\s+sire(?:'s|s)\\s+sire\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal great-grandsire',3,'dam_sire_sire'],
  [/\\bdam(?:'s|s)\\s+sire(?:'s|s)\\s+dam\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal great-granddam',3,'dam_sire_dam'],
  [/\\bdam(?:'s|s)\\s+dam(?:'s|s)\\s+sire\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal great-grandsire',3,'dam_dam_sire'],
  [/\\bdam(?:'s|s)\\s+dam(?:'s|s)\\s+dam\\s*[:：\\-]\\s*([^|;,.]{2,100})/ig,'Maternal great-granddam',3,'dam_dam_dam']
 ];
 for(const [re,role,g,slot] of patterns){let m;while((m=re.exec(t)))add(m[1],role,g,slot)}
 const pedigree={sire:sire||null,dam:dam||null};
 ancestors.forEach(a=>{if(a.slot)pedigree[a.slot]=a.name});
 return {dog:{name,breed,sire,dam},ancestors:ancestors.slice(0,100),pedigree,source_url:url,extracted_at:new Date().toISOString(),message:'Best-effort extraction. Recognized labeled relationships are assigned to pedigree slots; verify every name and placement. Unlabeled visual charts may need a source-specific reader.'}
}
module.exports=async(req,res)=>{res.setHeader('Cache-Control','no-store');if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'Use POST.'})}try{const b=typeof req.body==='string'?JSON.parse(req.body):req.body;if(!b||typeof b.url!=='string'||b.url.length>2048)return res.status(400).json({error:'Provide one pedigree URL.'});let u=await safeURL(b.url),r;for(let i=0;i<=3;i++){r=await fetch(u,{redirect:'manual',headers:{'User-Agent':'K9ArchivesPublicPedigreeReader/1.0','Accept':'text/html,application/xhtml+xml'},signal:AbortSignal.timeout(10000)});if([301,302,303,307,308].includes(r.status)){const loc=r.headers.get('location');if(!loc||i===3)throw Error('Too many redirects.');u=await safeURL(new URL(loc,u).toString());continue}break}if(!r||!r.ok)throw Error('Source website returned HTTP '+(r&&r.status));if(!/text\/html|application\/xhtml\+xml/i.test(r.headers.get('content-type')||''))throw Error('That URL is not a readable HTML webpage.');if(+(r.headers.get('content-length')||0)>1500000)throw Error('Page is too large.');const rd=r.body.getReader(),chunks=[];let size=0;while(true){const x=await rd.read();if(x.done)break;size+=x.value.length;if(size>1500000){await rd.cancel();throw Error('Page is too large.')}chunks.push(Buffer.from(x.value))}const out=extract(Buffer.concat(chunks).toString('utf8'),u.toString());if(!out.dog.name)throw Error('Page opened, but a dog name could not be identified. This website may need a dedicated parser.');return res.status(200).json(out)}catch(e){return res.status(422).json({error:e.message||'Could not read that public pedigree page.'})}};
