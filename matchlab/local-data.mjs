// Import privé en mémoire uniquement. Aucun appel réseau ni stockage persistant.
export const localLeagues=Object.freeze({
 F1:{id:'61',name:'Ligue 1'}, E0:{id:'39',name:'Premier League'},
 SP1:{id:'140',name:'LaLiga'}, I1:{id:'135',name:'Serie A'}, D1:{id:'78',name:'Bundesliga'},
 P1:{id:'94',name:'Primeira Liga'}, N1:{id:'88',name:'Eredivisie'}
});
export const maxLocalFiles=7;
export const localMetrics={xg:['HxG','AxG'],shots:['HS','AS'],onTarget:['HST','AST'],fouls:['HF','AF'],corners:['HC','AC'],yellowCards:['HY','AY'],redCards:['HR','AR']};
const dayMs=86400000;
const seasonOf=date=>Number(date.slice(0,4))-(Number(date.slice(5,7))<7?1:0);
const key=r=>JSON.stringify([r.div,r.day,r.home,r.away]);
export function parseCSV(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>2*1024*1024)throw new Error('Chaque CSV doit faire moins de 2 Mo.');
 text=text.replace(/^\uFEFF/,'');
 const delimiter=text.slice(0,text.search(/[\r\n]/)<0?text.length:text.search(/[\r\n]/)).includes(';')?';':',';
 const rows=[];let row=[],value='',quoted=false,closed=false;
 const cell=()=>{row.push(value);value='';closed=false;};
 const line=()=>{cell();if(row.some(v=>v.trim()))rows.push(row);row=[];if(rows.length>20001)throw new Error('Trop de lignes dans le fichier.');};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else value+=c;}
  else if(c==='"'){if(value||closed)throw new Error('Guillemets CSV invalides.');quoted=true;}
  else if(c===delimiter)cell();
  else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;line();}
  else{if(closed)throw new Error('Texte après une cellule CSV fermée.');value+=c;}
 }
 if(quoted)throw new Error('Une cellule CSV n’est pas fermée.');
 if(value||row.length||closed)line();
 if(rows.length<2)throw new Error('Le fichier ne contient aucun match.');
 const headers=rows.shift().map(v=>v.trim());
 if(new Set(headers).size!==headers.length)throw new Error('Des colonnes CSV sont dupliquées.');
 for(const name of ['Div','Date','HomeTeam','AwayTeam','FTHG','FTAG'])if(!headers.includes(name))throw new Error('Colonne obligatoire manquante : '+name);
 return rows.map((values,i)=>{
  if(values.length!==headers.length)throw new Error(`Ligne ${i+2} : nombre de colonnes incorrect.`);
  return Object.fromEntries(headers.map((name,j)=>[name,values[j].trim()]));
 });
}
function parseDay(value){
 const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
 if(!m)throw new Error('Une date CSV n’est pas au format JJ/MM/AAAA.');
 const result=`${m[3]}-${m[2]}-${m[1]}`;
 const stamp=Date.parse(result+'T00:00:00Z');
 if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==result)throw new Error('Une date CSV n’existe pas.');
 return result;
}
function numeric(value,max=1000,integer=false){
 if(value===undefined||value==='')return null;
 if(!/^\d+(?:\.\d+)?$/.test(value))return null;
 const n=Number(value);
 return n<=max&&(!integer||Number.isInteger(n))?n:null;
}
function team(value){
 if(!value||value.length>100||/[\u0000-\u001f\u007f]/.test(value))throw new Error('Nom d’équipe manquant ou invalide.');
 return value;
}
export function importLocalFiles(files,now=Date.now()){
 if(!Array.isArray(files)||!files.length||files.length>maxLocalFiles)throw new Error('Choisissez entre 1 et 7 CSV (F1, E0, SP1, I1, D1, P1, N1).');
 const games=new Map(),reports=[];let duplicates=0;
 for(const file of files){
  const parsed=parseCSV(file.text);let missingMetrics=0;
  for(const row of parsed){
   if(!Object.hasOwn(localLeagues,row.Div))throw new Error('Codes pris en charge : F1, E0, SP1, I1, D1, P1 et N1. Les autres divisions sont refusées.');
   const day=parseDay(row.Date),home=team(row.HomeTeam),away=team(row.AwayTeam);
   if(home===away)throw new Error('Une équipe ne peut pas jouer contre elle-même.');
   if(day>new Date(now).toISOString().slice(0,10))throw new Error('Le CSV contient un résultat daté dans le futur.');
   const score=[numeric(row.FTHG,20,true),numeric(row.FTAG,20,true)];
   if(score.includes(null))throw new Error('Score final absent ou invalide : import annulé, pas de zéro inventé.');
   const result=score[0]>score[1]?'H':score[0]<score[1]?'A':'D';
   if(row.FTR&&row.FTR!==result)throw new Error('Résultat final incompatible avec le score.');
   const stats=Object.fromEntries(Object.entries(localMetrics).map(([metric,cols])=>[metric,cols.map(col=>numeric(row[col],metric==='xg'?20:1000,metric!=='xg'))]));
   missingMetrics+=Object.values(stats).flat().filter(v=>v===null).length;
   const game={div:row.Div,leagueId:localLeagues[row.Div].id,league:localLeagues[row.Div].name,season:seasonOf(day),day,date:day+'T00:00:00Z',home,away,score,status:'FT',stats};
   const id=key(game);
   if(games.has(id)){if(JSON.stringify(games.get(id))!==JSON.stringify(game))throw new Error('Deux lignes du même match se contredisent. Import annulé.');duplicates++;}
   else games.set(id,game);
  }
  reports.push({name:String(file.name||'CSV').slice(0,120),rows:parsed.length,missingMetrics});
 }
 const rows=[...games.values()].sort((a,b)=>b.day.localeCompare(a.day)||key(a).localeCompare(key(b)));
 const seasons=new Set(rows.map(r=>r.season));
 if(seasons.size!==1)throw new Error('Importez une seule saison à la fois : les historiques ne doivent pas être mélangés.');
 return {mode:'local',source:'CSV personnel · Football-Data.co.uk (provenance déclarée, non authentifiée)',importedAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString(),games:rows,reports,duplicates,season:rows[0].season,
  fixtures:rows.map((r,i)=>({...r,id:'local-result-'+i,simulated:false,source:'CSV personnel',datePrecision:'day',collectedAt:null,history:{home:[],away:[]},statsBasis:'Statistiques du match terminé importé. Dates à la journée ; heure et fuseau du CSV non interprétés. Aucune recommandation sur un résultat connu.'}))};
}
export function localTeams(data,leagueId){return [...new Set(data.games.filter(g=>g.leagueId===leagueId).flatMap(g=>[g.home,g.away]))].sort((a,b)=>a.localeCompare(b,'fr'));}
export function buildLocalFixture(data,{leagueId,home,away,date,confirmed=false},now=Date.now()){
 const games=data.games.filter(g=>g.leagueId===leagueId),teams=localTeams(data,leagueId);
 if(!teams.includes(home)||!teams.includes(away)||home===away)throw new Error('Choisissez deux équipes différentes du même championnat importé.');
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date||''))throw new Error('Indiquez la date et l’heure UTC du match.');
 const stamp=Date.parse(date+':00Z');
 if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,16)!==date||stamp<=now||stamp>now+14*dayMs)throw new Error('Choisissez un coup d’envoi UTC futur dans les 14 prochains jours.');
 if(seasonOf(date)!==data.season)throw new Error('La saison du fichier ne correspond pas au match demandé.');
 const day=date.slice(0,10),today=new Date(now).toISOString().slice(0,10),cutoff=day<today?day:today;
 const history={},coverage=[{},{}],stats={},issues=[];
 if(!confirmed)issues.push('Confirmez avoir vérifié le calendrier et l’absence de résultats récents manquants.');
 for(const [i,side] of ['home','away'].entries()){
  const name=side==='home'?home:away;
  const previous=games.filter(g=>(g.home===name||g.away===name)&&g.day<cutoff).slice(0,10);
  history[side]=previous.map(g=>({date:g.date,status:'FT',gf:g.score[g.home===name?0:1],ga:g.score[g.home===name?1:0]}));
  if(!previous.length||now-Date.parse(previous[0].date)>14*dayMs)issues.push(`Dernier résultat de ${name} absent ou vieux de plus de 14 jours : chargez un fichier récent.`);
  if(games.some(g=>(g.home===name||g.away===name)&&g.day===today))issues.push(`Un résultat de ${name} est daté d’aujourd’hui sans fuseau vérifié : réessayez demain UTC.`);
  for(const metric of Object.keys(localMetrics)){
   const values=previous.map(g=>g.stats[metric][g.home===name?0:1]).filter(v=>v!==null);
   (stats[metric]||=[null,null])[i]=values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
   coverage[i][metric]=values.length;
  }
 }
 return {id:'local-preview',leagueId,league:games[0].league,home,away,date:new Date(stamp).toISOString(),status:'NS',score:[null,null],simulated:false,source:'CSV personnel · affiche saisie, non vérifiée automatiquement',sourceId:'local-csv',localImport:true,collectedAt:data.importedAt,
  history,stats,coverage,dataIssues:issues,
  statsBasis:'Moyennes des 10 derniers matchs antérieurs de chaque équipe (n affiché par indicateur). Ni statistiques du futur match, ni pronostic validé. Les xG importés sont descriptifs : le modèle utilise uniquement les buts. Cotes historiques non utilisées. Calendrier déclaré par vous ; dates CSV traitées à la journée, sans conversion de fuseau. Importer de nouveau ne prouve pas la fraîcheur du fichier.'};
}
