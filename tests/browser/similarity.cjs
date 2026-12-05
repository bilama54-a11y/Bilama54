// Vérifications du scanner v2 ; aucun appel réel fournisseur.
const {chromium}=require('playwright');
const {AxeBuilder}=require('@axe-core/playwright');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const path=require('node:path');
(async()=>{
 let server,browser;
 try{
  const base=process.env.MATCHLAB_URL||'http://127.0.0.1:8002';
  if(!process.env.MATCHLAB_URL){
   server=spawn('python3',['scripts/serve_matchlab.py','--port','8002'],{cwd:path.resolve(__dirname,'../..')});
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Serveur trop lent')),10000);
    server.stdout.on('data',data=>{if(data.toString().includes('disponible')){clearTimeout(timer);resolve();}});
    server.once('error',reject);server.once('exit',code=>{clearTimeout(timer);reject(new Error('Serveur arrêté : '+code));});
   });
  }
  browser=await chromium.launch({headless:true,...await require('./portable.cjs')()});
  const context=await browser.newContext({viewport:{width:393,height:852}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let snapshot={schemaVersion:2,model:'attack-defense',updatedAt:null,leagues:[]};
  await page.route('**/data/goals.json',route=>route.fulfill({json:snapshot}));
  await page.goto(base+'/similarity.html');await page.getByText('Dernier fichier publié chargé.',{exact:true}).waitFor();
  assert.equal(await page.locator('#coverage summary').count(),10);
  assert.equal(await page.locator('#league option').count(),11);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const now=new Date(),start=now.getUTCMonth()>=6?now.getUTCFullYear():now.getUTCFullYear()-1;
  const league={id:'fra.1',season:`${start}-${start+1}`,sourceId:'openligadb',collectedAt:new Date(now-60000).toISOString(),status:'ready',complete:true,basis:'season-total',issues:[],
   standings:[{id:'a',name:'Test A',played:10,gf:15,ga:15},{id:'b',name:'Test B',played:10,gf:20,ga:21},{id:'c',name:'Test C',played:10,gf:10,ga:9},{id:'d',name:'Test D',played:10,gf:11,ga:11}],
   fixtures:[{id:'f',homeId:'a',awayId:'b',kickoff:new Date(now.getTime()+86400000).toISOString(),status:'NS'}]};
  snapshot={schemaVersion:2,model:'attack-defense',updatedAt:now.toISOString(),leagues:[league]};
  await page.locator('#refresh').click();await page.locator('#results strong').filter({hasText:/^Conforme$/}).waitFor();
  assert.match(await page.locator('#results').innerText(),/A : Test A · B : Test B/);
  assert.equal(await page.locator('#results li').count(),3);
  await page.locator('#day').fill('2000-01-01');await page.locator('#day').dispatchEvent('change');
  assert.match(await page.locator('#summary').innerText(),/^0 affiche/);
  await page.locator('#day').fill('');await page.locator('#day').dispatchEvent('change');
  await page.locator('#manual-details summary').click();
  for(const [id,value] of Object.entries({'manual-home':'Toulouse','manual-away':'Rennes','manual-gf0':'1.5','manual-ga0':'1.5','manual-gf1':'2','manual-ga1':'2.1','manual-mu':'1.4'}))await page.locator('#'+id).fill(value);
  await page.getByRole('button',{name:'Vérifier les trois conditions'}).click();
  await page.getByRole('heading',{name:'Conforme · calcul descriptif personnel',exact:true}).waitFor();
  await page.locator('#manual-mu').fill('1.5');await page.getByRole('button',{name:'Vérifier les trois conditions'}).click();
  await page.getByRole('heading',{name:'Non conforme · calcul descriptif personnel',exact:true}).waitFor();
  async function upload(value){await page.locator('#batch').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});}
  await page.getByText('Importer un classement et un calendrier personnels (JSON)',{exact:true}).click();
  await upload({...snapshot,leagues:[{...league,collectedAt:new Date(now-72*3600000).toISOString()}]});
  await page.locator('#results strong').filter({hasText:/^Données insuffisantes$/}).waitFor();
  await upload({...snapshot,leagues:[{...league,standings:league.standings.map((t,i)=>i? t : {...t,name:'<img src=x onerror=alert(1)>'})}]});
  await page.getByRole('heading',{name:'<img src=x onerror=alert(1)> – Test B',exact:true}).waitFor();
  assert.equal(await page.locator('#results img').count(),0);
  await upload({schemaVersion:1,fixtures:[]});await page.getByText(/Import refusé/).waitFor();
  // Une panne n’efface pas les dates et ne remplace pas les valeurs par une simulation.
  await page.unroute('**/data/goals.json');await page.route('**/data/goals.json',r=>r.abort());
  await page.locator('#refresh').click();await page.getByText('Connexion ou instantané indisponible.',{exact:true}).waitFor();
  const audit=await new AxeBuilder({page}).analyze();assert.deepEqual(audit.violations.map(v=>({id:v.id,nodes:v.nodes.length})),[]);
  assert.deepEqual(errors,[]);await page.setViewportSize({width:1440,height:1000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log('OK scanner v2 : trois conditions, collecte, absence de données, filtres, calcul manuel, fraîcheur, import local, injection HTML, panne, mobile/ordinateur et axe.');
 }finally{if(browser)await browser.close();if(server)server.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
